// One block for each row of the table in docs/PLAN.md section 5.4: its success, and each code of its Errors column.
import {
  AcceptResponse,
  FeedResponse,
  HealthResponse,
  JobDetailResponse,
  JobResponse,
  MineResponse,
  OfferResponse,
  ParseResponse,
  TodayResponse,
  WeatherResponse,
} from '@oddjobs/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { encodeToken } from '../src/auth';
import { ASHA, MEERA, RAVI, SAM } from '../src/personas';
import { minutesAfter, parsed, refused, Sim, wrongCode } from './helpers';

let sim: Sim;
beforeEach(() => {
  sim = new Sim();
});

describe('GET /health', () => {
  it('answers 200 with no token', () => {
    expect(parsed(sim.get('/health', undefined), 200, HealthResponse)).toEqual({ ok: true, stage: 'mock' });
  });
});

describe('the token', () => {
  it('answers a call with no token as API Gateway does', () => {
    const answer = sim.get('/v1/jobs', undefined);
    expect(answer.status).toBe(401);
    expect(answer.body).toEqual({ message: 'Unauthorized' });
  });

  it('answers a token that is not three parts as API Gateway does', () => {
    const answer = sim.call('GET', '/v1/jobs', undefined, { authorization: 'Bearer not-a-token' });
    expect(answer.status).toBe(401);
    expect(answer.body).toEqual({ message: 'Unauthorized' });
  });

  it('refuses an access token with 401 UNAUTHENTICATED', () => {
    const access = encodeToken({ sub: ASHA.sub, email: ASHA.email, email_verified: true, name: 'Asha', token_use: 'access' });
    refused(sim.call('GET', '/v1/jobs', undefined, { authorization: `Bearer ${access}` }), 401, 'UNAUTHENTICATED');
  });

  it('answers an unknown path with the 404 of API Gateway', () => {
    const answer = sim.get('/v1/nothing', ASHA);
    expect(answer.status).toBe(404);
    expect(answer.body).toEqual({ message: 'Not Found' });
  });
});

