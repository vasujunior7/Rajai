import { ErrorBody, JobResponse, MAX_WRONG_CODES, type JobStatus } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { assignJob } from '../../../src/domain/assign';
import { buildRoutes } from '../../../src/routes';
import type { Store, StoredJob } from '../../../src/store/store';
import { aJob, anOffer, JOB_ID } from '../../fixtures';
import { holdsKey } from '../../flows/lifecycle';
import { buildKit, NOW, type Person } from '../kit';

const CODE = '4821';
const WRONG = '9317';
const PATH = `/v1/jobs/${JOB_ID}`;
const BOARD = 'college.ac.in';
const ACTIONS = ['pickup', 'handoff', 'release', 'cancel'] as const;
type Action = (typeof ACTIONS)[number];
type Kit = ReturnType<typeof buildKit>;
type Answer = Awaited<ReturnType<Kit['send']>>;

/** A job that runner-a holds, with an exact drop-off place and a place on the map. */
const held = (status: JobStatus, wrongTries = 0): StoredJob =>
  aJob(
    { status, runnerId: 'runner-a', runnerName: 'Bala', agreedPrice: 25, handoffCode: CODE, version: 2, dropExact: 'Room 214' },
    { wrongTries, place: { lat: 28.61, lon: 77.21 } },
  );

async function kitWith(stored: StoredJob): Promise<Kit> {
  const kit = buildKit();
  await kit.store.createJob(stored);
  return kit;
}

/** The body that each move is sent with: a handoff carries the right code unless the test gives one. */
const bodyOf = (action: Action, code = CODE) => (action === 'handoff' ? { code } : undefined);
const post = (kit: Kit, who: Person, action: Action, body: unknown = bodyOf(action)) =>
  kit.send(who, 'POST', `${PATH}/${action}`, { body });
const partyOf = (action: Action): 'poster' | 'runnerA' => (action === 'cancel' ? 'poster' : 'runnerA');
const SUBS = { poster: 'poster-1', runnerA: 'runner-a' };

const jobOf = (res: Answer) => JobResponse.parse(res.body).job;
const errorOf = (res: Answer) => ErrorBody.parse(res.body).error;
const lines = (kit: Kit, event: string) => kit.lines.filter((line) => line.event === event);
const TAIL = { requestId: 'req-123', stage: 'test' };

/** The store behind `inner`, with the methods of `over` in place of its own. */
const storeWith = (inner: Store, over: Partial<Store>): Store => ({
  createJob: (job) => inner.createJob(job),
  getJob: (jobId) => inner.getJob(jobId),
  getJobWithOffers: (jobId) => inner.getJobWithOffers(jobId),
  getOffer: (jobId, runnerId) => inner.getOffer(jobId, runnerId),
  feedPage: (campus, cursor) => inner.feedPage(campus, cursor),
  mine: (userId) => inner.mine(userId),
  writeJob: (next, version) => inner.writeJob(next, version),
  createOffer: (offer) => inner.createOffer(offer),
  writeOffer: (next, version) => inner.writeOffer(next, version),
  writeJobAndOffer: (job, jobVersion, offer, offerVersion) => inner.writeJobAndOffer(job, jobVersion, offer, offerVersion),
  rate: (next, version, subjectId, thumb) => inner.rate(next, version, subjectId, thumb),
  records: (userIds) => inner.records(userIds),
  countDone: (campus, day, price) => inner.countDone(campus, day, price),
  today: (campus, day) => inner.today(campus, day),
  ...over,
});

describe('pickup', () => {
  it('moves the job of its runner from ASSIGNED to PICKED_UP and logs the move', async () => {
    const kit = await kitWith(held('ASSIGNED'));
    const res = await post(kit, 'runnerA', 'pickup');

    expect(res.status).toBe(200);
    expect(jobOf(res)).toMatchObject({ status: 'PICKED_UP', version: 3, updatedAt: NOW.toISOString(), dropExact: 'Room 214' });
    const before = held('ASSIGNED');
    expect(await kit.store.getJob(JOB_ID)).toEqual({
      ...before,
      job: { ...before.job, status: 'PICKED_UP', version: 3, updatedAt: NOW.toISOString() },
    });
    expect(lines(kit, 'job.transition')).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'pickup', from: 'ASSIGNED', to: 'PICKED_UP', actorId: 'runner-a', ...TAIL },
    ]);
  });
});

