import { ErrorBody, viewJob } from '@oddjobs/contracts';
import { describe, expect, it, vi } from 'vitest';
import { aJob, JOB_ID } from '../../fixtures';
import { buildKit, codeAt, type Person } from '../kit';

const CLAIM = `/v1/jobs/${JOB_ID}/claim`;
const LATER = new Date('2026-12-20T06:30:00.000Z');
const LINE = { requestId: 'req-123', stage: 'test' };
const TAKEN = 'Someone else took this job.';

async function kitWith(stored = aJob()) {
  const kit = buildKit();
  await kit.store.createJob(stored);
  return kit;
}

type Kit = ReturnType<typeof buildKit>;
const outcomes = (kit: Kit) => kit.lines.filter((line) => line.event !== 'http.request');
const transition = (actorId: string, from = 'OPEN', to = 'ASSIGNED') => ({
  event: 'job.transition',
  jobId: JOB_ID,
  action: 'claim',
  from,
  to,
  actorId,
  ...LINE,
});
const refused = (actorId: string, reason: string) => ({
  event: 'job.transition_refused',
  jobId: JOB_ID,
  action: 'claim',
  actorId,
  reason,
  ...LINE,
});
const conflict = (actorId: string) => ({
  event: 'job.write_conflict',
  jobId: JOB_ID,
  action: 'claim',
  actorId,
  expectVersion: 1,
  ...LINE,
});
const taken = (status: string, version: number) => ({
  code: 'JOB_NOT_OPEN',
  message: TAKEN,
  requestId: 'req-123',
  current: { status, version },
});

