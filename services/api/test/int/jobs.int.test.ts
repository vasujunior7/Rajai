import { FeedResponse, JobDetailResponse, JobResponse, MineResponse } from '@oddjobs/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor, jobPk, offeredSk, offerSk, userPk } from '../../src/keys';
import type { Store } from '../../src/store';
import { api, freshCampus, jobBody, openTable, user } from './harness';

let store: Store;
let close: () => Promise<void>;
beforeAll(async () => ({ store, close } = await openTable()));
afterAll(async () => close?.());

describe('post, read and feed on a real table', () => {
  it('posts a job, reads it by key, and finds it through GSI1 for another student without dropExact', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);

    const posted = await call(poster, 'POST', '/v1/jobs', jobBody(clock.now));
    expect(posted.status).toBe(201);
    const { job } = JobResponse.parse(posted.body);
    expect(job).toMatchObject({ status: 'OPEN', version: 1, dropExact: 'Room 214', posterName: 'asha' });

    const byKey = await call(poster, 'GET', `/v1/jobs/${job.jobId}`);
    expect(byKey.status).toBe(200);
    expect(JobDetailResponse.parse(byKey.body)).toEqual({ job, offers: [] });

    const gsi1 = await store.queryIndex('GSI1', `OPEN#${campus}`, { limit: 10 });
    expect(gsi1.items.map((i) => i.jobId)).toEqual([job.jobId]);

    const feed = FeedResponse.parse((await call(runner, 'GET', '/v1/jobs')).body);
    expect(feed.jobs.map((j) => j.jobId)).toEqual([job.jobId]);
    expect(feed.jobs[0]).not.toHaveProperty('dropExact');
    expect(feed.jobs[0]).not.toHaveProperty('handoffCode');
    expect(feed.nextCursor).toBeNull();
  });

  it('keeps campuses apart: no feed entry and 404 by id', async () => {
    const poster = user('asha', freshCampus());
    const outsider = user('zoe', freshCampus());
    const { call, clock } = api(store);
    const { job } = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now))).body);

    expect(FeedResponse.parse((await call(outsider, 'GET', '/v1/jobs')).body).jobs).toEqual([]);
    const read = await call(outsider, 'GET', `/v1/jobs/${job.jobId}`);
    expect(read.status).toBe(404);
    expect(read.body.error.code).toBe('NOT_FOUND');
  });

  it('answers 404 for a job id that does not exist', async () => {
    const { call } = api(store);
    expect((await call(user('a', freshCampus()), 'GET', '/v1/jobs/NOPE')).status).toBe(404);
  });

  it('drops a job from the feed once its deadline passes', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const soon = new Date(clock.now.getTime() + 11 * 60_000).toISOString();
    const { job } = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now, { deadline: soon }))).body);

    expect(FeedResponse.parse((await call(runner, 'GET', '/v1/jobs')).body).jobs).toHaveLength(1);
    clock.advance(12 * 60_000);
    expect(FeedResponse.parse((await call(runner, 'GET', '/v1/jobs')).body).jobs).toEqual([]);
    // Still readable by id, as an open job past its deadline.
    expect((await call(runner, 'GET', `/v1/jobs/${job.jobId}`)).status).toBe(200);
  });

  it('lists the feed newest first and pages with a cursor', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { job } = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now, { title: `Job number ${i}` }))).body);
      ids.push(job.jobId);
      clock.advance(1000);
    }
    const feed = FeedResponse.parse((await call(runner, 'GET', '/v1/jobs')).body);
    expect(feed.jobs.map((j) => j.jobId)).toEqual([...ids].reverse());

    // A page holds 50 jobs, so a cursor is made here from the middle job: the next page starts after it.
    const mid = await store.getJob(ids[1]!);
    const cursor = encodeCursor({ PK: mid!.PK, SK: mid!.SK, GSI1PK: mid!.GSI1PK, GSI1SK: mid!.GSI1SK });
    const page = FeedResponse.parse((await call(runner, 'GET', `/v1/jobs?cursor=${cursor}`)).body);
    expect(page.jobs.map((j) => j.jobId)).toEqual([ids[0]]);

    const foreign = user('zoe', freshCampus());
    expect((await call(foreign, 'GET', `/v1/jobs?cursor=${cursor}`)).status).toBe(400);
  });

  it("lists a poster's jobs under mine, and nothing for someone else", async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const runner = user('ravi', campus);
    const { call, clock } = api(store);
    const { job } = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now))).body);

    const mine = MineResponse.parse((await call(poster, 'GET', '/v1/jobs/mine')).body);
    expect(mine.posted.map((j) => j.jobId)).toEqual([job.jobId]);
    expect(mine.running).toEqual([]);
    expect(mine.offered).toEqual([]);
    expect(MineResponse.parse((await call(runner, 'GET', '/v1/jobs/mine')).body)).toEqual({ posted: [], running: [], offered: [] });
  });

  it('shows the poster every offer and a runner only their own, and lists the offer under mine', async () => {
    const campus = freshCampus();
    const poster = user('asha', campus);
    const r1 = user('ravi', campus);
    const r2 = user('meera', campus);
    const { call, clock } = api(store);
    const { job } = JobResponse.parse((await call(poster, 'POST', '/v1/jobs', jobBody(clock.now))).body);

    // Offers are B4's work. Two are written straight to the table here.
    for (const r of [r1, r2]) {
      const at = clock.now.toISOString();
      await store.putNew({
        PK: jobPk(job.jobId),
        SK: offerSk(r.sub),
        GSI2PK: userPk(r.sub),
        GSI2SK: offeredSk(at, job.jobId),
        jobId: job.jobId,
        runnerId: r.sub,
        runnerName: r.name,
        price: 30,
        lastProposedBy: 'RUNNER',
        round: 1,
        status: 'PENDING',
        history: [{ by: 'RUNNER', price: 30, note: '', at }],
        version: 1,
        createdAt: at,
        updatedAt: at,
      });
    }

    const asPoster = JobDetailResponse.parse((await call(poster, 'GET', `/v1/jobs/${job.jobId}`)).body);
    expect(asPoster.offers.map((o) => o.runnerId).sort()).toEqual([r1.sub, r2.sub].sort());
    const asR1 = JobDetailResponse.parse((await call(r1, 'GET', `/v1/jobs/${job.jobId}`)).body);
    expect(asR1.offers.map((o) => o.runnerId)).toEqual([r1.sub]);
    expect(asR1.job).not.toHaveProperty('dropExact');

    const mine = MineResponse.parse((await call(r1, 'GET', '/v1/jobs/mine')).body);
    expect(mine.offered).toHaveLength(1);
    expect(mine.offered[0]?.job.jobId).toBe(job.jobId);
    expect(mine.offered[0]?.offer.runnerId).toBe(r1.sub);
  });
});