describe('handoff, as smoke step 9 sends it', () => {
  it('answers the first wrong code with 422 BAD_CODE and 4 tries left, and the job stays ASSIGNED', async () => {
    const kit = await kitWith(held('ASSIGNED'));
    const res = await post(kit, 'runnerA', 'handoff', { code: WRONG });

    expect(res.status).toBe(422);
    const error = errorOf(res);
    expect(error.code).toBe('BAD_CODE');
    expect(error.current).toEqual({ status: 'ASSIGNED', version: 3, triesLeft: 4 });
    expect(error.message).not.toBe('');
    expect(error.requestId).not.toBe('');
    expect(holdsKey(res.body, 'handoffCode')).toBe(false);

    const stored = await kit.store.getJob(JOB_ID);
    expect(stored?.job.status).toBe('ASSIGNED');
    expect(stored?.wrongTries).toBe(1);
    expect(lines(kit, 'job.transition')).toEqual([]);
    expect(lines(kit, 'job.transition_refused')).toEqual([
      { event: 'job.transition_refused', jobId: JOB_ID, action: 'handoff', actorId: 'runner-a', reason: 'BAD_CODE', ...TAIL },
    ]);
  });

  for (const from of ['ASSIGNED', 'PICKED_UP'] as const) {
    it(`closes a ${from} job as DONE with the right code, and the answer holds no code and no place`, async () => {
      const kit = await kitWith(held(from));
      const res = await post(kit, 'runnerA', 'handoff');

      expect(res.status).toBe(200);
      expect(jobOf(res)).toMatchObject({ jobId: JOB_ID, status: 'DONE', version: 3, runnerId: 'runner-a', agreedPrice: 25 });
      for (const key of ['handoffCode', 'lat', 'lon', 'distanceKm', 'place', 'wrongTries']) {
        expect(holdsKey(res.body, key), key).toBe(false);
      }
      expect((await kit.store.getJob(JOB_ID))?.job).toMatchObject({ status: 'DONE', handoffCode: CODE });
      expect(lines(kit, 'job.transition')).toEqual([
        { event: 'job.transition', jobId: JOB_ID, action: 'handoff', from, to: 'DONE', actorId: 'runner-a', ...TAIL },
      ]);
    });
  }

  it('answers a cancel after DONE with 409 BAD_STATE and the current status and version', async () => {
    const kit = await kitWith(held('DONE'));
    const res = await post(kit, 'poster', 'cancel');

    expect(res.status).toBe(409);
    const error = errorOf(res);
    expect(error.code).toBe('BAD_STATE');
    expect(error.current).toEqual({ status: 'DONE', version: 2 });
    expect(error.message).not.toBe('');
    expect(error.requestId).not.toBe('');
    expect(await kit.store.getJob(JOB_ID)).toEqual(held('DONE'));
  });

  it('runs the whole step: a wrong code, the right code, then a cancel', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    await kit.store.writeJob(assignJob(aJob(), { id: 'runner-a', name: 'Bala' }, 25, NOW, CODE), 1);

    const wrong = await post(kit, 'runnerA', 'handoff', { code: WRONG });
    expect([wrong.status, errorOf(wrong).code, errorOf(wrong).current?.triesLeft]).toEqual([422, 'BAD_CODE', 4]);
    expect((await kit.store.getJob(JOB_ID))?.job.status).toBe('ASSIGNED');

    const right = await post(kit, 'runnerA', 'handoff');
    expect([right.status, jobOf(right).status]).toEqual([200, 'DONE']);

    const cancel = await post(kit, 'poster', 'cancel');
    expect([cancel.status, errorOf(cancel).code]).toEqual([409, 'BAD_STATE']);
    expect(errorOf(cancel).current).toEqual({ status: 'DONE', version: jobOf(right).version });
    expect((await kit.store.getJob(JOB_ID))?.job.status).toBe('DONE');
  });
});

