// The rules of docs/PLAN.md sections 5.2 and 5.3 that the table of routes does not show on its own.
import { JobDetailResponse, JobResponse, OfferResponse } from '@oddjobs/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { encodeToken } from '../src/auth';
import { ASHA, MEERA, RAVI, SAM } from '../src/personas';
import { offerKey } from '../src/state';
import { minutesAfter, parsed, refused, Sim, wrongCode } from './helpers';

let sim: Sim;
beforeEach(() => {
  sim = new Sim();
});

describe('who may do what', () => {
  it('lets only the runner pick up, hand off and release: anyone else gets 403 FORBIDDEN', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    for (const other of [ASHA, MEERA]) {
      refused(sim.post(`/v1/jobs/${job.jobId}/pickup`, other), 403, 'FORBIDDEN');
      refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, other, { code: sim.stored(job.jobId).handoffCode }), 403, 'FORBIDDEN');
      refused(sim.post(`/v1/jobs/${job.jobId}/release`, other), 403, 'FORBIDDEN');
    }
    expect(sim.stored(job.jobId)).toMatchObject({ status: 'ASSIGNED', version: 2 });
  });

  it('lets only the poster cancel', () => {
    const job = sim.postJob(ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/cancel`, RAVI), 403, 'FORBIDDEN');
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/cancel`, RAVI), 403, 'FORBIDDEN');
  });

  it('keeps a third person out of an offer thread', () => {
    const job = sim.postJob(ASHA);
    const offer = sim.offer(job.jobId, RAVI);
    refused(sim.counter(job.jobId, RAVI, MEERA, 10, offer.version), 403, 'FORBIDDEN');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, MEERA, { version: offer.version }), 403, 'FORBIDDEN');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, MEERA), 403, 'FORBIDDEN');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/withdraw`, MEERA), 403, 'FORBIDDEN');
  });

  it('lets only the poster decline and only the runner withdraw', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, RAVI), 403, 'FORBIDDEN');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/withdraw`, ASHA), 403, 'FORBIDDEN');
  });

  it('lets the poster decline a pending offer after their own counter, as the table of 5.3 says', () => {
    const job = sim.postJob(ASHA);
    const offer = sim.offer(job.jobId, RAVI, 40);
    sim.counter(job.jobId, RAVI, ASHA, 30, offer.version);
    const declined = parsed(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA), 200, OfferResponse).offer;
    expect(declined).toMatchObject({ status: 'DECLINED', version: 3 });
  });

  it('refuses an accept of a declined offer on a job that is still open with 409 OFFER_CLOSED', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI, 40);
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: 2 }), 409, 'OFFER_CLOSED');
    expect(error.current).toEqual({ status: 'DECLINED', version: 2 });
    expect(sim.stored(job.jobId).status).toBe('OPEN');
  });

  it('answers 404 NOT_FOUND for an offer that does not exist', () => {
    const job = sim.postJob(ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: 1 }), 404, 'NOT_FOUND');
  });
});

describe('the board of a caller', () => {
  it('puts a job of a verified listed address on its domain, and any other job on open', () => {
    expect(sim.postJob(ASHA).campus).toBe('campus.example');
    expect(sim.postJob(SAM).campus).toBe('open');
  });

  it('puts an unverified address of a listed domain on open, and the smoke domain on its own board', () => {
    // The claim reaches a function as text, so the text `true` counts too.
    const tokenOf = (email: string, verified: boolean | 'true') =>
      encodeToken({ sub: 'u-1', email, email_verified: verified, name: 'Test', token_use: 'id' });
    const board = (token: string) =>
      parsed(sim.call('POST', '/v1/jobs', undefined, { authorization: `Bearer ${token}`, body: sim.draft() }), 201, JobResponse).job.campus;

    expect(board(tokenOf('new@campus.example', false))).toBe('open');
    expect(board(tokenOf('New@Campus.Example', 'true'))).toBe('campus.example');
    expect(board(tokenOf('probe@smoke.oddjobs.test', false))).toBe('smoke.oddjobs.test');
  });
});

describe('versions', () => {
  it('raises the version of a job by one on every write', () => {
    const job = sim.postJob(ASHA);
    expect(job.version).toBe(1);
    const versions = [
      sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI),
      sim.post(`/v1/jobs/${job.jobId}/release`, RAVI),
      sim.post(`/v1/jobs/${job.jobId}/claim`, MEERA),
      sim.post(`/v1/jobs/${job.jobId}/pickup`, MEERA),
      sim.post(`/v1/jobs/${job.jobId}/handoff`, MEERA, { code: sim.stored(job.jobId).handoffCode }),
    ].map((answer) => parsed(answer, 200, JobResponse).job.version);
    expect(versions).toEqual([2, 3, 4, 5, 6]);
  });

  it('refuses an accept and a counter that name an old version, and writes nothing', () => {
    const job = sim.postJob(ASHA);
    const offer = sim.offer(job.jobId, RAVI, 40);
    sim.counter(job.jobId, RAVI, ASHA, 30, offer.version);
    const before = structuredClone(sim.state.offers.get(offerKey(job.jobId, RAVI.sub)));

    refused(sim.counter(job.jobId, RAVI, RAVI, 35, 1), 409, 'OFFER_CHANGED');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, RAVI, { version: 1 }), 409, 'OFFER_CHANGED');
    expect(sim.state.offers.get(offerKey(job.jobId, RAVI.sub))).toEqual(before);
    expect(sim.stored(job.jobId).status).toBe('OPEN');
  });
});