describe('POST /v1/jobs', () => {
  it('answers 201 with the job on the board of the caller', () => {
    const { job } = parsed(sim.post('/v1/jobs', ASHA, sim.draft()), 201, JobResponse);
    expect(job).toMatchObject({
      campus: 'campus.example',
      status: 'OPEN',
      posterId: ASHA.sub,
      posterName: 'Asha',
      version: 1,
      listedPrice: 20,
      dropExact: 'Room 214',
      createdAt: sim.now.toISOString(),
    });
    expect(job).not.toHaveProperty('handoffCode');
    expect(job.jobId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('takes a place and puts no lat and no lon in the answer', () => {
    const answer = sim.post('/v1/jobs', ASHA, sim.draft({ lat: 28.6139, lon: 77.209 }));
    parsed(answer, 201, JobResponse);
    const job = (answer.body as { job: Record<string, unknown> }).job;
    expect(job).not.toHaveProperty('lat');
    expect(job).not.toHaveProperty('lon');
  });

  it('refuses a short title with 400 VALIDATION_FAILED and names the field', () => {
    const error = refused(sim.post('/v1/jobs', ASHA, sim.draft({ title: 'Hi' })), 400, 'VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {})).toEqual(['title']);
  });

  it('refuses a deadline less than 10 minutes ahead', () => {
    const deadline = minutesAfter(sim.now, 5).toISOString();
    const error = refused(sim.post('/v1/jobs', ASHA, sim.draft({ deadline })), 400, 'VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {})).toEqual(['deadline']);
  });

  it('refuses one value of a place without the other', () => {
    const error = refused(sim.post('/v1/jobs', ASHA, sim.draft({ lat: 28.61 })), 400, 'VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {})).toEqual(['lon']);
  });

  it('refuses a place outside its limits and a place that is not a number', () => {
    const outside = refused(sim.post('/v1/jobs', ASHA, sim.draft({ lat: 91, lon: 77.21 })), 400, 'VALIDATION_FAILED');
    expect(Object.keys(outside.fields ?? {})).toEqual(['lat']);
    const text = refused(sim.post('/v1/jobs', ASHA, sim.draft({ lat: 28.61, lon: '77.21' })), 400, 'VALIDATION_FAILED');
    expect(Object.keys(text.fields ?? {})).toEqual(['lon']);
  });

  it('refuses a body that is not JSON', () => {
    refused(sim.call('POST', '/v1/jobs', ASHA, { rawBody: '{"title":' }), 400, 'VALIDATION_FAILED');
  });

  it('refuses a refused item with 422 ITEM_BLOCKED and stores nothing', () => {
    refused(sim.post('/v1/jobs', ASHA, sim.draft({ title: 'Bring ganja from the gate' })), 422, 'ITEM_BLOCKED');
    refused(sim.post('/v1/jobs', ASHA, sim.draft({ details: 'and some cocaine' })), 422, 'ITEM_BLOCKED');
    expect(sim.state.jobs.size).toBe(0);
  });
});

describe('GET /v1/jobs', () => {
  it('answers 200 with the open jobs of the board', () => {
    const job = sim.postJob(ASHA);
    const feed = parsed(sim.get('/v1/jobs', RAVI), 200, FeedResponse);
    expect(feed.jobs.map((j) => j.jobId)).toEqual([job.jobId]);
    expect(feed.nextCursor).toBeNull();
  });

  it('refuses one value of a place without the other with 400 VALIDATION_FAILED', () => {
    const error = refused(sim.get('/v1/jobs', RAVI, { lat: '28.61' }), 400, 'VALIDATION_FAILED');
    expect(error.fields).toEqual({ lon: 'Required' });
  });

  it('refuses a value that is not a plain decimal, and a cursor it did not give', () => {
    const place = refused(sim.get('/v1/jobs', RAVI, { lat: '1e1', lon: '77.21' }), 400, 'VALIDATION_FAILED');
    expect(Object.keys(place.fields ?? {})).toEqual(['lat']);
    const cursor = refused(sim.get('/v1/jobs', RAVI, { cursor: 'nonsense' }), 400, 'VALIDATION_FAILED');
    expect(Object.keys(cursor.fields ?? {})).toEqual(['cursor']);
  });
});

describe('GET /v1/jobs/mine', () => {
  it('answers 200 with the jobs posted, the jobs being run and the offers made', () => {
    const posted = sim.postJob(RAVI);
    const running = sim.postJob(ASHA);
    const offered = sim.postJob(MEERA);
    parsed(sim.post(`/v1/jobs/${running.jobId}/claim`, RAVI), 200, JobResponse);
    sim.offer(offered.jobId, RAVI, 35);

    const mine = parsed(sim.get('/v1/jobs/mine', RAVI), 200, MineResponse);
    expect(mine.posted.map((j) => j.jobId)).toEqual([posted.jobId]);
    expect(mine.running.map((j) => j.jobId)).toEqual([running.jobId]);
    expect(mine.offered.map((o) => [o.job.jobId, o.offer.price])).toEqual([[offered.jobId, 35]]);
  });
});

describe('GET /v1/jobs/{jobId}', () => {
  it('answers 200 with the job and its offers', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    const detail = parsed(sim.get(`/v1/jobs/${job.jobId}`, ASHA), 200, JobDetailResponse);
    expect(detail.job.jobId).toBe(job.jobId);
    expect(detail.offers).toHaveLength(1);
  });

  it('answers 404 NOT_FOUND for a job that does not exist', () => {
    refused(sim.get('/v1/jobs/01JFNOSUCHJOB0000000000000', ASHA), 404, 'NOT_FOUND');
  });
});

describe('jobs on another board', () => {
  it('returns NOT_FOUND for the job detail', () => {
    const job = sim.postJob(ASHA);
    refused(sim.get(`/v1/jobs/${job.jobId}`, SAM), 404, 'NOT_FOUND');
  });

  it.each(['claim', 'offers', 'pickup', 'handoff', 'release', 'cancel'])(
    'returns NOT_FOUND for %s and leaves the job alone',
    (move) => {
      const job = sim.postJob(ASHA);
      refused(sim.post(`/v1/jobs/${job.jobId}/${move}`, SAM, { price: 25, note: '', code: '1234' }), 404, 'NOT_FOUND');
      expect(sim.stored(job.jobId)).toEqual(job);
      expect(sim.state.offers.size).toBe(0);
    },
  );

  it('returns NOT_FOUND for an offer thread on the other board', () => {
    const job = sim.postJob(ASHA);
    const offer = sim.offer(job.jobId, RAVI);
    refused(sim.counter(job.jobId, RAVI, SAM, 25, offer.version), 404, 'NOT_FOUND');
  });
});

describe('POST /v1/jobs/{jobId}/claim', () => {
  it('answers 200 and assigns the job at its listed price', () => {
    const job = sim.postJob(ASHA);
    const claimed = parsed(sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI), 200, JobResponse).job;
    expect(claimed).toMatchObject({ status: 'ASSIGNED', runnerId: RAVI.sub, runnerName: 'Ravi', agreedPrice: 20, version: 2 });
  });

  it('refuses the poster with 403 OWN_JOB', () => {
    const job = sim.postJob(ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/claim`, ASHA), 403, 'OWN_JOB');
  });

  it('refuses a second person with 409 JOB_NOT_OPEN and the current state', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/claim`, MEERA), 409, 'JOB_NOT_OPEN');
    expect(error.current).toEqual({ status: 'ASSIGNED', version: 2 });
  });
});

describe('POST /v1/jobs/{jobId}/offers', () => {
  it('answers 201 with a pending offer in round 1', () => {
    const job = sim.postJob(ASHA);
    const { offer } = parsed(sim.post(`/v1/jobs/${job.jobId}/offers`, RAVI, { price: 30, note: 'It is 6 degrees out' }), 201, OfferResponse);
    expect(offer).toMatchObject({
      jobId: job.jobId,
      runnerId: RAVI.sub,
      runnerName: 'Ravi',
      price: 30,
      lastProposedBy: 'RUNNER',
      round: 1,
      status: 'PENDING',
      version: 1,
    });
    expect(offer.history).toEqual([{ by: 'RUNNER', price: 30, note: 'It is 6 degrees out', at: sim.now.toISOString() }]);
  });

  it('refuses the poster with 403 OWN_JOB', () => {
    const job = sim.postJob(ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers`, ASHA, { price: 30, note: '' }), 403, 'OWN_JOB');
  });

  it('refuses an offer on a job that is taken with 409 JOB_NOT_OPEN', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/offers`, MEERA, { price: 30, note: '' }), 409, 'JOB_NOT_OPEN');
    expect(error.current).toEqual({ status: 'ASSIGNED', version: 2 });
  });

  it('refuses a second offer from one runner with 409 OFFER_EXISTS, even after the first one closed', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers`, RAVI, { price: 25, note: '' }), 409, 'OFFER_EXISTS');
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/withdraw`, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers`, RAVI, { price: 25, note: '' }), 409, 'OFFER_EXISTS');
  });

  it('refuses a price over 500 with 400 VALIDATION_FAILED', () => {
    const job = sim.postJob(ASHA);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/offers`, RAVI, { price: 501, note: '' }), 400, 'VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {})).toEqual(['price']);
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/counter', () => {
  it('answers 200 with the new price in the next round', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 40);
    sim.tick(1);
    const { offer } = parsed(sim.counter(job.jobId, RAVI, ASHA, 30, first.version), 200, OfferResponse);
    expect(offer).toMatchObject({ price: 30, lastProposedBy: 'POSTER', round: 2, status: 'PENDING', version: 2 });
    expect(offer.history.map((p) => [p.by, p.price])).toEqual([
      ['RUNNER', 40],
      ['POSTER', 30],
    ]);
    expect(offer.updatedAt).toBe(sim.now.toISOString());
  });

  it('refuses the party who made the latest proposal with 409 NOT_YOUR_TURN', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 40);
    refused(sim.counter(job.jobId, RAVI, RAVI, 35, first.version), 409, 'NOT_YOUR_TURN');
  });

  it('refuses a stale version with 409 OFFER_CHANGED and the current state', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 40);
    sim.counter(job.jobId, RAVI, ASHA, 30, first.version);
    const error = refused(sim.counter(job.jobId, RAVI, RAVI, 35, first.version), 409, 'OFFER_CHANGED');
    expect(error.current).toEqual({ status: 'PENDING', version: 2 });
  });

  it('refuses a counter on a declined offer with 409 OFFER_CLOSED', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI, 40);
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA);
    const error = refused(sim.counter(job.jobId, RAVI, ASHA, 30, 2), 409, 'OFFER_CLOSED');
    expect(error.current).toEqual({ status: 'DECLINED', version: 2 });
  });

  it('refuses a seventh round with 409 ROUND_LIMIT', () => {
    const job = sim.postJob(ASHA);
    let version = sim.offer(job.jobId, RAVI, 40).version;
    for (const by of [ASHA, RAVI, ASHA, RAVI, ASHA]) {
      version = parsed(sim.counter(job.jobId, RAVI, by, 30, version), 200, OfferResponse).offer.version;
    }
    expect(sim.state.offers.values().next().value?.round).toBe(6);
    refused(sim.counter(job.jobId, RAVI, RAVI, 35, version), 409, 'ROUND_LIMIT');
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/accept', () => {
  it('answers 200, assigns the job at the offered price and accepts the offer', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 35);
    const answer = parsed(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: first.version }), 200, AcceptResponse);
    expect(answer.job).toMatchObject({ status: 'ASSIGNED', runnerId: RAVI.sub, runnerName: 'Ravi', agreedPrice: 35, version: 2 });
    expect(answer.offer).toMatchObject({ status: 'ACCEPTED', version: 2 });
  });

  it('refuses the party who made the latest proposal with 409 NOT_YOUR_TURN', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 35);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, RAVI, { version: first.version }), 409, 'NOT_YOUR_TURN');
  });

  it('refuses a stale version with 409 OFFER_CHANGED', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 35);
    sim.counter(job.jobId, RAVI, ASHA, 25, first.version);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, RAVI, { version: first.version }), 409, 'OFFER_CHANGED');
    expect(error.current).toEqual({ status: 'PENDING', version: 2 });
  });

  it('refuses an offer on a job that someone else took with 409 JOB_NOT_OPEN', () => {
    const job = sim.postJob(ASHA);
    const first = sim.offer(job.jobId, RAVI, 35);
    sim.post(`/v1/jobs/${job.jobId}/claim`, MEERA);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/accept`, ASHA, { version: first.version }), 409, 'JOB_NOT_OPEN');
    expect(error.current).toEqual({ status: 'ASSIGNED', version: 2 });
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/decline and /withdraw', () => {
  it('lets the poster decline: 200 and DECLINED', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    const { offer } = parsed(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA), 200, OfferResponse);
    expect(offer).toMatchObject({ status: 'DECLINED', version: 2 });
  });

  it('lets the runner withdraw: 200 and WITHDRAWN', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    const { offer } = parsed(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/withdraw`, RAVI), 200, OfferResponse);
    expect(offer).toMatchObject({ status: 'WITHDRAWN', version: 2 });
  });

  it('refuses a second decline with 409 OFFER_CLOSED', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA), 409, 'OFFER_CLOSED');
  });

  it('refuses a withdraw of a declined offer with 409 OFFER_CLOSED', () => {
    const job = sim.postJob(ASHA);
    sim.offer(job.jobId, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/decline`, ASHA);
    refused(sim.post(`/v1/jobs/${job.jobId}/offers/${RAVI.sub}/withdraw`, RAVI), 409, 'OFFER_CLOSED');
  });
});

describe('POST /v1/jobs/{jobId}/pickup', () => {
  it('answers 200 and PICKED_UP for the runner', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const picked = parsed(sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI), 200, JobResponse).job;
    expect(picked).toMatchObject({ status: 'PICKED_UP', version: 3 });
  });

  it('refuses a second pickup with 409 BAD_STATE and the current state', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI), 409, 'BAD_STATE');
    expect(error.current).toEqual({ status: 'PICKED_UP', version: 3 });
  });
});

describe('POST /v1/jobs/{jobId}/handoff', () => {
  it('answers 200 and DONE with the code of the poster', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const code = sim.stored(job.jobId).handoffCode;
    const done = parsed(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code }), 200, JobResponse).job;
    expect(done).toMatchObject({ status: 'DONE', version: 3 });
  });

  it('refuses a wrong code with 422 BAD_CODE', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) }), 422, 'BAD_CODE');
  });

  it('refuses a sixth try with 423 CODE_LOCKED', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    for (let i = 0; i < 5; i++) sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) });
    refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: wrongCode(sim.stored(job.jobId).handoffCode) }), 423, 'CODE_LOCKED');
  });

  it('refuses a handoff of a cancelled job with 409 BAD_STATE', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/cancel`, ASHA);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode }), 409, 'BAD_STATE');
    expect(error.current).toEqual({ status: 'CANCELLED', version: 3 });
  });

  it('refuses a code that is not four digits with 400 VALIDATION_FAILED and counts no try', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: '12' }), 400, 'VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {})).toEqual(['code']);
    expect(sim.state.wrongCodes.size).toBe(0);
  });
});