describe('the count of wrong codes', () => {
  it('counts 4, 3, 2, 1, 0 and then answers every code with 423 CODE_LOCKED and writes nothing more', async () => {
    const kit = await kitWith(held('ASSIGNED'));
    const left: unknown[] = [];
    for (let i = 0; i < MAX_WRONG_CODES; i++) {
      const res = await post(kit, 'runnerA', 'handoff', { code: WRONG });
      expect(res.status).toBe(422);
      left.push(errorOf(res).current?.triesLeft);
    }
    expect(left).toEqual([4, 3, 2, 1, 0]);
    const locked = await kit.store.getJob(JOB_ID);
    expect(locked).toMatchObject({ wrongTries: MAX_WRONG_CODES, job: { status: 'ASSIGNED', version: 2 + MAX_WRONG_CODES } });

    for (const code of [CODE, WRONG]) {
      const res = await post(kit, 'runnerA', 'handoff', { code });
      expect(res.status).toBe(423);
      expect(errorOf(res).code).toBe('CODE_LOCKED');
      expect(errorOf(res).current).toEqual({ status: 'ASSIGNED', version: 2 + MAX_WRONG_CODES, triesLeft: 0 });
    }
    expect(await kit.store.getJob(JOB_ID)).toEqual(locked);
    expect(lines(kit, 'job.transition_refused').map((line) => line.reason)).toEqual([
      'BAD_CODE', 'BAD_CODE', 'BAD_CODE', 'BAD_CODE', 'BAD_CODE', 'CODE_LOCKED', 'CODE_LOCKED',
    ]);
  });

  it('lets the runner release a locked job, with the code and the count gone', async () => {
    const kit = await kitWith(held('ASSIGNED', MAX_WRONG_CODES));
    const res = await post(kit, 'runnerA', 'release');
    expect([res.status, jobOf(res).status]).toEqual([200, 'OPEN']);
    const stored = await kit.store.getJob(JOB_ID);
    expect(stored?.wrongTries).toBe(0);
    expect(stored?.job).not.toHaveProperty('handoffCode');
  });

  it('lets the poster cancel a locked job', async () => {
    const kit = await kitWith(held('ASSIGNED', MAX_WRONG_CODES));
    const res = await post(kit, 'poster', 'cancel');
    expect([res.status, jobOf(res).status]).toEqual([200, 'CANCELLED']);
  });

  for (const [body, field] of [
    [{ code: '12ab' }, 'code'],
    [{ code: '482' }, 'code'],
    [{}, 'code'],
    [undefined, 'body'],
  ] as const) {
    it(`answers the body ${JSON.stringify(body)} with 400 and counts no try`, async () => {
      const kit = await kitWith(held('ASSIGNED'));
      const res = await kit.send('runnerA', 'POST', `${PATH}/handoff`, { body });

      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
      expect(Object.keys(errorOf(res).fields ?? {})).toEqual([field]);
      expect(await kit.store.getJob(JOB_ID)).toEqual(held('ASSIGNED'));
      expect(lines(kit, 'job.transition_refused').map((line) => line.reason)).toEqual(['VALIDATION_FAILED']);
    });
  }
});

describe('the repeat of a handoff', () => {
  it('answers the right code from the runner who closed the job with 200 and the same job, and writes nothing', async () => {
    const kit = await kitWith(held('DONE'));
    const res = await post(kit, 'runnerA', 'handoff');

    expect(res.status).toBe(200);
    expect(jobOf(res)).toMatchObject({ status: 'DONE', version: 2, updatedAt: held('DONE').job.updatedAt });
    expect(holdsKey(res.body, 'handoffCode')).toBe(false);
    expect(await kit.store.getJob(JOB_ID)).toEqual(held('DONE'));
    expect(kit.lines.filter((line) => line.event !== 'http.request')).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'handoff', from: 'DONE', to: 'DONE', actorId: 'runner-a', ...TAIL },
    ]);
  });

  it('gives the same answer as the handoff that closed the job', async () => {
    const kit = await kitWith(held('PICKED_UP'));
    const first = await post(kit, 'runnerA', 'handoff');
    const again = await post(kit, 'runnerA', 'handoff');
    expect(again).toEqual(first);
    expect(lines(kit, 'job.transition').map((line) => [line.from, line.to])).toEqual([
      ['PICKED_UP', 'DONE'],
      ['DONE', 'DONE'],
    ]);
  });
});