describe('the round limit', () => {
  it('stops the haggling at round 6 and still lets the other party accept', () => {
    const job = sim.postJob(ASHA);
    let version = sim.offer(job.jobId, RAVI, 40).version;
    const rounds = [1];
    for (const by of [ASHA, RAVI, ASHA, RAVI, ASHA]) {
      const { offer } = parsed(sim.counter(job.jobId, RAVI, by, 30, version), 200, OfferResponse);
      version = offer.version;
      rounds.push(offer.round);
    }
    expect(rounds).toEqual([1, 2, 3, 4, 5, 6]);

    refused(sim.counter(job.jobId, RAVI, RAVI, 35, version), 409, 'ROUND_LIMIT');
    refused(sim.counter(job.jobId, RAVI, ASHA, 35, version), 409, 'NOT_YOUR_TURN');
    const accepted = sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, RAVI, { version });
    expect(accepted.status).toBe(200);
    expect(sim.stored(job.jobId)).toMatchObject({ status: 'ASSIGNED', agreedPrice: 30 });
  });
});

describe('the handoff code', () => {
  it('counts down triesLeft on each wrong code, then locks with 423 even for the right code', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const triesLeft = [1, 2, 3, 4, 5].map(
      () => refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) }), 422, 'BAD_CODE').current?.triesLeft,
    );
    expect(triesLeft).toEqual([4, 3, 2, 1, 0]);

    refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 423, 'CODE_LOCKED');
    expect(sim.stored(job.jobId)).toMatchObject({ status: 'ASSIGNED', version: 2 });
  });

  it('closes the job with the right code after four wrong ones', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    for (let i = 0; i < 4; i++) sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) });
    expect(parsed(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 200, JobResponse).job.status).toBe('DONE');
  });

  it('closes a job that was picked up', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI);
    expect(parsed(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 200, JobResponse).job.status).toBe('DONE');
  });
});

describe('the two repeats that answer 200 and write nothing', () => {
  it('answers a claim from the runner who holds the job with the same job', () => {
    const job = sim.postJob(ASHA);
    const first = parsed(sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI), 200, JobResponse).job;
    sim.tick(3);
    const again = parsed(sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI), 200, JobResponse).job;
    expect(again).toEqual(first);
    expect(sim.stored(job.jobId)).toMatchObject({ version: 2, updatedAt: first.updatedAt });
  });

  it('answers a handoff with the right code from the runner who closed the job with the same job', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const first = parsed(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 200, JobResponse).job;
    sim.tick(3);
    const again = parsed(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 200, JobResponse).job;
    expect(again).toEqual(first);
    expect(sim.stored(job.jobId)).toMatchObject({ version: 3, updatedAt: first.updatedAt });
  });

  it('refuses a handoff with a wrong code on a job that is done with 409 BAD_STATE', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode });
    refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) }), 409, 'BAD_STATE');
    expect(sim.state.wrongCodes.size).toBe(0);
  });
});

