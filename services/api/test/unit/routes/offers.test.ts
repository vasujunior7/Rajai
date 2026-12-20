import { AcceptResponse, ErrorBody, OfferResponse, type Offer } from '@oddjobs/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { StoredJob } from '../../../src/store/store';
import { aJob, anOffer, JOB_ID, T0 } from '../../fixtures';
import { buildKit, codeAt } from '../kit';

const OFFERS = `/v1/jobs/${JOB_ID}/offers`;
const THREAD = `${OFFERS}/runner-a`;
const BASE = { requestId: 'req-123', stage: 'test' };
const AFTER_DEADLINE = new Date('2026-12-20T08:00:00.000Z');

/** The offer after the poster's counter of 28: the runner's turn, at version 2. */
const fromPoster = (over: Partial<Offer> = {}) =>
  anOffer({
    price: 28,
    lastProposedBy: 'POSTER',
    round: 2,
    version: 2,
    history: [...anOffer().history, { by: 'POSTER', price: 28, note: '', at: T0 }],
    ...over,
  });

/** A kit whose store holds the job and the offers. The store takes an offer only on an OPEN job, so the job gets its status last. */
async function kitWith(stored: StoredJob, ...offers: Offer[]) {
  const kit = buildKit();
  await kit.store.createJob({ ...stored, job: { ...stored.job, status: 'OPEN' } });
  for (const offer of offers) expect(await kit.store.createOffer(offer)).toBe('ok');
  expect(await kit.store.writeJob(stored, stored.job.version)).toBe('ok');
  return kit;
}

type Kit = Awaited<ReturnType<typeof kitWith>>;
const errorOf = (res: { body: unknown }) => ErrorBody.parse(res.body).error;
const linesOf = (kit: Kit, event: string) => kit.lines.filter((line) => line.event === event);
const taken = () => aJob({ status: 'ASSIGNED', runnerId: 'runner-b', runnerName: 'Chitra', agreedPrice: 30, handoffCode: '1111', version: 2 });

function holdsKey(value: unknown, key: string): boolean {
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(([name, inner]) => name === key || holdsKey(inner, key));
}