describe('release', () => {
  it('opens the job again with no runner, price or code, and the feed holds it', async () => {
    const kit = await kitWith(held('ASSIGNED', 3));
    expect((await kit.store.feedPage(BOARD)).jobs).toEqual([]);

    const res = await post(kit, 'runnerA', 'release');
    expect(res.status).toBe(200);
    const job = jobOf(res);
    expect(job).toMatchObject({ status: 'OPEN', version: 3 });
    const cleared = ['runnerId', 'runnerName', 'agreedPrice', 'handoffCode', 'dropExact'];
    for (const key of cleared) expect(job, key).not.toHaveProperty(key);

    const stored = await kit.store.getJob(JOB_ID);
    expect(stored?.wrongTries).toBe(0);
    expect(stored?.place).toEqual({ lat: 28.61, lon: 77.21 });
    expect(stored?.job.dropExact).toBe('Room 214');
    for (const key of cleared.slice(0, 4)) expect(stored?.job, key).not.toHaveProperty(key);
    expect((await kit.store.feedPage(BOARD)).jobs.map((open) => open.job.jobId)).toEqual([JOB_ID]);
    expect((await kit.store.mine('runner-a')).running).toEqual([]);
    expect(lines(kit, 'job.transition')).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'release', from: 'ASSIGNED', to: 'OPEN', actorId: 'runner-a', ...TAIL },
    ]);
  });

  it('withdraws the accepted offer in the same write and leaves the offer of another runner alone', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    await kit.store.createOffer(anOffer());
    await kit.store.createOffer(anOffer({ runnerId: 'runner-b', runnerName: 'Chitra' }));
    const accepted = anOffer({ status: 'ACCEPTED', version: 2 });
    await kit.store.writeJobAndOffer(assignJob(aJob(), { id: 'runner-a', name: 'Bala' }, 25, NOW, CODE), 1, accepted, 1);
    kit.clock.now = new Date('2026-12-20T06:10:00.000Z');

    const res = await post(kit, 'runnerA', 'release');
    expect([res.status, jobOf(res).status]).toEqual([200, 'OPEN']);
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual({
      ...accepted,
      status: 'WITHDRAWN',
      version: 3,
      updatedAt: '2026-12-20T06:10:00.000Z',
    });
    expect(await kit.store.getOffer(JOB_ID, 'runner-b')).toEqual(anOffer({ runnerId: 'runner-b', runnerName: 'Chitra' }));
  });

  it('leaves a closed offer of the runner alone when a claim assigned the job', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    await kit.store.createOffer(anOffer({ status: 'WITHDRAWN', version: 2 }));
    await kit.store.writeJob(assignJob(aJob(), { id: 'runner-a', name: 'Bala' }, 30, NOW, CODE), 1);

    const res = await post(kit, 'runnerA', 'release');
    expect(res.status).toBe(200);
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer({ status: 'WITHDRAWN', version: 2 }));
  });
});

describe('cancel', () => {
  it('cancels an OPEN job of the poster', async () => {
    const kit = await kitWith(aJob());
    const res = await post(kit, 'poster', 'cancel');
    expect([res.status, jobOf(res).status, jobOf(res).version]).toEqual([200, 'CANCELLED', 2]);
    expect((await kit.store.feedPage(BOARD)).jobs).toEqual([]);
    expect(lines(kit, 'job.transition')).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'cancel', from: 'OPEN', to: 'CANCELLED', actorId: 'poster-1', ...TAIL },
    ]);
  });

  it('cancels an OPEN job whose deadline has passed', async () => {
    const kit = await kitWith(aJob());
    kit.clock.now = new Date('2026-12-20T09:00:00.000Z');
    const res = await post(kit, 'poster', 'cancel');
    expect([res.status, jobOf(res).status]).toEqual([200, 'CANCELLED']);
  });

  it('cancels an ASSIGNED job, which keeps its runner and stays among the jobs that the runner ran', async () => {
    const kit = await kitWith(held('ASSIGNED'));
    const res = await post(kit, 'poster', 'cancel');
    expect(res.status).toBe(200);
    expect(jobOf(res)).toMatchObject({ status: 'CANCELLED', version: 3, runnerId: 'runner-a', handoffCode: CODE });
    expect((await kit.store.mine('runner-a')).running.map((job) => job.status)).toEqual(['CANCELLED']);
  });
});