describe('release', () => {
  it('clears a locked code and gives the next assignment a fresh code and all its tries', () => {
    const job = sim.postJob(ASHA);
    const path = `/v1/jobs/${job.jobId}`;
    const firstOffer = sim.offer(job.jobId, RAVI);
    sim.post(`${path}/offers/${RAVI.sub}/accept`, ASHA, { version: firstOffer.version });
    const first = sim.stored(job.jobId).handoffCode;
    expect(first).toMatch(/^\d{4}$/);
    for (let i = 0; i < 5; i++) {
      refused(sim.post(`${path}/handoff`, RAVI, { code: wrongCode(first) }), 422, 'BAD_CODE');
    }
    refused(sim.post(`${path}/handoff`, RAVI, { code: first }), 423, 'CODE_LOCKED');

    parsed(sim.post(`${path}/release`, RAVI), 200, JobResponse);
    expect.soft(sim.stored(job.jobId).handoffCode).toBeUndefined();
    expect.soft(sim.state.wrongCodes.has(job.jobId)).toBe(false);
    parsed(sim.post(`${path}/claim`, MEERA), 200, JobResponse);
    const second = sim.stored(job.jobId).handoffCode;
    expect.soft(second).not.toBe(first);

    const oldCode = refused(sim.post(`${path}/handoff`, MEERA, { code: first }), 422, 'BAD_CODE');
    expect(oldCode.current?.triesLeft).toBe(4);
    expect(parsed(sim.post(`${path}/handoff`, MEERA, { code: second }), 200, JobResponse).job.status).toBe('DONE');
  });

  it('clears the runner and the agreed price and withdraws the accepted offer', () => {
    const job = sim.postJob(ASHA);
    const offer = sim.offer(job.jobId, RAVI, 35);
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: offer.version });
    expect(sim.stored(job.jobId)).toMatchObject({ runnerId: RAVI.sub, agreedPrice: 35 });

    const released = parsed(sim.post(`/v1/jobs/${job.jobId}/release`, RAVI), 200, JobResponse).job;
    expect(released.status).toBe('OPEN');
    for (const field of ['runnerId', 'runnerName', 'agreedPrice']) {
      expect(released).not.toHaveProperty(field);
      expect(sim.stored(job.jobId)).not.toHaveProperty(field);
    }
    expect(sim.state.offers.get(offerKey(job.jobId, RAVI.sub))).toMatchObject({ status: 'WITHDRAWN', version: 3 });
  });

  it('puts the job back in the feed, where someone else can claim it', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/release`, RAVI);
    expect(parsed(sim.post(`/v1/jobs/${job.jobId}/claim`, MEERA), 200, JobResponse).job.runnerId).toBe(MEERA.sub);
  });
});

describe('expiry', () => {
  it('is computed on read: a job past its deadline stays OPEN in the store and takes no claim and no offer', () => {
    const job = sim.postJob(ASHA, { deadline: minutesAfter(sim.now, 30).toISOString() });
    sim.tick(31);

    const claim = refused(sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI), 409, 'JOB_NOT_OPEN');
    expect(claim.current).toEqual({ status: 'OPEN', version: 1 });
    refused(sim.post(`/v1/jobs/${job.jobId}/offers`, RAVI, { price: 30, note: '' }), 409, 'JOB_NOT_OPEN');
    expect(sim.stored(job.jobId)).toMatchObject({ status: 'OPEN', version: 1 });
    expect(parsed(sim.get(`/v1/jobs/${job.jobId}`, RAVI), 200, JobDetailResponse).job.status).toBe('OPEN');
  });

  it('closes the offers of an expired job to a counter and an accept', () => {
    const job = sim.postJob(ASHA, { deadline: minutesAfter(sim.now, 30).toISOString() });
    const offer = sim.offer(job.jobId, RAVI, 30);
    sim.tick(31);
    refused(sim.counter(job.jobId, RAVI, ASHA, 25, offer.version), 409, 'OFFER_CLOSED');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: offer.version }), 409, 'JOB_NOT_OPEN');
  });
});

describe('what a viewer sees', () => {
  it('shows handoffCode to the poster only, and dropExact to the poster and the assigned runner', () => {
    const job = sim.postJob(ASHA);
    const see = (as: typeof ASHA) => parsed(sim.get(`/v1/jobs/${job.jobId}`, as), 200, JobDetailResponse).job;

    expect(see(ASHA)).toMatchObject({ dropExact: 'Room 214' });
    expect(see(ASHA)).not.toHaveProperty('handoffCode');
    expect(see(RAVI)).not.toHaveProperty('handoffCode');
    expect(see(RAVI)).not.toHaveProperty('dropExact');

    const claimed = parsed(sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI), 200, JobResponse).job;
    expect(claimed.dropExact).toBe('Room 214');
    expect(claimed).not.toHaveProperty('handoffCode');
    expect(see(ASHA)).toMatchObject({ handoffCode: expect.stringMatching(/^\d{4}$/), dropExact: 'Room 214' });
    expect(see(MEERA)).not.toHaveProperty('dropExact');
    expect(see(MEERA)).not.toHaveProperty('handoffCode');
  });

  it('hides both in the feed and in the lists of a runner', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    const feed = sim.get('/v1/jobs', RAVI).body as { jobs: object[] };
    const mine = sim.get('/v1/jobs/mine', RAVI).body as { offered: { job: object }[] };
    for (const seen of [feed.jobs[0], mine.offered[0]?.job]) {
      expect(seen).toBeDefined();
      expect(seen).not.toHaveProperty('handoffCode');
      expect(seen).not.toHaveProperty('dropExact');
    }
  });

  it('shows every offer to the poster, and to a runner only their own', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI, 30);
    sim.offer(job.jobId, MEERA, 25);
    const offers = (as: typeof ASHA) =>
      parsed(sim.get(`/v1/jobs/${job.jobId}`, as), 200, JobDetailResponse).offers.map((o) => o.runnerId);

    expect(offers(ASHA)).toEqual([RAVI.sub, MEERA.sub]);
    expect(offers(RAVI)).toEqual([RAVI.sub]);
    expect(offers(MEERA)).toEqual([MEERA.sub]);
    refused(sim.get(`/v1/jobs/${job.jobId}`, SAM), 404, 'NOT_FOUND');
  });
});

describe('a job that leaves OPEN', () => {
  it('closes the other pending offers without rewriting them', () => {
    const job = sim.postJob(ASHA);
    const kept = sim.offer(job.jobId, MEERA, 25);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);

    refused(sim.counter(job.jobId, MEERA, ASHA, 20, kept.version), 409, 'OFFER_CLOSED');
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${MEERA.sub}/withdraw`, MEERA), 409, 'OFFER_CLOSED');
    expect(sim.state.offers.get(offerKey(job.jobId, MEERA.sub))).toEqual(kept);
  });
});