describe('POST /v1/jobs/{jobId}/claim', () => {
  it('gives an open job to the runner at the listed price, stores the code and answers without it', async () => {
    const seed = aJob({ dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 } });
    const kit = await kitWith(seed);
    kit.clock.now = LATER;

    const res = await kit.send('runnerA', 'POST', CLAIM);

    const assigned = {
      ...seed.job,
      status: 'ASSIGNED',
      runnerId: 'runner-a',
      runnerName: 'Bala',
      agreedPrice: 30,
      version: 2,
      updatedAt: '2026-12-20T06:30:00.000Z',
    };
    expect(res).toEqual({ status: 200, body: { job: assigned } });
    expect(await kit.store.getJob(JOB_ID)).toEqual({
      assignmentVersion: 2,
      job: { ...assigned, handoffCode: codeAt(1) },
      place: { lat: 28.61, lon: 77.21 },
      wrongTries: 0,
    });
    expect(outcomes(kit)).toEqual([transition('runner-a')]);
  });

  it('answers with the job as the Job schema reads it, so a stray field of the stored item reaches nobody', async () => {
    const seed = aJob();
    const stray = { lat: 28.61, lon: 77.21 };
    const kit = await kitWith({ ...seed, job: { ...seed.job, ...stray } });

    const first = await kit.send('runnerA', 'POST', CLAIM);
    const repeat = await kit.send('runnerA', 'POST', CLAIM);

    expect([first.status, repeat.status]).toEqual([200, 200]);
    for (const hidden of ['lat', 'lon', '28.61', '77.21']) expect(JSON.stringify([first, repeat])).not.toContain(hidden);
  });

  it('stores what the poster and another runner then read: the listed price as agreedPrice, version 2 and the winner', async () => {
    const kit = await kitWith(aJob({ listedPrice: 45, dropExact: 'Room 12' }));
    await kit.send('runnerA', 'POST', CLAIM);

    const stored = await kit.store.getJob(JOB_ID);
    if (!stored) throw new Error('the job is gone');
    expect(viewJob(stored.job, 'poster-1')).toMatchObject({
      status: 'ASSIGNED',
      runnerId: 'runner-a',
      agreedPrice: 45,
      version: 2,
      handoffCode: codeAt(1),
    });
    const forLoser = viewJob(stored.job, 'runner-b');
    expect(forLoser).toMatchObject({ status: 'ASSIGNED', runnerId: 'runner-a', agreedPrice: 45, version: 2 });
    expect(forLoser).not.toHaveProperty('handoffCode');
    expect(forLoser).not.toHaveProperty('dropExact');
  });

  for (const status of ['OPEN', 'ASSIGNED', 'DONE'] as const) {
    it(`refuses the poster of a job that is ${status} with 403 OWN_JOB and writes nothing`, async () => {
      const seed = aJob(status === 'OPEN' ? {} : { status, runnerId: 'runner-b', runnerName: 'Chitra', version: 2 });
      const kit = await kitWith(seed);
      const writes = vi.spyOn(kit.store, 'writeJob');

      const res = await kit.send('poster', 'POST', CLAIM);

      expect(res.status).toBe(403);
      expect(ErrorBody.parse(res.body).error).toEqual({ code: 'OWN_JOB', message: 'This is your own job.', requestId: 'req-123' });
      expect(writes).not.toHaveBeenCalled();
      expect(await kit.store.getJob(JOB_ID)).toEqual(seed);
      expect(outcomes(kit)).toEqual([refused('poster-1', 'OWN_JOB')]);
    });
  }

  it('refuses an expired job with 409 JOB_NOT_OPEN and the status OPEN, and writes nothing', async () => {
    const seed = aJob({ deadline: '2026-12-20T06:30:00.000Z' });
    const kit = await kitWith(seed);
    kit.clock.now = LATER;
    const writes = vi.spyOn(kit.store, 'writeJob');

    const res = await kit.send('runnerA', 'POST', CLAIM);

    expect(res.status).toBe(409);
    expect(ErrorBody.parse(res.body).error).toEqual(taken('OPEN', 1));
    expect(writes).not.toHaveBeenCalled();
    expect(await kit.store.getJob(JOB_ID)).toEqual(seed);
    expect(outcomes(kit)).toEqual([refused('runner-a', 'JOB_NOT_OPEN')]);
  });

  for (const status of ['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const) {
    it(`refuses a job of another runner that is ${status} with 409 JOB_NOT_OPEN, its status and its version`, async () => {
      const seed = aJob({ status, runnerId: 'runner-b', runnerName: 'Chitra', agreedPrice: 30, handoffCode: '9911', version: 5 });
      const kit = await kitWith(seed);

      const res = await kit.send('runnerA', 'POST', CLAIM);

      expect(res.status).toBe(409);
      expect(ErrorBody.parse(res.body).error).toEqual(taken(status, 5));
      expect(await kit.store.getJob(JOB_ID)).toEqual(seed);
      expect(outcomes(kit)).toEqual([refused('runner-a', 'JOB_NOT_OPEN')]);
    });
  }

  it("answers the winner's repeat with 200 and the same job, and the store sees no second write and no second code", async () => {
    const kit = await kitWith(aJob({ dropExact: 'Room 12' }));
    const writes = vi.spyOn(kit.store, 'writeJob');
    const first = await kit.send('runnerA', 'POST', CLAIM);
    const stored = await kit.store.getJob(JOB_ID);
    kit.clock.now = LATER;

    const again = await kit.send('runnerA', 'POST', CLAIM);

    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(await kit.store.getJob(JOB_ID)).toEqual(stored);
    expect(kit.deps.newCode()).toBe(codeAt(2));
    expect(outcomes(kit)).toEqual([transition('runner-a'), transition('runner-a', 'ASSIGNED', 'ASSIGNED')]);
  });

  it('answers the runner who holds a picked-up job with 200 and writes nothing', async () => {
    const seed = aJob({ status: 'PICKED_UP', runnerId: 'runner-a', runnerName: 'Bala', agreedPrice: 30, handoffCode: '9911', version: 3 });
    const kit = await kitWith(seed);
    const writes = vi.spyOn(kit.store, 'writeJob');

    const res = await kit.send('runnerA', 'POST', CLAIM);

    const { handoffCode, ...forRunner } = seed.job;
    expect(res).toEqual({ status: 200, body: { job: forRunner } });
    expect(writes).not.toHaveBeenCalled();
  });

  for (const status of ['DONE', 'CANCELLED'] as const) {
    it(`refuses the runner of a job that is ${status} with 409 JOB_NOT_OPEN`, async () => {
      const kit = await kitWith(aJob({ status, runnerId: 'runner-a', runnerName: 'Bala', agreedPrice: 30, version: 4 }));
      const res = await kit.send('runnerA', 'POST', CLAIM);
      expect(res.status).toBe(409);
      expect(ErrorBody.parse(res.body).error).toEqual(taken(status, 4));
    });
  }

  it('answers 404 NOT_FOUND for a job of another board and writes nothing', async () => {
    const seed = aJob();
    const kit = await kitWith(seed);

    const res = await kit.send('outsider', 'POST', CLAIM);

    expect(res.status).toBe(404);
    expect(ErrorBody.parse(res.body).error).toEqual({ code: 'NOT_FOUND', message: "We couldn't find that.", requestId: 'req-123' });
    expect(await kit.store.getJob(JOB_ID)).toEqual(seed);
    expect(outcomes(kit)).toEqual([refused('outsider-1', 'NOT_FOUND')]);
  });

  it('answers 404 NOT_FOUND for a job that does not exist', async () => {
    const kit = buildKit();
    const res = await kit.send('runnerA', 'POST', CLAIM);
    expect(res.status).toBe(404);
    expect(ErrorBody.parse(res.body).error.code).toBe('NOT_FOUND');
    expect(outcomes(kit)).toEqual([refused('runner-a', 'NOT_FOUND')]);
  });

  it('answers 404 for an id that is no job id, reads no job and keeps the text of the path out of the log', async () => {
    const kit = await kitWith();
    const reads = vi.spyOn(kit.store, 'getJob');

    const res = await kit.send('runnerA', 'POST', '/v1/jobs/bala@college.ac.in/claim');

    expect(res.status).toBe(404);
    expect(ErrorBody.parse(res.body).error.code).toBe('NOT_FOUND');
    expect(reads).not.toHaveBeenCalled();
    expect(outcomes(kit)).toEqual([]);
    expect(JSON.stringify(kit.lines)).not.toContain('bala@');
  });

  it('gives the job to one of two runners who claim at the same moment and tells the other who holds it now', async () => {
    const kit = await kitWith();
    const writes = vi.spyOn(kit.store, 'writeJob');
    const people: Person[] = ['runnerA', 'runnerB'];

    const answers = await Promise.all(people.map((who) => kit.send(who, 'POST', CLAIM)));

    expect(await Promise.all(writes.mock.results.map((result) => result.value))).toEqual(['ok', 'conflict']);
    const [won, lost] = answers;
    expect(won).toMatchObject({ status: 200, body: { job: { runnerId: 'runner-a', version: 2 } } });
    expect(lost?.status).toBe(409);
    expect(ErrorBody.parse(lost?.body).error).toEqual(taken('ASSIGNED', 2));
    expect((await kit.store.getJob(JOB_ID))?.job).toMatchObject({ runnerId: 'runner-a', handoffCode: codeAt(1), version: 2 });
    expect(outcomes(kit)).toEqual([transition('runner-a'), conflict('runner-b'), refused('runner-b', 'JOB_NOT_OPEN')]);
  });

  it('answers both of two claims that one runner sends at the same moment with 200 and the same job', async () => {
    const kit = await kitWith();
    const writes = vi.spyOn(kit.store, 'writeJob');

    const [first, second] = await Promise.all([kit.send('runnerA', 'POST', CLAIM), kit.send('runnerA', 'POST', CLAIM)]);

    expect(await Promise.all(writes.mock.results.map((result) => result.value))).toEqual(['ok', 'conflict']);
    expect(first).toMatchObject({ status: 200, body: { job: { runnerId: 'runner-a', version: 2 } } });
    expect(second).toEqual(first);
    expect((await kit.store.getJob(JOB_ID))?.job).toMatchObject({ handoffCode: codeAt(1), version: 2 });
    expect(outcomes(kit)).toEqual([
      transition('runner-a'),
      conflict('runner-a'),
      transition('runner-a', 'ASSIGNED', 'ASSIGNED'),
    ]);
  });

  for (const there of [aJob({ status: 'CANCELLED', version: 2 }), aJob({ version: 3 })]) {
    it(`answers a claim that loses the write to a job that is then ${there.job.status} at version ${there.job.version} with what is there`, async () => {
      const kit = await kitWith();
      const write = kit.store.writeJob.bind(kit.store);
      const writes = vi.spyOn(kit.store, 'writeJob').mockImplementationOnce(async (next, expectVersion) => {
        await write(there, 1);
        return write(next, expectVersion);
      });

      const res = await kit.send('runnerA', 'POST', CLAIM);

      expect(await writes.mock.results[0]?.value).toBe('conflict');
      expect(writes).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(409);
      expect(ErrorBody.parse(res.body).error).toEqual(taken(there.job.status, there.job.version));
      expect(await kit.store.getJob(JOB_ID)).toEqual(there);
      expect(outcomes(kit)).toEqual([conflict('runner-a'), refused('runner-a', 'JOB_NOT_OPEN')]);
    });
  }

  it('keeps the code, the names, the text of the job and its place out of every log line, and the code out of every answer', async () => {
    const kit = await kitWith(aJob({ dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 } }));

    const answers = [
      await kit.send('runnerA', 'POST', CLAIM),
      await kit.send('runnerA', 'POST', CLAIM),
      await kit.send('runnerB', 'POST', CLAIM),
      await kit.send('poster', 'POST', CLAIM),
    ];

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 409, 403]);
    const said = JSON.stringify(answers);
    for (const hidden of ['handoffCode', codeAt(1), '28.61', '77.21']) expect(said).not.toContain(hidden);
    expect(JSON.stringify(answers.slice(2))).not.toContain('Room 12');
    const logged = JSON.stringify(kit.lines);
    for (const hidden of [codeAt(1), 'Bala', 'Chitra', 'Asha', '@', 'Maggi', 'Night canteen', 'Hostel 4', 'Room 12', '28.61', '77.21']) {
      expect(logged).not.toContain(hidden);
    }
  });
});