describe('a move from a status that its row does not allow', () => {
  const REFUSED: Record<Action, JobStatus[]> = {
    pickup: ['PICKED_UP', 'DONE', 'CANCELLED'],
    // The right code on a DONE job is the repeat, so the refused handoff sends a wrong one.
    handoff: ['DONE', 'CANCELLED'],
    release: ['PICKED_UP', 'DONE', 'CANCELLED'],
    cancel: ['PICKED_UP', 'DONE', 'CANCELLED'],
  };

  for (const action of ACTIONS) {
    for (const status of REFUSED[action]) {
      it(`${action} on a ${status} job answers 409 BAD_STATE with current, and the job stays as it was`, async () => {
        const kit = await kitWith(held(status));
        const res = await post(kit, partyOf(action), action, bodyOf(action, WRONG));

        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('BAD_STATE');
        expect(errorOf(res).current).toEqual({ status, version: 2 });
        expect(await kit.store.getJob(JOB_ID)).toEqual(held(status));
        expect(lines(kit, 'job.transition')).toEqual([]);
        expect(lines(kit, 'job.transition_refused')).toEqual([
          { event: 'job.transition_refused', jobId: JOB_ID, action, actorId: SUBS[partyOf(action)], reason: 'BAD_STATE', ...TAIL },
        ]);
      });
    }
  }

  for (const action of ['pickup', 'handoff', 'release'] as const) {
    it(`${action} on an OPEN job answers 403, because an open job has no runner`, async () => {
      const kit = await kitWith(aJob());
      const res = await post(kit, 'runnerA', action);
      expect([res.status, errorOf(res).code]).toEqual([403, 'FORBIDDEN']);
      expect(await kit.store.getJob(JOB_ID)).toEqual(aJob());
    });
  }
});

