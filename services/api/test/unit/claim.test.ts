import { ErrorBody, JobResponse, type Job } from '@oddjobs/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createHandler } from '../../src/app';
import { createRoutes } from '../../src/routes';
import type { Item, Store } from '../../src/store';
import { apiEvent, POSTER, type TestUser } from './event';

const NOW = new Date('2026-12-20T18:00:00.000Z');
const RUNNER: TestUser = { sub: 'runner-1', email: 'ravi@college.ac.in', name: 'Ravi' };
const OTHER: TestUser = { sub: 'runner-2', email: 'meera@college.ac.in', name: 'Meera' };

function jobItem(overrides: Partial<Job> = {}): Item {
  return {
    PK: 'JOB#J1',
    SK: 'META',
    jobId: 'J1',
    campus: 'college.ac.in',
    kind: 'FETCH',
    title: 'Milk from the parlour',
    details: '',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: '2026-12-20T19:00:00.000Z',
    status: 'OPEN',
    posterId: POSTER.sub,
    posterName: 'Asha',
    version: 1,
    createdAt: '2026-12-20T17:00:00.000Z',
    updatedAt: '2026-12-20T17:00:00.000Z',
    wrongTries: 0,
    ...overrides,
  };
}

const assignedTo = (who: TestUser, extra: Partial<Job> = {}) =>
  jobItem({ status: 'ASSIGNED', runnerId: who.sub, runnerName: who.name, agreedPrice: 20, handoffCode: '0427', version: 2, ...extra });

function setup(reads: Item[], written?: Item) {
  const getJob = vi.fn();
  for (const r of reads) getJob.mockResolvedValueOnce(r);
  const updateIf = vi.fn(async () => written);
  const lines: Array<Record<string, unknown>> = [];
  const handler = createHandler(
    { stage: 'test', write: (l) => lines.push(JSON.parse(l)) },
    createRoutes({
      store: { getJob, updateIf } as unknown as Store,
      now: () => NOW,
      newId: () => 'X',
      newCode: () => '0427',
      checkPolicy: () => ({ allowed: true }),
    }),
  );
  const claim = (who: TestUser) => handler(apiEvent('POST', '/v1/jobs/J1/claim', { user: who }));
  return { claim, updateIf, lines };
}

const errorOf = (body: string) => ErrorBody.parse(JSON.parse(body)).error;

describe('claim, without a database', () => {
  it('gives the poster 403 OWN_JOB, writes nothing and logs the refusal', async () => {
    const { claim, updateIf, lines } = setup([jobItem()]);
    const res = await claim(POSTER);
    expect(res.statusCode).toBe(403);
    expect(errorOf(res.body).code).toBe('OWN_JOB');
    expect(updateIf).not.toHaveBeenCalled();
    expect(lines[0]).toMatchObject({ event: 'job.transition_refused', jobId: 'J1', action: 'claim', reason: 'OWN_JOB', actorId: POSTER.sub });
  });

  it('gives an expired job 409 JOB_NOT_OPEN with the current state, and writes nothing', async () => {
    const { claim, updateIf } = setup([jobItem({ deadline: '2026-12-20T17:59:59.000Z' })]);
    const res = await claim(RUNNER);
    expect(res.statusCode).toBe(409);
    expect(errorOf(res.body)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'OPEN', version: 1 } });
    expect(updateIf).not.toHaveBeenCalled();
  });

  it("answers the holder's repeat claim with 200 and the same job, and writes nothing", async () => {
    const { claim, updateIf } = setup([assignedTo(RUNNER)]);
    const res = await claim(RUNNER);
    expect(res.statusCode).toBe(200);
    expect(JobResponse.parse(JSON.parse(res.body)).job).toMatchObject({ runnerId: RUNNER.sub, version: 2 });
    expect(updateIf).not.toHaveBeenCalled();
  });

  it('gives someone else 409 JOB_NOT_OPEN on a job that is already assigned', async () => {
    const { claim, updateIf } = setup([assignedTo(OTHER)]);
    const res = await claim(RUNNER);
    expect(errorOf(res.body)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'ASSIGNED', version: 2 } });
    expect(updateIf).not.toHaveBeenCalled();
  });

  it('sends one conditional update that asserts OPEN, the deadline and not the poster', async () => {
    const { claim, updateIf, lines } = setup([jobItem()], assignedTo(RUNNER));
    const res = await claim(RUNNER);
    expect(res.statusCode).toBe(200);
    expect(updateIf).toHaveBeenCalledTimes(1);
    const [key, expr] = updateIf.mock.calls[0] as unknown as [Item, { condition: string; update: string; values: Item }];
    expect(key).toEqual({ PK: 'JOB#J1', SK: 'META' });
    expect(expr.condition).toBe('#status = :open AND deadline > :now AND posterId <> :runner');
    expect(expr.update).toContain('agreedPrice = listedPrice');
    expect(expr.update).toContain('version = version + :one');
    expect(expr.update).toContain('REMOVE GSI1PK, GSI1SK');
    expect(expr.values).toMatchObject({ ':runner': RUNNER.sub, ':now': NOW.toISOString(), ':code': '0427', ':runnerPk': `USER#${RUNNER.sub}` });
    expect(lines[0]).toMatchObject({ event: 'job.transition', jobId: 'J1', action: 'claim', from: 'OPEN', to: 'ASSIGNED', actorId: RUNNER.sub });
    // The runner never sees the code.
    expect(JSON.parse(res.body).job).not.toHaveProperty('handoffCode');
    expect(JSON.stringify(lines)).not.toContain('0427');
  });

  it('turns a lost race into 409 JOB_NOT_OPEN with the winner state', async () => {
    const { claim, lines } = setup([jobItem(), assignedTo(OTHER)], undefined);
    const res = await claim(RUNNER);
    expect(res.statusCode).toBe(409);
    expect(errorOf(res.body)).toMatchObject({ code: 'JOB_NOT_OPEN', message: 'Someone else took this job.', current: { status: 'ASSIGNED', version: 2 } });
    expect(lines.map((l) => l.event)).toEqual(['job.transition_refused', 'http.request']);
  });

  it('turns a lost race against my own double tap into 200', async () => {
    const { claim } = setup([jobItem(), assignedTo(RUNNER)], undefined);
    expect((await claim(RUNNER)).statusCode).toBe(200);
  });
});
