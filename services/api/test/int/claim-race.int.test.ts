// B3: the claim race on a real table. RACE_RUNS sets how many times the 20-way race runs (default 1).
import { JobDetailResponse, JobResponse } from '@oddjobs/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Store } from '../../src/store';
import { api, freshCampus, jobBody, openTable, user } from './harness';

let store: Store;
let close: () => Promise<void>;
beforeAll(async () => ({ store, close } = await openTable()));
afterAll(async () => close?.());

const RUNS = Number(process.env.RACE_RUNS ?? 1);

async function postJob(call: ReturnType<typeof api>['call'], poster: ReturnType<typeof user>, now: Date, extra = {}) {
  const res = await call(poster, 'POST', '/v1/jobs', jobBody(now, extra));
  expect(res.status).toBe(201);
  return JobResponse.parse(res.body).job;
}

describe('claim on a real table', () => {
  it('gives the poster OWN_JOB', async () => {
    const poster = user('asha', freshCampus());
    const { call, clock } = api(store);
    const job = await postJob(call, poster, clock.now);
    const res = await call(poster, 'POST', `/v1/jobs/${job.jobId}/claim`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('OWN_JOB');
  });

  it('gives an expired job JOB_NOT_OPEN', async () => {
    const campus = freshCampus();
    const { call, clock } = api(store);
    const job = await postJob(call, user('asha', campus), clock.now, {
      deadline: new Date(clock.now.getTime() + 11 * 60_000).toISOString(),
    });
    clock.advance(12 * 60_000);
    const res = await call(user('ravi', campus), 'POST', `/v1/jobs/${job.jobId}/claim`);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'OPEN', version: 1 } });
  });

  it("answers the winner's repeat with 200 and writes nothing", async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const job = await postJob(call, poster, clock.now);

    const first = await call(runner, 'POST', `/v1/jobs/${job.jobId}/claim`);
    expect(first.status).toBe(200);
    expect(first.body.job).toMatchObject({ status: 'ASSIGNED', runnerId: runner.sub, agreedPrice: 20, version: 2 });
    const again = await call(runner, 'POST', `/v1/jobs/${job.jobId}/claim`);
    expect(again.status).toBe(200);
    expect((await store.getJob(job.jobId))?.version).toBe(2);
  });

  it('takes a claimed job out of the feed and puts it under the runner in mine, with the code for the poster only', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const job = await postJob(call, poster, clock.now);
    await call(runner, 'POST', `/v1/jobs/${job.jobId}/claim`);

    expect((await call(user('meera', campus), 'GET', '/v1/jobs')).body.jobs).toEqual([]);
    const mine = (await call(runner, 'GET', '/v1/jobs/mine')).body;
    expect(mine.running.map((j: { jobId: string }) => j.jobId)).toEqual([job.jobId]);
    expect(mine.running[0]).not.toHaveProperty('handoffCode');
    expect(mine.running[0].dropExact).toBe('Room 214');
    const asPoster = JobDetailResponse.parse((await call(poster, 'GET', `/v1/jobs/${job.jobId}`)).body);
    expect(asPoster.job.handoffCode).toMatch(/^\d{4}$/);
  });

  it('turns a double tap into two 200s and one write', async () => {
    const campus = freshCampus();
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const job = await postJob(call, user('asha', campus), clock.now);
    const replies = await Promise.all([1, 2].map(() => call(runner, 'POST', `/v1/jobs/${job.jobId}/claim`)));
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect((await store.getJob(job.jobId))?.version).toBe(2);
  });

  for (let run = 1; run <= RUNS; run++) {
    it(`lets exactly one of 20 simultaneous claims win (run ${run} of ${RUNS})`, async () => {
      const campus = freshCampus();
      const poster = user('asha', campus);
      const runners = Array.from({ length: 20 }, (_, i) => user(`runner${i}`, campus));
      const { call, clock, lines } = api(store);
      const job = await postJob(call, poster, clock.now);

      const started = Date.now();
      const replies = await Promise.all(runners.map((r) => call(r, 'POST', `/v1/jobs/${job.jobId}/claim`)));
      const ms = Date.now() - started;

      const winners = replies.flatMap((r, i) => (r.status === 200 ? [runners[i]!] : []));
      const losers = replies.filter((r) => r.status === 409 && r.body.error.code === 'JOB_NOT_OPEN');
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(19);

      const item = await store.getJob(job.jobId);
      expect(item).toMatchObject({ status: 'ASSIGNED', runnerId: winners[0]!.sub, version: 2 });
      expect(lines.filter((l) => l.event === 'job.transition' && l.action === 'claim')).toHaveLength(1);
      expect(lines.filter((l) => l.event === 'job.transition_refused' && l.action === 'claim')).toHaveLength(19);
      console.log(`RACE run ${run}: 1 winner, 19 JOB_NOT_OPEN, item version ${String(item?.version)}, ${ms} ms for 20 claims`);
    });
  }
});