describe('who may send a move', () => {
  const NOT_THE_PARTY: Array<[Person, Action]> = [
    ['runnerB', 'pickup'],
    ['runnerB', 'handoff'],
    ['runnerB', 'release'],
    ['runnerB', 'cancel'],
    ['poster', 'pickup'],
    ['poster', 'handoff'],
    ['poster', 'release'],
    ['runnerA', 'cancel'],
  ];

  for (const [who, action] of NOT_THE_PARTY) {
    it(`${who} gets 403 FORBIDDEN for a ${action}, with no current, and the job stays as it was`, async () => {
      const kit = await kitWith(held('ASSIGNED'));
      const res = await post(kit, who, action);

      expect(res.status).toBe(403);
      expect(errorOf(res).code).toBe('FORBIDDEN');
      expect(errorOf(res).current).toBeUndefined();
      expect(await kit.store.getJob(JOB_ID)).toEqual(held('ASSIGNED'));
      expect(lines(kit, 'job.transition_refused').map((line) => line.reason)).toEqual(['FORBIDDEN']);
    });
  }

  it('answers 403 before 400 and before 409', async () => {
    const kit = await kitWith(held('DONE'));
    const res = await post(kit, 'poster', 'handoff', { code: 'abc' });
    expect([res.status, errorOf(res).code]).toEqual([403, 'FORBIDDEN']);
  });

  it('answers 400 before 409', async () => {
    const kit = await kitWith(held('CANCELLED'));
    const res = await post(kit, 'runnerA', 'handoff', { code: 'abc' });
    expect([res.status, errorOf(res).code]).toEqual([400, 'VALIDATION_FAILED']);
  });

  for (const action of ACTIONS) {
    it(`${action} on a job that does not exist answers 404 NOT_FOUND and logs the refusal`, async () => {
      const kit = buildKit();
      const res = await post(kit, partyOf(action), action);
      expect([res.status, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
      expect(lines(kit, 'job.transition_refused')).toEqual([
        { event: 'job.transition_refused', jobId: JOB_ID, action, actorId: SUBS[partyOf(action)], reason: 'NOT_FOUND', ...TAIL },
      ]);
    });

    it(`${action} on a path that holds no job id answers 404 without a read, and the text reaches no log line`, async () => {
      const kit = buildKit((deps) =>
        buildRoutes({ ...deps, store: storeWith(deps.store, { getJob: () => Promise.reject(new Error('read')) }) }),
      );
      const res = await kit.send(partyOf(action), 'POST', `/v1/jobs/not-a-job/${action}`, { body: bodyOf(action) });
      expect([res.status, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
      expect(kit.lines.filter((line) => line.event !== 'http.request')).toEqual([]);
      expect(JSON.stringify(kit.lines)).not.toContain('not-a-job');
    });

    it(`${action} on a job of another board answers 404 NOT_FOUND, and the job stays as it was`, async () => {
      const kit = await kitWith(held('ASSIGNED'));
      const res = await post(kit, 'outsider', action);
      expect([res.status, errorOf(res).code]).toEqual([404, 'NOT_FOUND']);
      expect(await kit.store.getJob(JOB_ID)).toEqual(held('ASSIGNED'));
      expect(lines(kit, 'job.transition_refused').map((line) => line.reason)).toEqual(['NOT_FOUND']);
    });
  }

  it('answers 404 to the poster and the runner of a job that sits on another board than theirs', async () => {
    const elsewhere = held('ASSIGNED');
    elsewhere.job.campus = 'open';
    const kit = await kitWith(elsewhere);
    for (const action of ACTIONS) {
      const res = await post(kit, partyOf(action), action);
      expect([res.status, errorOf(res).code], action).toEqual([404, 'NOT_FOUND']);
    }
  });
});

describe('a write that another write overtook', () => {
  /** A kit whose store runs `overtake` once, between the route's first read of the job and its write. */
  async function racingKit(stored: StoredJob, overtake: (store: Store) => Promise<unknown>): Promise<Kit> {
    let raced = false;
    const kit = buildKit((deps) => {
      const inner = deps.store;
      const store = storeWith(inner, {
        async getJob(jobId) {
          const read = await inner.getJob(jobId);
          if (!raced) {
            raced = true;
            await overtake(inner);
          }
          return read;
        },
      });
      return buildRoutes({ ...deps, store });
    });
    await kit.store.createJob(stored);
    return kit;
  }

  const overtaken = (change: Partial<StoredJob['job']>, wrongTries = 0): StoredJob => {
    const before = held('ASSIGNED');
    return { ...before, wrongTries, job: { ...before.job, ...change, version: 3 } };
  };

  it('never accepts a right code that a cancel of the poster overtook', async () => {
    const kit = await racingKit(held('ASSIGNED'), (store) => store.writeJob(overtaken({ status: 'CANCELLED' }), 2));
    const res = await post(kit, 'runnerA', 'handoff');

    expect([res.status, errorOf(res).code]).toEqual([409, 'BAD_STATE']);
    expect(errorOf(res).current).toEqual({ status: 'CANCELLED', version: 3 });
    expect(await kit.store.getJob(JOB_ID)).toEqual(overtaken({ status: 'CANCELLED' }));
    expect(lines(kit, 'job.transition')).toEqual([]);
    expect(lines(kit, 'job.write_conflict')).toEqual([
      { event: 'job.write_conflict', jobId: JOB_ID, action: 'handoff', actorId: 'runner-a', expectVersion: 2, attempt: 1, ...TAIL },
    ]);
  });

  it('never accepts a right code that the fifth wrong try overtook', async () => {
    const locked = overtaken({}, MAX_WRONG_CODES);
    const kit = await racingKit(held('ASSIGNED', MAX_WRONG_CODES - 1), (store) => store.writeJob(locked, 2));
    const res = await post(kit, 'runnerA', 'handoff');

    expect([res.status, errorOf(res).code]).toEqual([423, 'CODE_LOCKED']);
    expect(await kit.store.getJob(JOB_ID)).toEqual(locked);
  });

  it('reads again after an earlier wrong try overtook the right code, and closes the job on the new version', async () => {
    const kit = await racingKit(held('ASSIGNED'), (store) => store.writeJob(overtaken({}, 1), 2));
    const res = await post(kit, 'runnerA', 'handoff');

    expect([res.status, jobOf(res).status, jobOf(res).version]).toEqual([200, 'DONE', 4]);
    expect(await kit.store.getJob(JOB_ID)).toMatchObject({ wrongTries: 1, job: { status: 'DONE', version: 4 } });
  });

  it('answers a release that a pickup overtook with 409 and the status that is there now', async () => {
    const kit = await racingKit(held('ASSIGNED'), (store) => store.writeJob(overtaken({ status: 'PICKED_UP' }), 2));
    const res = await post(kit, 'runnerA', 'release');

    expect([res.status, errorOf(res).code]).toEqual([409, 'BAD_STATE']);
    expect(errorOf(res).current).toEqual({ status: 'PICKED_UP', version: 3 });
    expect(await kit.store.getJob(JOB_ID)).toEqual(overtaken({ status: 'PICKED_UP' }));
  });

  it('stops with 500 when the write conflicts on every try, and does not loop for ever', async () => {
    const kit = buildKit((deps) => buildRoutes({ ...deps, store: storeWith(deps.store, { writeJob: async () => 'conflict' }) }));
    await kit.store.createJob(held('ASSIGNED'));
    const res = await post(kit, 'runnerA', 'pickup');

    expect([res.status, errorOf(res).code]).toEqual([500, 'INTERNAL']);
    expect(await kit.store.getJob(JOB_ID)).toEqual(held('ASSIGNED'));
    expect(lines(kit, 'job.write_conflict').length).toBeGreaterThan(1);
  });
});

describe('what never leaves', () => {
  it('puts no code into a log line or an error body', async () => {
    const kit = await kitWith(held('ASSIGNED'));
    const answers = [
      await post(kit, 'runnerA', 'handoff', { code: '12ab' }),
      await post(kit, 'runnerA', 'handoff', { code: WRONG }),
      await post(kit, 'runnerB', 'handoff', { code: WRONG }),
      await post(kit, 'runnerA', 'handoff'),
      await post(kit, 'runnerA', 'handoff', { code: WRONG }),
      await post(kit, 'poster', 'cancel'),
    ];
    expect(answers.map((res) => res.status)).toEqual([400, 422, 403, 200, 409, 409]);

    const errors = JSON.stringify(answers.filter((res) => res.status !== 200).map((res) => res.body));
    const logged = JSON.stringify(kit.lines);
    for (const secret of [CODE, WRONG, '12ab', 'Room 214', 'Maggi', '28.61', '77.21']) {
      expect(errors, `an error body holds ${secret}`).not.toContain(secret);
      expect(logged, `a log line holds ${secret}`).not.toContain(secret);
    }
  });

  it('never gives the runner the handoff code or the place, in any answer of the four routes', async () => {
    const asRunner: Array<[JobStatus, Action, unknown, number]> = [
      ['ASSIGNED', 'pickup', undefined, 200],
      ['ASSIGNED', 'handoff', { code: CODE }, 200],
      ['PICKED_UP', 'handoff', { code: CODE }, 200],
      ['DONE', 'handoff', { code: CODE }, 200],
      ['ASSIGNED', 'release', undefined, 200],
      ['ASSIGNED', 'handoff', { code: WRONG }, 422],
      ['DONE', 'pickup', undefined, 409],
      ['ASSIGNED', 'cancel', undefined, 403],
    ];
    for (const [status, action, body, expected] of asRunner) {
      const kit = await kitWith(held(status));
      const res = await post(kit, 'runnerA', action, body);
      expect(res.status, `${action} on ${status}`).toBe(expected);
      for (const key of ['handoffCode', 'lat', 'lon', 'place', 'wrongTries']) {
        expect(holdsKey(res.body, key), `${action} on ${status} holds ${key}`).toBe(false);
      }
    }
  });
});
