import { ErrorBody, JobDetailResponse, JobResponse } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { aJob, anOffer, JOB_ID } from '../../fixtures';
import { buildKit } from '../kit';

const path = `/v1/jobs/${JOB_ID}/rate`;
const done = (over = {}) => aJob({ status: 'DONE', runnerId: 'runner-a', runnerName: 'Bala', agreedPrice: 30, handoffCode: '4821', version: 4, ...over });
const errorOf = (res: { body: unknown }) => ErrorBody.parse(res.body).error;

describe('POST /v1/jobs/{jobId}/rate', () => {
  it("records the poster's thumb for the runner on the job and on the runner's record", async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    const res = await kit.send('poster', 'POST', path, { body: { thumb: 'UP' } });
    expect(res.status).toBe(200);
    const { job } = JobResponse.parse(res.body);
    expect(job.posterThumb).toBe('UP');
    expect(job.version).toBe(5);
    expect(await kit.store.records(['runner-a', 'poster-1'])).toEqual({ 'runner-a': { up: 1, down: 0 } });
  });

  it("records the runner's thumb for the poster", async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    const res = await kit.send('runnerA', 'POST', path, { body: { thumb: 'DOWN' } });
    expect(res.status).toBe(200);
    expect(JobResponse.parse(res.body).job.runnerThumb).toBe('DOWN');
    expect(await kit.store.records(['poster-1'])).toEqual({ 'poster-1': { up: 0, down: 1 } });
  });

  it('answers a double tap with 200 and counts the thumb once', async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    await kit.send('poster', 'POST', path, { body: { thumb: 'UP' } });
    const again = await kit.send('poster', 'POST', path, { body: { thumb: 'UP' } });
    expect(again.status).toBe(200);
    expect(JobResponse.parse(again.body).job.version).toBe(5);
    expect(await kit.store.records(['runner-a'])).toEqual({ 'runner-a': { up: 1, down: 0 } });
  });

  it('refuses a change of mind with 409 BAD_STATE, and keeps the first thumb', async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    await kit.send('poster', 'POST', path, { body: { thumb: 'UP' } });
    const changed = await kit.send('poster', 'POST', path, { body: { thumb: 'DOWN' } });
    expect(changed.status).toBe(409);
    expect(errorOf(changed)).toMatchObject({ code: 'BAD_STATE', current: { status: 'DONE', version: 5 } });
    expect(await kit.store.records(['runner-a'])).toEqual({ 'runner-a': { up: 1, down: 0 } });
  });

  for (const status of ['OPEN', 'ASSIGNED', 'PICKED_UP', 'CANCELLED'] as const) {
    it(`refuses a thumb on a job that is ${status}`, async () => {
      const kit = buildKit();
      await kit.store.createJob(done({ status, ...(status === 'OPEN' || status === 'CANCELLED' ? { runnerId: undefined } : {}) }));
      const res = await kit.send('poster', 'POST', path, { body: { thumb: 'UP' } });
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('BAD_STATE');
      expect(await kit.store.records(['runner-a'])).toEqual({});
    });
  }

  it('refuses anyone but the poster and the runner with 403', async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    const res = await kit.send('runnerB', 'POST', path, { body: { thumb: 'DOWN' } });
    expect(res.status).toBe(403);
    expect(await kit.store.records(['runner-a', 'poster-1'])).toEqual({});
  });

  it('answers 404 for a job on another board, and 400 for a body that is not a thumb', async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    expect((await kit.send('outsider', 'POST', path, { body: { thumb: 'UP' } })).status).toBe(404);
    const bad = await kit.send('poster', 'POST', path, { body: { thumb: 'MEH' } });
    expect(bad.status).toBe(400);
    expect(errorOf(bad).code).toBe('VALIDATION_FAILED');
  });

  it('logs that a job was rated, and never the thumb', async () => {
    const kit = buildKit();
    await kit.store.createJob(done());
    await kit.send('poster', 'POST', path, { body: { thumb: 'DOWN' } });
    const line = kit.lines.find((l) => l.event === 'job.rated');
    expect(line).toMatchObject({ jobId: JOB_ID, actorId: 'poster-1' });
    expect(JSON.stringify(kit.lines)).not.toMatch(/DOWN/);
  });
});

describe('records on GET /v1/jobs/{jobId}', () => {
  it('gives the poster the record of each runner with an offer', async () => {
    const kit = buildKit();
    const earlier = aJob({ jobId: '01JFZZZZZZ0000000000000009', status: 'DONE', runnerId: 'runner-a', version: 4 });
    await kit.store.createJob(earlier);
    await kit.store.rate(aJob({ ...earlier.job, posterThumb: 'UP', version: 5 }), 4, 'runner-a', 'UP');
    await kit.store.createJob(aJob());
    await kit.store.createOffer(anOffer({ runnerId: 'runner-a' }));
    await kit.store.createOffer(anOffer({ runnerId: 'runner-b', runnerName: 'Chitra' }));

    const read = JobDetailResponse.parse((await kit.send('poster', 'GET', `/v1/jobs/${JOB_ID}`)).body);
    expect(read.records).toEqual({ 'runner-a': { up: 1, down: 0 } });
  });

  it('sends no records when nobody named has a thumb', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    const res = await kit.send('runnerA', 'GET', `/v1/jobs/${JOB_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('records');
  });
});
