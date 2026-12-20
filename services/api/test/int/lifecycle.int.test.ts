// B5: pickup, handoff, release and cancel on a real table, then smoke steps 9 and 10.
import { JobResponse } from '@oddjobs/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Store } from '../../src/store';
import { api, freshCampus, jobBody, openTable, user } from './harness';

let store: Store;
let close: () => Promise<void>;
beforeAll(async () => ({ store, close } = await openTable()));
afterAll(async () => close?.());

/** A job posted and claimed by r1. The poster's view holds the code. */
async function assigned() {
  const campus = freshCampus();
  const poster = user('asha', campus);
  const r1 = user('ravi', campus);
  const r2 = user('meera', campus);
  const h = api(store, { code: () => '0427' });
  const job = JobResponse.parse((await h.call(poster, 'POST', '/v1/jobs', jobBody(h.clock.now))).body).job;
  expect((await h.call(r1, 'POST', `/v1/jobs/${job.jobId}/claim`)).status).toBe(200);
  const p = (action: string) => `/v1/jobs/${job.jobId}/${action}`;
  return { ...h, campus, poster, r1, r2, job, p };
}

describe('pickup, handoff, release and cancel on a real table', () => {
  it('lets the runner pick up, and refuses the poster with FORBIDDEN and a second pickup with BAD_STATE', async () => {
    const { call, poster, r1, p } = await assigned();
    expect((await call(poster, 'POST', p('pickup'))).body.error.code).toBe('FORBIDDEN');
    const picked = await call(r1, 'POST', p('pickup'));
    expect(picked.status).toBe(200);
    expect(picked.body.job).toMatchObject({ status: 'PICKED_UP', version: 3 });
    const again = await call(r1, 'POST', p('pickup'));
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: 'BAD_STATE', current: { status: 'PICKED_UP', version: 3 } });
  });

  it('runs smoke steps 9 and 10: wrong code, right code, DONE, a later cancel refused, and nothing shown to an outsider', async () => {
    const { call, poster, r1, r2, job, p } = await assigned();
    const code = (await call(poster, 'GET', `/v1/jobs/${job.jobId}`)).body.job.handoffCode;
    expect(code).toBe('0427');

    const wrong = await call(r1, 'POST', p('handoff'), { code: '1111' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error).toMatchObject({ code: 'BAD_CODE', current: { triesLeft: 4 } });
    expect((await store.getJob(job.jobId))?.version).toBe(3);

    const right = await call(r1, 'POST', p('handoff'), { code });
    expect(right.status).toBe(200);
    expect(right.body.job).toMatchObject({ status: 'DONE', version: 4 });
    expect(right.body.job).not.toHaveProperty('handoffCode');

    const repeat = await call(r1, 'POST', p('handoff'), { code });
    expect(repeat.status).toBe(200);
    expect((await store.getJob(job.jobId))?.version).toBe(4);

    const cancel = await call(poster, 'POST', p('cancel'));
    expect(cancel.status).toBe(409);
    expect(cancel.body.error).toMatchObject({ code: 'BAD_STATE', current: { status: 'DONE', version: 4 } });

    const outsider = (await call(r2, 'GET', `/v1/jobs/${job.jobId}`)).body.job;
    expect(outsider.status).toBe('DONE');
    expect(outsider).not.toHaveProperty('handoffCode');
    expect(outsider).not.toHaveProperty('dropExact');
  });

  it('locks the code after five wrong tries, even against the right code', async () => {
    const { call, r1, job, p } = await assigned();
    for (let left = 4; left >= 0; left--) {
      const res = await call(r1, 'POST', p('handoff'), { code: '9999' });
      expect(res.status).toBe(422);
      expect(res.body.error.current.triesLeft).toBe(left);
    }
    const locked = await call(r1, 'POST', p('handoff'), { code: '0427' });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('CODE_LOCKED');
    expect((await store.getJob(job.jobId))).toMatchObject({ status: 'ASSIGNED', wrongTries: 5, version: 7 });
  });

  it('refuses a handoff from anyone but the runner, and never logs the code', async () => {
    const { call, poster, r2, p, lines } = await assigned();
    expect((await call(poster, 'POST', p('handoff'), { code: '0427' })).body.error.code).toBe('FORBIDDEN');
    expect((await call(r2, 'POST', p('handoff'), { code: '0427' })).body.error.code).toBe('FORBIDDEN');
    expect(JSON.stringify(lines)).not.toContain('0427');
  });

  it('puts a released job back in the feed with no runner, no code, and the accepted offer withdrawn', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const r1 = user('ravi', campus);
    const r2 = user('meera', campus);
    const { call, clock } = api(store);
    const job = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now))).body).job;
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    expect((await call(poster, 'POST', `/v1/jobs/${job.jobId}/offers/${r1.sub}/accept`, { version: 1 })).status).toBe(200);
    expect((await call(r2, 'GET', '/v1/jobs')).body.jobs).toEqual([]);

    expect((await call(poster, 'POST', `/v1/jobs/${job.jobId}/release`)).body.error.code).toBe('FORBIDDEN');
    const released = await call(r1, 'POST', `/v1/jobs/${job.jobId}/release`);
    expect(released.status).toBe(200);
    expect(released.body.job).toMatchObject({ status: 'OPEN', version: 3 });
    for (const k of ['runnerId', 'runnerName', 'agreedPrice', 'handoffCode']) expect(released.body.job).not.toHaveProperty(k);

    const item = await store.getJob(job.jobId);
    for (const k of ['runnerId', 'handoffCode', 'GSI3PK', 'GSI3SK']) expect(item).not.toHaveProperty(k);
    expect(item).toMatchObject({ GSI1PK: `OPEN#${campus}`, wrongTries: 0 });
    expect((await call(r2, 'GET', '/v1/jobs')).body.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([job.jobId]);
    expect((await store.getOffer(job.jobId, r1.sub))?.status).toBe('WITHDRAWN');
    expect((await call(r1, 'GET', '/v1/jobs/mine')).body.running).toEqual([]);

    // Someone else can now claim it.
    expect((await call(r2, 'POST', `/v1/jobs/${job.jobId}/claim`)).status).toBe(200);
  });

  it('refuses a release once picked up', async () => {
    const { call, r1, p } = await assigned();
    await call(r1, 'POST', p('pickup'));
    expect((await call(r1, 'POST', p('release'))).body.error).toMatchObject({ code: 'BAD_STATE', current: { status: 'PICKED_UP' } });
  });

  it('lets the poster cancel from OPEN and from ASSIGNED, but not from PICKED_UP', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const r1 = user('ravi', campus);
    const { call, clock } = api(store);
    const open = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now))).body).job;
    expect((await call(r1, 'POST', `/v1/jobs/${open.jobId}/cancel`)).body.error.code).toBe('FORBIDDEN');
    const cancelled = await call(poster, 'POST', `/v1/jobs/${open.jobId}/cancel`);
    expect(cancelled.body.job).toMatchObject({ status: 'CANCELLED', version: 2 });
    expect((await call(r1, 'GET', '/v1/jobs')).body.jobs).toEqual([]);
    expect((await call(r1, 'POST', `/v1/jobs/${open.jobId}/claim`)).body.error.code).toBe('JOB_NOT_OPEN');

    const { call: call2, poster: p2, r1: run2, p } = await assigned();
    expect((await call2(p2, 'POST', p('cancel'))).body.job.status).toBe('CANCELLED');
    expect((await call2(run2, 'POST', p('handoff'), { code: '0427' })).body.error.code).toBe('BAD_STATE');

    const { call: call3, poster: p3, r1: run3, p: p3path } = await assigned();
    await call3(run3, 'POST', p3path('pickup'));
    expect((await call3(p3, 'POST', p3path('cancel'))).body.error).toMatchObject({ code: 'BAD_STATE', current: { status: 'PICKED_UP' } });
  });

  it('logs every transition of a whole job, from post to DONE', async () => {
    const { call, r1, p, lines, job } = await assigned();
    await call(r1, 'POST', p('pickup'));
    await call(r1, 'POST', p('handoff'), { code: '0427' });
    const moves = lines.filter((l) => l.event === 'job.transition' && l.jobId === job.jobId).map((l) => [l.action, l.from, l.to]);
    expect(moves).toEqual([
      ['post', null, 'OPEN'],
      ['claim', 'OPEN', 'ASSIGNED'],
      ['pickup', 'ASSIGNED', 'PICKED_UP'],
      ['handoff', 'PICKED_UP', 'DONE'],
    ]);
  });
});