describe('POST /v1/jobs/{jobId}/offers', () => {
  it('makes the offer: 201, PENDING, round 1 from the runner, version 1, the proposal as the first entry of history', async () => {
    const kit = await kitWith(aJob({ listedPrice: 20 }));
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: '  I am at the canteen  ' } });
    expect(res.status).toBe(201);
    const { offer } = OfferResponse.parse(res.body);
    expect(res.body).toEqual({
      offer: {
        jobId: JOB_ID,
        runnerId: 'runner-a',
        runnerName: 'Bala',
        price: 30,
        lastProposedBy: 'RUNNER',
        round: 1,
        status: 'PENDING',
        history: [{ by: 'RUNNER', price: 30, note: 'I am at the canteen', at: T0 }],
        version: 1,
        createdAt: T0,
        updatedAt: T0,
      },
    });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(offer);
    expect(linesOf(kit, 'offer.move')).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'make', round: 1, ...BASE }]);
  });

  it('takes an offer with no note', async () => {
    const kit = await kitWith(aJob());
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 0 } });
    expect(OfferResponse.parse(res.body).offer.history).toEqual([{ by: 'RUNNER', price: 0, note: '', at: T0 }]);
  });

  it('answers the poster with 403 OWN_JOB, before it reads the body, and stores nothing', async () => {
    const kit = await kitWith(aJob());
    const res = await kit.send('poster', 'POST', OFFERS, { body: { price: 'much' } });
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('OWN_JOB');
    expect(await kit.store.getOffer(JOB_ID, 'poster-1')).toBeUndefined();
    expect(linesOf(kit, 'offer.move_refused')).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'poster-1', move: 'make', reason: 'OWN_JOB', ...BASE },
    ]);
  });

  it('answers 409 JOB_NOT_OPEN with the status and the version of the job when the job is not OPEN', async () => {
    const kit = await kitWith(taken());
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: '' } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'ASSIGNED', version: 2 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toBeUndefined();
    expect(linesOf(kit, 'offer.move_refused')).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'runner-a', move: 'make', reason: 'JOB_NOT_OPEN', ...BASE },
    ]);
  });

  it('answers 409 JOB_NOT_OPEN on an expired job, whose stored status is still OPEN', async () => {
    const kit = await kitWith(aJob());
    kit.clock.now = AFTER_DEADLINE;
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: '' } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'OPEN', version: 1 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toBeUndefined();
  });

  it.each(['PENDING', 'WITHDRAWN'] as const)('answers 409 OFFER_EXISTS to a second offer of the same runner while the first is %s', async (status) => {
    const first = anOffer({ status, version: 2 });
    const kit = await kitWith(aJob(), first);
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: '' } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'OFFER_EXISTS', current: { status, version: 2 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(first);
    expect(linesOf(kit, 'offer.move_refused')).toMatchObject([{ move: 'make', round: 1, reason: 'OFFER_EXISTS' }]);
  });

  it('lets a second runner offer on the same job', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const res = await kit.send('runnerB', 'POST', OFFERS, { body: { price: 28, note: '' } });
    expect(res.status).toBe(201);
    expect(OfferResponse.parse(res.body).offer).toMatchObject({ runnerId: 'runner-b', runnerName: 'Chitra', price: 28 });
  });

  it('stores one offer when the same runner sends two at the same moment, and answers the other with OFFER_EXISTS', async () => {
    const kit = await kitWith(aJob());
    const send = (price: number) => kit.send('runnerA', 'POST', OFFERS, { body: { price, note: '' } });
    const answers = await Promise.all([send(30), send(31)]);
    expect(answers.map((res) => res.status)).toEqual([201, 409]);
    expect(errorOf(answers[1]!)).toMatchObject({ code: 'OFFER_EXISTS', current: { status: 'PENDING', version: 1 } });
    expect((await kit.store.getOffer(JOB_ID, 'runner-a'))?.price).toBe(30);
  });

  it('answers 409 JOB_NOT_OPEN when the job leaves OPEN between the read and the write', async () => {
    const kit = await kitWith(aJob());
    const create = kit.store.createOffer.bind(kit.store);
    vi.spyOn(kit.store, 'createOffer').mockImplementationOnce(async (offer) => {
      await kit.store.writeJob(aJob({ status: 'CANCELLED', version: 2 }), 1);
      return create(offer);
    });
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: '' } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'CANCELLED', version: 2 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toBeUndefined();
  });

  it('answers 404 NOT_FOUND for a job of another board and for a job that is not there, with no offer line', async () => {
    const kit = await kitWith(aJob());
    const outsider = await kit.send('outsider', 'POST', OFFERS, { body: { price: 30, note: '' } });
    expect(outsider.status).toBe(404);
    expect(errorOf(outsider).code).toBe('NOT_FOUND');
    const missing = await kit.send('runnerA', 'POST', '/v1/jobs/01JFZZZZZZ0000000000000099/offers', { body: { price: 30, note: '' } });
    expect(missing.status).toBe(404);
    expect(await kit.store.getOffer(JOB_ID, 'outsider-1')).toBeUndefined();
    expect(linesOf(kit, 'offer.move_refused')).toEqual([]);
  });

  it('answers 404 NOT_FOUND on each of the five routes, with no read, when the path holds text that is no job id', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const reads = [vi.spyOn(kit.store, 'getJob'), vi.spyOn(kit.store, 'getOffer')];
    const noJob = '/v1/jobs/not-a-job/offers';
    const answers = await Promise.all([
      kit.send('runnerB', 'POST', noJob, { body: { price: 30, note: '' } }),
      kit.send('poster', 'POST', `${noJob}/runner-a/counter`, { body: { price: 27, note: '', version: 1 } }),
      kit.send('poster', 'POST', `${noJob}/runner-a/accept`, { body: { version: 1 } }),
      kit.send('poster', 'POST', `${noJob}/runner-a/decline`),
      kit.send('runnerA', 'POST', `${noJob}/runner-a/withdraw`),
    ]);
    expect(answers.map((res) => [res.status, errorOf(res).code])).toEqual(Array(5).fill([404, 'NOT_FOUND']));
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it('answers 400 VALIDATION_FAILED with the field, before any 409', async () => {
    const kit = await kitWith(taken());
    const res = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 501, note: '' } });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toMatchObject({ code: 'VALIDATION_FAILED', fields: { price: expect.any(String) } });
    expect(linesOf(kit, 'offer.move_refused')).toMatchObject([{ move: 'make', reason: 'VALIDATION_FAILED' }]);
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/counter', () => {
  it('lets the poster counter: the new price, round 2, the next version and the proposal at the end of history', async () => {
    const kit = await kitWith(aJob(), anOffer({ price: 30, history: [{ by: 'RUNNER', price: 30, note: '', at: T0 }] }));
    kit.clock.now = new Date('2026-12-20T06:05:00.000Z');
    const res = await kit.send('poster', 'POST', `${THREAD}/counter`, { body: { price: 25, note: ' Meet in the middle ', version: 1 } });
    expect(res.status).toBe(200);
    const { offer } = OfferResponse.parse(res.body);
    expect(offer).toMatchObject({ status: 'PENDING', price: 25, round: 2, lastProposedBy: 'POSTER', version: 2, createdAt: T0 });
    expect(offer.updatedAt).toBe('2026-12-20T06:05:00.000Z');
    expect(offer.history).toEqual([
      { by: 'RUNNER', price: 30, note: '', at: T0 },
      { by: 'POSTER', price: 25, note: 'Meet in the middle', at: '2026-12-20T06:05:00.000Z' },
    ]);
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(offer);
    expect(linesOf(kit, 'offer.move')).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'counter', round: 2, ...BASE }]);
  });

  it('lets the runner counter the poster', async () => {
    const kit = await kitWith(aJob(), fromPoster());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/counter`, { body: { price: 27, note: '', version: 2 } });
    expect(res.status).toBe(200);
    expect(OfferResponse.parse(res.body).offer).toMatchObject({ price: 27, round: 3, lastProposedBy: 'RUNNER', version: 3 });
  });

  it('answers 409 NOT_YOUR_TURN to the party who made the latest proposal and writes nothing', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/counter`, { body: { price: 27, note: '', version: 1 } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'NOT_YOUR_TURN', current: { status: 'PENDING', version: 1 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());
    expect(linesOf(kit, 'offer.move_refused')).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'runner-a', move: 'counter', round: 1, reason: 'NOT_YOUR_TURN', ...BASE },
    ]);
  });

  it('answers 409 OFFER_CHANGED to an old version, with the status and the version of the offer', async () => {
    const kit = await kitWith(aJob(), fromPoster());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/counter`, { body: { price: 27, note: '', version: 1 } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'OFFER_CHANGED', current: { status: 'PENDING', version: 2 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(fromPoster());
  });

  it('answers 409 OFFER_CLOSED when the offer is not PENDING, and when its job left OPEN or expired', async () => {
    const body = { price: 27, note: '', version: 1 };
    const declined = await kitWith(aJob(), anOffer({ status: 'DECLINED' }));
    const first = await declined.send('poster', 'POST', `${THREAD}/counter`, { body });
    expect(first.status).toBe(409);
    expect(errorOf(first)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'DECLINED', version: 1 } });

    const left = await kitWith(taken(), anOffer());
    const second = await left.send('poster', 'POST', `${THREAD}/counter`, { body });
    expect(errorOf(second)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'PENDING', version: 1 } });
    expect(await left.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());

    const expired = await kitWith(aJob(), anOffer());
    expired.clock.now = AFTER_DEADLINE;
    expect(errorOf(await expired.send('poster', 'POST', `${THREAD}/counter`, { body })).code).toBe('OFFER_CLOSED');
  });

  it('answers 409 ROUND_LIMIT to the counter that would make round 7', async () => {
    const sixth = fromPoster({ round: 6, version: 6 });
    const kit = await kitWith(aJob(), sixth);
    const res = await kit.send('runnerA', 'POST', `${THREAD}/counter`, { body: { price: 27, note: '', version: 6 } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'ROUND_LIMIT', current: { status: 'PENDING', version: 6 } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(sixth);
  });

  it('answers a third person with 403 FORBIDDEN, another board and a missing offer with 404, and a bad body with 400', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const body = { price: 27, note: '', version: 1 };
    const third = await kit.send('runnerB', 'POST', `${THREAD}/counter`, { body: { price: 'much' } });
    expect(third.status).toBe(403);
    expect(errorOf(third).code).toBe('FORBIDDEN');
    expect((await kit.send('outsider', 'POST', `${THREAD}/counter`, { body })).status).toBe(404);
    const noOffer = await kit.send('poster', 'POST', `${OFFERS}/runner-b/counter`, { body });
    expect(noOffer.status).toBe(404);
    expect(errorOf(noOffer).code).toBe('NOT_FOUND');
    const bad = await kit.send('poster', 'POST', `${THREAD}/counter`, { body: { price: 27, note: '' } });
    expect(bad.status).toBe(400);
    expect(errorOf(bad)).toMatchObject({ code: 'VALIDATION_FAILED', fields: { version: expect.any(String) } });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());
    expect(linesOf(kit, 'offer.move_refused').map((line) => line.reason)).toEqual(['FORBIDDEN', 'VALIDATION_FAILED']);
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/accept', () => {
  it('lets the poster accept the runner: the job ASSIGNED at the price of the offer with a new code, the offer ACCEPTED', async () => {
    const open = aJob({ listedPrice: 20, dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 2 });
    const kit = await kitWith(open, anOffer({ price: 30 }));
    const res = await kit.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    expect(res.status).toBe(200);
    const { job, offer } = AcceptResponse.parse(res.body);
    expect(job).toEqual({
      ...open.job,
      status: 'ASSIGNED',
      runnerId: 'runner-a',
      runnerName: 'Bala',
      agreedPrice: 30,
      handoffCode: codeAt(1),
      version: 2,
    });
    expect(offer).toEqual(anOffer({ price: 30, status: 'ACCEPTED', version: 2 }));
    for (const key of ['lat', 'lon', 'place', 'wrongTries', 'distanceKm']) expect(holdsKey(res.body, key)).toBe(false);
    expect(await kit.store.getJob(JOB_ID)).toEqual({
      assignmentVersion: 2,
      place: { lat: 28.61, lon: 77.21 },
      wrongTries: 0,
      job,
    });
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(offer);
    expect(linesOf(kit, 'offer.move')).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'accept', round: 1, ...BASE }]);
    expect(linesOf(kit, 'job.transition')).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'accept', from: 'OPEN', to: 'ASSIGNED', actorId: 'poster-1', ...BASE },
    ]);
  });

  it('shows the runner who accepts the exact drop-off place and not the code', async () => {
    const kit = await kitWith(aJob({ dropExact: 'Room 12' }), fromPoster());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: 2 } });
    expect(res.status).toBe(200);
    const { job } = AcceptResponse.parse(res.body);
    expect(job).toMatchObject({ status: 'ASSIGNED', runnerId: 'runner-a', agreedPrice: 28, dropExact: 'Room 12' });
    expect(holdsKey(res.body, 'handoffCode')).toBe(false);
    expect((await kit.store.getJob(JOB_ID))?.job.handoffCode).toBe(codeAt(1));
    expect(linesOf(kit, 'job.transition')).toMatchObject([{ action: 'accept', actorId: 'runner-a' }]);
  });

  it('answers 409 NOT_YOUR_TURN to the party who made the latest proposal and writes nothing', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'NOT_YOUR_TURN', current: { status: 'PENDING', version: 1 } });
    expect(await kit.store.getJob(JOB_ID)).toEqual(aJob());
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());
    expect(linesOf(kit, 'job.transition')).toEqual([]);
    expect(linesOf(kit, 'offer.move_refused')).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'runner-a', move: 'accept', round: 1, reason: 'NOT_YOUR_TURN', ...BASE },
    ]);
  });

  it('answers 409 JOB_NOT_OPEN with the status and the version of the job when the job left OPEN or expired', async () => {
    const left = await kitWith(taken(), anOffer());
    const res = await left.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'ASSIGNED', version: 2 } });
    expect(await left.store.getJob(JOB_ID)).toEqual(taken());
    expect(await left.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());

    const expired = await kitWith(aJob(), anOffer());
    expired.clock.now = AFTER_DEADLINE;
    const late = await expired.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    expect(errorOf(late)).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'OPEN', version: 1 } });
    expect(await expired.store.getJob(JOB_ID)).toEqual(aJob());
  });

  it('answers 409 OFFER_CLOSED when the offer is not PENDING and 409 OFFER_CHANGED to an old version', async () => {
    const closed = await kitWith(aJob(), anOffer({ status: 'WITHDRAWN', version: 2 }));
    const first = await closed.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 2 } });
    expect(first.status).toBe(409);
    expect(errorOf(first)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'WITHDRAWN', version: 2 } });

    const changed = await kitWith(aJob(), fromPoster());
    const second = await changed.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    expect(second.status).toBe(409);
    expect(errorOf(second)).toMatchObject({ code: 'OFFER_CHANGED', current: { status: 'PENDING', version: 2 } });
    expect(await changed.store.getJob(JOB_ID)).toEqual(aJob());
  });

  it("does not rewrite the other runner's pending offer when the job leaves OPEN", async () => {
    const other = anOffer({ runnerId: 'runner-b', runnerName: 'Chitra', price: 22 });
    const kit = await kitWith(aJob(), anOffer(), other);
    expect((await kit.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 1 } })).status).toBe(200);
    expect(await kit.store.getOffer(JOB_ID, 'runner-b')).toEqual(other);
  });

  it('answers a third person with 403 FORBIDDEN, another board with 404 and a bad body with 400', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const third = await kit.send('runnerB', 'POST', `${THREAD}/accept`, { body: {} });
    expect(third.status).toBe(403);
    expect(errorOf(third).code).toBe('FORBIDDEN');
    expect((await kit.send('outsider', 'POST', `${THREAD}/accept`, { body: { version: 1 } })).status).toBe(404);
    const bad = await kit.send('poster', 'POST', `${THREAD}/accept`, { body: { version: 0 } });
    expect(bad.status).toBe(400);
    expect(errorOf(bad)).toMatchObject({ code: 'VALIDATION_FAILED', fields: { version: expect.any(String) } });
    expect(await kit.store.getJob(JOB_ID)).toEqual(aJob());
  });
});

describe('POST /v1/jobs/{jobId}/offers/{runnerId}/decline and /withdraw', () => {
  it('lets the poster decline: 200 with the offer DECLINED at the next version', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const res = await kit.send('poster', 'POST', `${THREAD}/decline`);
    expect(res.status).toBe(200);
    const { offer } = OfferResponse.parse(res.body);
    expect(offer).toEqual(anOffer({ status: 'DECLINED', version: 2 }));
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(offer);
    expect(await kit.store.getJob(JOB_ID)).toEqual(aJob());
    expect(linesOf(kit, 'offer.move')).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'decline', round: 1, ...BASE }]);
  });

  it('lets the runner withdraw: 200 with the offer WITHDRAWN at the next version', async () => {
    const kit = await kitWith(aJob(), fromPoster());
    const res = await kit.send('runnerA', 'POST', `${THREAD}/withdraw`);
    expect(res.status).toBe(200);
    const { offer } = OfferResponse.parse(res.body);
    expect(offer).toEqual(fromPoster({ status: 'WITHDRAWN', version: 3 }));
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(offer);
    expect(linesOf(kit, 'offer.move')).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'withdraw', round: 2, ...BASE }]);
  });

  it('answers 409 OFFER_CLOSED when the offer is not PENDING, and when its job left OPEN', async () => {
    const closed = await kitWith(aJob(), anOffer({ status: 'DECLINED', version: 2 }));
    for (const [who, move] of [['poster', 'decline'], ['runnerA', 'withdraw']] as const) {
      const res = await closed.send(who, 'POST', `${THREAD}/${move}`);
      expect(res.status).toBe(409);
      expect(errorOf(res)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'DECLINED', version: 2 } });
    }
    expect(linesOf(closed, 'offer.move_refused').map((line) => [line.move, line.reason])).toEqual([
      ['decline', 'OFFER_CLOSED'],
      ['withdraw', 'OFFER_CLOSED'],
    ]);

    const left = await kitWith(taken(), anOffer());
    const res = await left.send('runnerA', 'POST', `${THREAD}/withdraw`);
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'PENDING', version: 1 } });
    expect(await left.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());
  });

  it('answers 403 FORBIDDEN to a decline by the runner, a withdraw by the poster and either by a third person', async () => {
    const kit = await kitWith(aJob(), anOffer());
    for (const [who, move] of [['runnerA', 'decline'], ['poster', 'withdraw'], ['runnerB', 'decline'], ['runnerB', 'withdraw']] as const) {
      const res = await kit.send(who, 'POST', `${THREAD}/${move}`);
      expect(res.status).toBe(403);
      expect(errorOf(res).code).toBe('FORBIDDEN');
    }
    expect((await kit.send('outsider', 'POST', `${THREAD}/decline`)).status).toBe(404);
    expect(await kit.store.getOffer(JOB_ID, 'runner-a')).toEqual(anOffer());
  });

  it("declines the offer as it is now when the runner's counter lands between the read and the write", async () => {
    const kit = await kitWith(aJob(), fromPoster());
    const countered = fromPoster({ price: 27, lastProposedBy: 'RUNNER', round: 3, version: 3 });
    const write = kit.store.writeOffer.bind(kit.store);
    vi.spyOn(kit.store, 'writeOffer').mockImplementationOnce(async (next, expectVersion) => {
      await write(countered, 2);
      return write(next, expectVersion);
    });
    const res = await kit.send('poster', 'POST', `${THREAD}/decline`);
    expect(res.status).toBe(200);
    expect(OfferResponse.parse(res.body).offer).toEqual({ ...countered, status: 'DECLINED', version: 4 });
    expect(linesOf(kit, 'offer.move')).toMatchObject([{ move: 'decline', round: 3 }]);
  });

  it('answers 409 OFFER_CLOSED when the runner withdraws between the read and the write of a decline', async () => {
    const kit = await kitWith(aJob(), anOffer());
    const write = kit.store.writeOffer.bind(kit.store);
    vi.spyOn(kit.store, 'writeOffer').mockImplementationOnce(async (next, expectVersion) => {
      await write(anOffer({ status: 'WITHDRAWN', version: 2 }), 1);
      return write(next, expectVersion);
    });
    const res = await kit.send('poster', 'POST', `${THREAD}/decline`);
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'OFFER_CLOSED', current: { status: 'WITHDRAWN', version: 2 } });
  });
});

describe('the haggle of smoke steps 6 and 7', () => {
  it('runner 1 offers 30 on the job of 20 and cannot accept the own offer; the poster counters 25; runner 1 accepts', async () => {
    const open = aJob({ listedPrice: 20, dropExact: 'Room 12' });
    const kit = await kitWith(open);

    const made = await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: 'Smoke offer' } });
    expect(made.status).toBe(201);
    const first = OfferResponse.parse(made.body).offer;
    expect(first).toMatchObject({ jobId: JOB_ID, runnerId: 'runner-a', price: 30, round: 1, lastProposedBy: 'RUNNER', status: 'PENDING' });
    expect(Number.isInteger(first.version)).toBe(true);
    for (const key of ['dropExact', 'handoffCode']) expect(holdsKey(made.body, key)).toBe(false);

    const ownAccept = await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: first.version } });
    expect(ownAccept.status).toBe(409);
    const refused = errorOf(ownAccept);
    expect(refused.code).toBe('NOT_YOUR_TURN');
    expect(refused.message).not.toBe('');
    expect(refused.requestId).toBe('req-123');
    expect(refused.current).toEqual({ status: 'PENDING', version: first.version });
    for (const key of ['dropExact', 'handoffCode']) expect(holdsKey(ownAccept.body, key)).toBe(false);
    expect(await kit.store.getJob(JOB_ID)).toEqual(open);
    expect(await kit.store.getJobWithOffers(JOB_ID)).toEqual({ stored: open, offers: [first] });

    const counter = await kit.send('poster', 'POST', `${THREAD}/counter`, { body: { price: 25, note: 'Smoke counter', version: first.version } });
    expect(counter.status).toBe(200);
    const second = OfferResponse.parse(counter.body).offer;
    expect(second).toMatchObject({ jobId: JOB_ID, runnerId: 'runner-a', price: 25, round: 2, lastProposedBy: 'POSTER', status: 'PENDING' });
    expect(second.version).toBeGreaterThan(first.version);
    expect(second.history.at(-1)).toMatchObject({ by: 'POSTER', price: 25 });

    const accept = await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: second.version } });
    expect(accept.status).toBe(200);
    const done = AcceptResponse.parse(accept.body);
    expect(done.job).toMatchObject({ jobId: JOB_ID, status: 'ASSIGNED', agreedPrice: 25, runnerId: 'runner-a' });
    expect(done.offer).toMatchObject({ jobId: JOB_ID, runnerId: 'runner-a', status: 'ACCEPTED', price: 25 });
    for (const key of ['handoffCode', 'lat', 'lon', 'distanceKm']) expect(holdsKey(accept.body, key)).toBe(false);
  });

  it('writes no name, email address, note or code into a log line', async () => {
    const kit = await kitWith(aJob({ dropExact: 'Room 12' }));
    await kit.send('runnerA', 'POST', OFFERS, { body: { price: 30, note: 'Knock twice' } });
    await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: 1 } });
    await kit.send('poster', 'POST', `${THREAD}/counter`, { body: { price: 25, note: 'Leave it at the gate', version: 1 } });
    await kit.send('runnerA', 'POST', `${THREAD}/accept`, { body: { version: 2 } });
    const text = JSON.stringify(kit.lines);
    expect(linesOf(kit, 'offer.move')).toHaveLength(3);
    const code = (await kit.store.getJob(JOB_ID))?.job.handoffCode;
    expect(code).toMatch(/^\d{4}$/);
    for (const hidden of ['Bala', 'Asha', 'college.ac.in', 'Knock twice', 'Leave it at the gate', 'Room 12', String(code), 'Maggi']) {
      expect(text).not.toContain(hidden);
    }
  });
});
