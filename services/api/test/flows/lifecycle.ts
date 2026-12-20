// The end of a job as flows over an app. `npm test` runs them on the store in memory, and
// `test/integration/lifecycle-flows.int.test.ts` runs the same functions on the DynamoDB table.
import { ErrorBody, JobResponse, type Job } from '@oddjobs/contracts';
import { expect, vi } from 'vitest';
import type { Store } from '../../src/store/store';

export type Who = 'poster' | 'runnerA' | 'runnerB';

export interface Answer {
  status: number;
  body: unknown;
}

/** What a flow needs from the API under test. */
export interface LifecycleApp {
  store: Store;
  send(who: Who, method: string, path: string, body?: unknown): Promise<Answer>;
  /** A fresh job of the poster that runnerA holds, and the code that only the poster sees. */
  assigned(): Promise<{ jobId: string; code: string }>;
  /** The job as the poster reads it. */
  read(jobId: string): Promise<Job>;
  /** Whether the feed of the board holds the job. A feed that trails a write gets time to show `expected`. */
  feedHolds(jobId: string, expected: boolean): Promise<boolean>;
}

/** A four-digit code that is not `code`, as the smoke script makes it. */
export const wrongOf = (code: string) => String((Number(code) + 1) % 10_000).padStart(4, '0');

/** True when `key` is a key of `value` or of anything inside it. */
export function holdsKey(value: unknown, key: string): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (!Array.isArray(value) && Object.hasOwn(value, key)) return true;
  return Object.values(value).some((inner) => holdsKey(inner, key));
}

const errorOf = (res: Answer) => ErrorBody.parse(res.body).error;

export async function fiveWrongCodesLockTheJob(app: LifecycleApp): Promise<void> {
  const { jobId, code } = await app.assigned();
  const handoff = (sent: string) => app.send('runnerA', 'POST', `/v1/jobs/${jobId}/handoff`, { code: sent });

  for (const triesLeft of [4, 3, 2, 1, 0]) {
    const res = await handoff(wrongOf(code));
    expect(res.status).toBe(422);
    expect(errorOf(res)).toMatchObject({ code: 'BAD_CODE', current: { status: 'ASSIGNED', triesLeft } });
  }
  for (const sent of [code, wrongOf(code)]) {
    const res = await handoff(sent);
    expect(res.status).toBe(423);
    expect(errorOf(res).code).toBe('CODE_LOCKED');
  }
  expect((await app.read(jobId)).status).toBe('ASSIGNED');
}

/** Five wrong codes sent together count as five: no try is lost, so the lock cannot be outrun. */
export async function wrongCodesAtTheSameMomentAreAllCounted(app: LifecycleApp): Promise<void> {
  const { jobId, code } = await app.assigned();
  const handoff = (sent: string) => app.send('runnerA', 'POST', `/v1/jobs/${jobId}/handoff`, { code: sent });

  const tries = await Promise.all([1, 2, 3, 4, 5].map(() => handoff(wrongOf(code))));
  expect(tries.map((res) => res.status)).toEqual([422, 422, 422, 422, 422]);
  const left = tries.map((res) => errorOf(res).current?.triesLeft);
  expect([...left].sort()).toEqual([0, 1, 2, 3, 4]);

  const right = await handoff(code);
  expect(right.status).toBe(423);
  expect((await app.read(jobId)).status).toBe('ASSIGNED');
}

export async function aReleasePutsTheJobBackInTheFeed(app: LifecycleApp): Promise<void> {
  const { jobId } = await app.assigned();
  expect(await app.feedHolds(jobId, false)).toBe(false);

  const res = await app.send('runnerA', 'POST', `/v1/jobs/${jobId}/release`);
  expect(res.status).toBe(200);
  const cleared = ['runnerId', 'runnerName', 'agreedPrice', 'handoffCode'];
  const { job } = JobResponse.parse(res.body);
  expect(job).toMatchObject({ jobId, status: 'OPEN' });
  for (const key of cleared) expect(job).not.toHaveProperty(key);

  expect(await app.feedHolds(jobId, true)).toBe(true);
  const read = await app.read(jobId);
  expect(read).toMatchObject({ status: 'OPEN', version: job.version });
  for (const key of cleared) expect(read).not.toHaveProperty(key);
}

export async function theRightCodeClosesAFreshJob(app: LifecycleApp): Promise<void> {
  const { jobId, code } = await app.assigned();
  const path = `/v1/jobs/${jobId}`;

  const right = await app.send('runnerA', 'POST', `${path}/handoff`, { code });
  expect(right.status).toBe(200);
  const closed = JobResponse.parse(right.body).job;
  expect(closed).toMatchObject({ jobId, status: 'DONE' });
  expect(holdsKey(right.body, 'handoffCode')).toBe(false);

  const again = await app.send('runnerA', 'POST', `${path}/handoff`, { code });
  expect(again).toEqual(right);

  const cancel = await app.send('poster', 'POST', `${path}/cancel`);
  expect(cancel.status).toBe(409);
  expect(errorOf(cancel)).toMatchObject({ code: 'BAD_STATE', current: { status: 'DONE', version: closed.version } });
  expect(await app.read(jobId)).toMatchObject({ status: 'DONE', version: closed.version });
}

/** A right code and a cancel that start together: one of them wins, and the other sees where the job went. */
export async function aHandoffAndACancelHaveOneWinner(app: LifecycleApp, first: 'handoff' | 'cancel'): Promise<void> {
  const { jobId, code } = await app.assigned();
  const path = `/v1/jobs/${jobId}`;
  const sendHandoff = () => app.send('runnerA', 'POST', `${path}/handoff`, { code });
  const sendCancel = () => app.send('poster', 'POST', `${path}/cancel`);

  const sent = first === 'handoff' ? [sendHandoff(), sendCancel()] : [sendCancel(), sendHandoff()];
  const [one, two] = await Promise.all(sent);
  const [handoff, cancel] = first === 'handoff' ? [one, two] : [two, one];
  if (handoff === undefined || cancel === undefined) throw new Error('two requests were sent');

  expect([handoff.status, cancel.status].sort()).toEqual([200, 409]);
  const [winner, loser] = handoff.status === 200 ? (['DONE', cancel] as const) : (['CANCELLED', handoff] as const);
  const read = await app.read(jobId);
  expect(read.status).toBe(winner);
  expect(errorOf(loser)).toMatchObject({ code: 'BAD_STATE', current: { status: winner, version: read.version } });
}

export async function runnerActionStaysWithItsAssignment(
  app: LifecycleApp,
  action: 'pickup' | 'handoff' | 'release',
): Promise<void> {
  const { jobId, code } = await app.assigned();
  const path = `/v1/jobs/${jobId}`;
  const { store } = app;
  const writeJob = store.writeJob.bind(store);
  const write = vi.spyOn(store, 'writeJob').mockImplementationOnce(async (...args) => {
    expect((await app.send('runnerA', 'POST', `${path}/release`)).status).toBe(200);
    expect((await app.send('runnerA', 'POST', `${path}/claim`)).status).toBe(200);
    return writeJob(...args);
  });

  try {
    const result = await app.send('runnerA', 'POST', `${path}/${action}`, action === 'handoff' ? { code } : undefined);
    expect(result.status).toBe(409);
    expect(errorOf(result)).toMatchObject({ code: 'BAD_STATE', current: { status: 'ASSIGNED', version: 4 } });
    expect(await app.read(jobId)).toMatchObject({ status: 'ASSIGNED', version: 4 });
    expect((await store.getJob(jobId))?.wrongTries).toBe(0);
  } finally {
    write.mockRestore();
  }
}