describe('POST /v1/jobs/{jobId}/release and /cancel', () => {
  it('lets the runner release: 200 and OPEN', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    const released = parsed(sim.post(`/v1/jobs/${job.jobId}/release`, RAVI), 200, JobResponse).job;
    expect(released).toMatchObject({ status: 'OPEN', version: 3 });
  });

  it('refuses a release after pickup with 409 BAD_STATE', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI);
    const error = refused(sim.post(`/v1/jobs/${job.jobId}/release`, RAVI), 409, 'BAD_STATE');
    expect(error.current).toEqual({ status: 'PICKED_UP', version: 3 });
  });

  it('lets the poster cancel an open job and an assigned job: 200 and CANCELLED', () => {
    const open = sim.postJob(ASHA);
    expect(parsed(sim.post(`/v1/jobs/${open.jobId}/cancel`, ASHA), 200, JobResponse).job.status).toBe('CANCELLED');
    const assigned = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${assigned.jobId}/claim`, RAVI);
    expect(parsed(sim.post(`/v1/jobs/${assigned.jobId}/cancel`, ASHA), 200, JobResponse).job.status).toBe('CANCELLED');
  });

  it('refuses a cancel after pickup with 409 BAD_STATE', () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/pickup`, RAVI);
    refused(sim.post(`/v1/jobs/${job.jobId}/cancel`, ASHA), 409, 'BAD_STATE');
  });
});

