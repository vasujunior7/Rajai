// B4: offers and haggling on a real table, including the two races of the review focus.
import { AcceptResponse, JobResponse, OfferResponse } from '@oddjobs/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Store } from '../../src/store';
import { api, freshCampus, jobBody, openTable, user } from './harness';

let store: Store;
let close: () => Promise<void>;
beforeAll(async () => ({ store, close } = await openTable()));
afterAll(async () => close?.());

const RUNS = Number(process.env.RACE_RUNS ?? 1);

async function scene(extra: Record<string, unknown> = {}) {
  const campus = freshCampus();
  const poster = user('asha', campus);
  const r1 = user('ravi', campus);
  const r2 = user('meera', campus);
  const h = api(store);
  const res = await h.call(poster, 'POST', '/v1/jobs', jobBody(h.clock.now, extra));
  expect(res.status).toBe(201);
  const job = JobResponse.parse(res.body).job;
  const path = (runner: { sub: string }, move: string) => `/v1/jobs/${job.jobId}/offers/${runner.sub}/${move}`;
  return { ...h, campus, poster, r1, r2, job, path };
}

describe('offers on a real table', () => {
  it('runs smoke steps 6 and 7: offer 30, own accept refused, counter 25, accept, assigned at 25', async () => {
    const { call, poster, r1, job, path } = await scene();

    const made = await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30, note: 'It is cold out' });
    expect(made.status).toBe(201);
    expect(OfferResponse.parse(made.body).offer).toMatchObject({ price: 30, round: 1, lastProposedBy: 'RUNNER', status: 'PENDING', version: 1 });

    const own = await call(r1, 'POST', path(r1, 'accept'), { version: 1 });
    expect(own.status).toBe(409);
    expect(own.body.error.code).toBe('NOT_YOUR_TURN');

    const countered = await call(poster, 'POST', path(r1, 'counter'), { price: 25, note: '25 and chai', version: 1 });
    expect(countered.status).toBe(200);
    const offer = OfferResponse.parse(countered.body).offer;
    expect(offer).toMatchObject({ price: 25, round: 2, lastProposedBy: 'POSTER', version: 2 });
    expect(offer.history.map((p) => [p.by, p.price])).toEqual([['RUNNER', 30], ['POSTER', 25]]);

    const accepted = await call(r1, 'POST', path(r1, 'accept'), { version: 2 });
    expect(accepted.status).toBe(200);
    const done = AcceptResponse.parse(accepted.body);
    expect(done.job).toMatchObject({ status: 'ASSIGNED', runnerId: r1.sub, agreedPrice: 25, version: 2 });
    expect(done.job).not.toHaveProperty('handoffCode');
    expect(done.offer).toMatchObject({ status: 'ACCEPTED', version: 3 });

    const asPoster = await call(poster, 'GET', `/v1/jobs/${job.jobId}`);
    expect(asPoster.body.job.handoffCode).toMatch(/^\d{4}$/);
  });

  it('lets the poster accept the runner proposal', async () => {
    const { call, poster, r1, job, path } = await scene();
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    const accepted = await call(poster, 'POST', path(r1, 'accept'), { version: 1 });
    expect(accepted.status).toBe(200);
    expect(accepted.body.job).toMatchObject({ status: 'ASSIGNED', runnerId: r1.sub, agreedPrice: 30 });
    expect(accepted.body.job.handoffCode).toMatch(/^\d{4}$/);
  });

  it('refuses a second offer from the same runner with OFFER_EXISTS, and the poster with OWN_JOB', async () => {
    const { call, poster, r1, job } = await scene();
    expect((await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 })).status).toBe(201);
    const again = await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 28 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('OFFER_EXISTS');
    const own = await call(poster, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 10 });
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('OWN_JOB');
  });

  it('refuses an offer on an expired job with JOB_NOT_OPEN', async () => {
    const { call, clock, r1, job } = await scene({ deadline: new Date(Date.now() + 11 * 60_000).toISOString() });
    clock.advance(12 * 60_000);
    const res = await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('JOB_NOT_OPEN');
  });

  it('allows counters up to round 6 and refuses round 7 with ROUND_LIMIT', async () => {
    const { call, poster, r1, job, path } = await scene();
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    let version = 1;
    for (let round = 2; round <= 6; round++) {
      const who = round % 2 === 0 ? poster : r1;
      const res = await call(who, 'POST', path(r1, 'counter'), { price: 30 - round, version });
      expect(res.status).toBe(200);
      expect(res.body.offer.round).toBe(round);
      version = res.body.offer.version;
    }
    // Round 1 is the runner's, so even rounds are the poster's: round 6 was the poster's, and the
    // runner would make round 7.
    const seventh = await call(r1, 'POST', path(r1, 'counter'), { price: 20, version });
    expect(seventh.status).toBe(409);
    expect(seventh.body.error.code).toBe('ROUND_LIMIT');
    // An accept is still allowed at round 6.
    expect((await call(r1, 'POST', path(r1, 'accept'), { version })).status).toBe(200);
  });

  it('closes an offer by decline or withdraw, and refuses moves on it with OFFER_CLOSED', async () => {
    const { call, poster, r1, r2, job, path } = await scene();
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    await call(r2, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 35 });

    expect((await call(r1, 'POST', path(r1, 'decline'))).body.error.code).toBe('FORBIDDEN');
    const declined = await call(poster, 'POST', path(r1, 'decline'));
    expect(declined.status).toBe(200);
    expect(declined.body.offer).toMatchObject({ status: 'DECLINED', version: 2 });
    expect((await call(poster, 'POST', path(r1, 'counter'), { price: 25, version: 2 })).body.error.code).toBe('OFFER_CLOSED');
    expect((await call(poster, 'POST', path(r1, 'decline'))).body.error.code).toBe('OFFER_CLOSED');

    expect((await call(poster, 'POST', path(r2, 'withdraw'))).body.error.code).toBe('FORBIDDEN');
    const withdrawn = await call(r2, 'POST', path(r2, 'withdraw'));
    expect(withdrawn.body.offer.status).toBe('WITHDRAWN');
    // A declined runner can still claim at the listed price.
    expect((await call(r1, 'POST', `/v1/jobs/${job.jobId}/claim`)).status).toBe(200);
  });

  it('refuses an outsider with FORBIDDEN and an unknown offer with NOT_FOUND', async () => {
    const { call, campus, r1, job, path } = await scene();
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    const outsider = user('zoe', campus);
    expect((await call(outsider, 'POST', path(r1, 'counter'), { price: 1, version: 1 })).body.error.code).toBe('FORBIDDEN');
    expect((await call(outsider, 'POST', path(outsider, 'accept'), { version: 1 })).status).toBe(404);
  });

  it('closes other offers once the job is taken', async () => {
    const { call, poster, r1, r2, job, path } = await scene();
    await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
    await call(r2, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 35 });
    expect((await call(poster, 'POST', path(r1, 'accept'), { version: 1 })).status).toBe(200);
    const late = await call(poster, 'POST', path(r2, 'accept'), { version: 1 });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('JOB_NOT_OPEN');
    expect((await call(poster, 'POST', path(r2, 'counter'), { price: 30, version: 1 })).body.error.code).toBe('OFFER_CLOSED');
  });

  for (let run = 1; run <= RUNS; run++) {
    it(`lets one of an accept and a counter on the same version win (run ${run} of ${RUNS})`, async () => {
      const { call, poster, r1, job, path } = await scene();
      await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
      await call(poster, 'POST', path(r1, 'counter'), { price: 25, version: 1 });
      // Version 2, the poster's proposal: the runner may accept, or counter. Both at once.
      const [accept, counter] = await Promise.all([
        call(r1, 'POST', path(r1, 'accept'), { version: 2 }),
        call(r1, 'POST', path(r1, 'counter'), { price: 28, version: 2 }),
      ]);
      const statuses = [accept.status, counter.status].sort();
      expect(statuses).toEqual([200, 409]);
      const loser = accept.status === 409 ? accept : counter;
      expect(['OFFER_CHANGED', 'OFFER_CLOSED', 'NOT_YOUR_TURN']).toContain(loser.body.error.code);
      const offer = await store.getOffer(job.jobId, r1.sub);
      expect(offer?.version).toBe(3);
      const item = await store.getJob(job.jobId);
      if (accept.status === 200) expect(item).toMatchObject({ status: 'ASSIGNED', agreedPrice: 25 });
      else expect(item).toMatchObject({ status: 'OPEN', version: 1 });
      console.log(`RACE accept-vs-counter run ${run}: winner ${accept.status === 200 ? 'accept' : 'counter'}, loser ${String(loser.body.error.code)}`);
    });

    it(`assigns exactly one runner when an accept races another runner's claim (run ${run} of ${RUNS})`, async () => {
      const { call, poster, r1, r2, job, path } = await scene();
      await call(r1, 'POST', `/v1/jobs/${job.jobId}/offers`, { price: 30 });
      const [accept, claim] = await Promise.all([
        call(poster, 'POST', path(r1, 'accept'), { version: 1 }),
        call(r2, 'POST', `/v1/jobs/${job.jobId}/claim`),
      ]);
      expect([accept.status, claim.status].filter((s) => s === 200)).toHaveLength(1);
      const loser = accept.status === 200 ? claim : accept;
      expect(loser.status).toBe(409);
      expect(loser.body.error.code).toBe('JOB_NOT_OPEN');
      const item = await store.getJob(job.jobId);
      expect(item).toMatchObject({ status: 'ASSIGNED', version: 2, runnerId: accept.status === 200 ? r1.sub : r2.sub });
      const offer = await store.getOffer(job.jobId, r1.sub);
      expect(offer?.status).toBe(accept.status === 200 ? 'ACCEPTED' : 'PENDING');
      console.log(`RACE accept-vs-claim run ${run}: winner ${accept.status === 200 ? 'accept' : 'claim'}`);
    });
  }
});