describe('POST /v1/assist/parse', () => {
  it('answers 200 with a draft of the sentence', () => {
    const { draft, blocked } = parsed(
      sim.post('/v1/assist/parse', ASHA, { text: 'bring milk from the parlour to BH-3 for 20' }),
      200,
      ParseResponse,
    );
    expect(draft).toMatchObject({ kind: 'FETCH', pickup: 'the parlour', dropArea: 'BH-3', listedPrice: 20 });
    expect(draft.title).toMatch(/milk/i);
    expect(blocked).toBeUndefined();
  });

  it('answers 200 with the draft and the category for a refused item', () => {
    const answer = sim.post('/v1/assist/parse', ASHA, { text: 'get ganja for 50' });
    parsed(answer, 200, ParseResponse);
    expect((answer.body as { blocked: unknown }).blocked).toEqual({ category: 'DRUGS', matched: 'ganja' });
  });

  it('refuses a body with no text with 400 VALIDATION_FAILED', () => {
    const error = refused(sim.post('/v1/assist/parse', ASHA, { text: '   ' }), 400, 'VALIDATION_FAILED');
    expect(error.fields).toEqual({ text: 'Required' });
  });
});

describe('GET /v1/assist/weather', () => {
  it('answers 200 with a reading, with a place and with none', () => {
    const here = parsed(sim.get('/v1/assist/weather', ASHA, { lat: '28.61', lon: '77.21' }), 200, WeatherResponse);
    expect(here).toEqual({ tempC: 6, condition: 'Fog', coldTip: 10, at: sim.now.toISOString() });
    parsed(sim.get('/v1/assist/weather', ASHA), 200, WeatherResponse);
  });

  it('refuses one value without the other with 400 VALIDATION_FAILED', () => {
    const error = refused(sim.get('/v1/assist/weather', ASHA, { lon: '77.21' }), 400, 'VALIDATION_FAILED');
    expect(error.fields).toEqual({ lat: 'Required' });
  });

  it('answers 503 UPSTREAM_DOWN for the place 0, 0, which stands for a weather service that is down', () => {
    refused(sim.get('/v1/assist/weather', ASHA, { lat: '0', lon: '0' }), 503, 'UPSTREAM_DOWN');
  });
});

describe('POST /v1/jobs/{jobId}/rate', () => {
  /** A job of Asha's that Ravi ran and handed over. */
  const doneJob = () => {
    const job = sim.postJob(ASHA);
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode });
    return job;
  };

  it("records each side's thumb once, and shows the records on the job", () => {
    const job = doneJob();
    expect(parsed(sim.post(`/v1/jobs/${job.jobId}/rate`, ASHA, { thumb: 'UP' }), 200, JobResponse).job.posterThumb).toBe('UP');
    expect(parsed(sim.post(`/v1/jobs/${job.jobId}/rate`, RAVI, { thumb: 'DOWN' }), 200, JobResponse).job.runnerThumb).toBe('DOWN');
    const read = parsed(sim.get(`/v1/jobs/${job.jobId}`, ASHA), 200, JobDetailResponse);
    expect(read.records).toEqual({ [ASHA.sub]: { up: 0, down: 1 }, [RAVI.sub]: { up: 1, down: 0 } });
  });

  it('answers a double tap with 200 and refuses a change of mind with 409 BAD_STATE', () => {
    const job = doneJob();
    sim.post(`/v1/jobs/${job.jobId}/rate`, ASHA, { thumb: 'UP' });
    expect(sim.post(`/v1/jobs/${job.jobId}/rate`, ASHA, { thumb: 'UP' }).status).toBe(200);
    refused(sim.post(`/v1/jobs/${job.jobId}/rate`, ASHA, { thumb: 'DOWN' }), 409, 'BAD_STATE');
    expect(sim.state.records.get(RAVI.sub)).toEqual({ up: 1, down: 0 });
  });

  it('refuses a job that is not done, and anyone but its two people', () => {
    const open = sim.postJob(ASHA);
    refused(sim.post(`/v1/jobs/${open.jobId}/rate`, ASHA, { thumb: 'UP' }), 409, 'BAD_STATE');
    const job = doneJob();
    refused(sim.post(`/v1/jobs/${job.jobId}/rate`, MEERA, { thumb: 'UP' }), 403, 'FORBIDDEN');
    refused(sim.post(`/v1/jobs/${job.jobId}/rate`, ASHA, { thumb: 'MEH' }), 400, 'VALIDATION_FAILED');
  });
});

describe('GET /v1/board/today', () => {
  it("counts the caller's board's jobs that closed today in India, with what their runners were paid", () => {
    expect(parsed(sim.get('/v1/board/today', ASHA), 200, TodayResponse)).toMatchObject({ done: 0, paid: 0 });
    const job = sim.postJob(ASHA, { listedPrice: 25 });
    sim.post(`/v1/jobs/${job.jobId}/claim`, RAVI);
    sim.post(`/v1/jobs/${job.jobId}/handoff`, RAVI, { code: sim.stored(job.jobId).handoffCode });
    expect(parsed(sim.get('/v1/board/today', MEERA), 200, TodayResponse)).toMatchObject({ done: 1, paid: 25 });
    // The day turns at midnight in India.
    sim.tick(24 * 60);
    expect(parsed(sim.get('/v1/board/today', MEERA), 200, TodayResponse)).toMatchObject({ done: 0, paid: 0 });
  });
});
