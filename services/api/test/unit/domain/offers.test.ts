import type { Offer } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { acceptOffer, closeOffer, counterOffer, makeOffer, partyOf } from '../../../src/domain/offers';
import { ApiError } from '../../../src/http';
import { aJob, anOffer, JOB_ID, T0 } from '../../fixtures';

const NOW = new Date('2026-12-20T06:30:00.000Z');
const AT = NOW.toISOString();
/** The deadline of `aJob()`. A job is expired from this moment on. */
const DEADLINE = new Date('2026-12-20T08:00:00.000Z');
const BALA = { id: 'runner-a', name: 'Bala' };

/** The offer after the poster's counter of 28: the runner's turn. */
const fromPoster = (over: Partial<Offer> = {}) =>
  anOffer({
    price: 28,
    lastProposedBy: 'POSTER',
    round: 2,
    version: 2,
    history: [...anOffer().history, { by: 'POSTER', price: 28, note: '', at: T0 }],
    ...over,
  });

function refusalOf(move: () => unknown) {
  try {
    move();
  } catch (err) {
    if (err instanceof ApiError) return { code: err.code, current: err.detail.current };
    throw err;
  }
  throw new Error('the move was not refused');
}

describe('partyOf', () => {
  it('names the poster and the runner of the offer, and nobody else', () => {
    const { job } = aJob();
    expect(partyOf(job, anOffer(), 'poster-1')).toBe('POSTER');
    expect(partyOf(job, anOffer(), 'runner-a')).toBe('RUNNER');
    expect(partyOf(job, anOffer(), 'runner-b')).toBeUndefined();
  });
});

describe('makeOffer', () => {
  it('makes a PENDING offer at round 1 from the runner, with the proposal as the first entry of history', () => {
    const offer = makeOffer(aJob().job, undefined, BALA, { price: 30, note: 'I am at the canteen' }, NOW);
    expect(offer).toEqual({
      jobId: JOB_ID,
      runnerId: 'runner-a',
      runnerName: 'Bala',
      price: 30,
      lastProposedBy: 'RUNNER',
      round: 1,
      status: 'PENDING',
      history: [{ by: 'RUNNER', price: 30, note: 'I am at the canteen', at: AT }],
      version: 1,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  it.each(['PENDING', 'WITHDRAWN', 'DECLINED'] as const)('refuses a second offer of the same runner while the first is %s', (status) => {
    const mine = anOffer({ status, version: 3 });
    expect(refusalOf(() => makeOffer(aJob().job, mine, BALA, { price: 30, note: '' }, NOW))).toEqual({
      code: 'OFFER_EXISTS',
      current: { status, version: 3 },
    });
  });

  it('refuses an offer on an expired job, from the deadline on, with the stored status OPEN', () => {
    const { job } = aJob({ version: 4 });
    expect(refusalOf(() => makeOffer(job, undefined, BALA, { price: 30, note: '' }, DEADLINE))).toEqual({
      code: 'JOB_NOT_OPEN',
      current: { status: 'OPEN', version: 4 },
    });
    const justBefore = new Date(DEADLINE.getTime() - 1);
    expect(makeOffer(job, undefined, BALA, { price: 30, note: '' }, justBefore).status).toBe('PENDING');
  });

  it.each(['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const)('refuses an offer on a job that is %s', (status) => {
    const { job } = aJob({ status, version: 2 });
    expect(refusalOf(() => makeOffer(job, undefined, BALA, { price: 30, note: '' }, NOW))).toEqual({
      code: 'JOB_NOT_OPEN',
      current: { status, version: 2 },
    });
  });

  it('answers for the job before the offer when the job left OPEN and the runner has an offer', () => {
    const { job } = aJob({ status: 'CANCELLED', version: 2 });
    expect(refusalOf(() => makeOffer(job, anOffer(), BALA, { price: 30, note: '' }, NOW)).code).toBe('JOB_NOT_OPEN');
  });
});

describe('counterOffer', () => {
  it('lets the poster counter the runner: new price and note, round plus 1, the next version, the proposal at the end of history', () => {
    const offer = anOffer();
    const next = counterOffer(aJob().job, offer, 'POSTER', { price: 28, note: 'Meet in the middle', version: 1 }, NOW);
    expect(next).toEqual({
      ...offer,
      price: 28,
      lastProposedBy: 'POSTER',
      round: 2,
      version: 2,
      history: [...offer.history, { by: 'POSTER', price: 28, note: 'Meet in the middle', at: AT }],
      updatedAt: AT,
    });
    expect(offer).toEqual(anOffer());
  });

  it('lets the runner counter the poster', () => {
    const next = counterOffer(aJob().job, fromPoster(), 'RUNNER', { price: 27, note: '', version: 2 }, NOW);
    expect(next).toMatchObject({ price: 27, lastProposedBy: 'RUNNER', round: 3, version: 3, status: 'PENDING' });
    expect(next.history.at(-1)).toEqual({ by: 'RUNNER', price: 27, note: '', at: AT });
  });

  it('refuses a counter by the party who made the latest proposal', () => {
    const { job } = aJob();
    expect(refusalOf(() => counterOffer(job, anOffer(), 'RUNNER', { price: 27, note: '', version: 1 }, NOW))).toEqual({
      code: 'NOT_YOUR_TURN',
      current: { status: 'PENDING', version: 1 },
    });
    expect(refusalOf(() => counterOffer(job, fromPoster(), 'POSTER', { price: 27, note: '', version: 2 }, NOW))).toEqual({
      code: 'NOT_YOUR_TURN',
      current: { status: 'PENDING', version: 2 },
    });
  });

  it('allows the counter that makes round 6 and refuses the one that would make round 7', () => {
    const { job } = aJob();
    const fifth = anOffer({ round: 5, version: 5 });
    expect(counterOffer(job, fifth, 'POSTER', { price: 26, note: '', version: 5 }, NOW).round).toBe(6);
    const sixth = fromPoster({ round: 6, version: 6 });
    expect(refusalOf(() => counterOffer(job, sixth, 'RUNNER', { price: 26, note: '', version: 6 }, NOW))).toEqual({
      code: 'ROUND_LIMIT',
      current: { status: 'PENDING', version: 6 },
    });
  });

  it('refuses an old version with the status and the version of the offer', () => {
    expect(refusalOf(() => counterOffer(aJob().job, fromPoster(), 'RUNNER', { price: 27, note: '', version: 1 }, NOW))).toEqual({
      code: 'OFFER_CHANGED',
      current: { status: 'PENDING', version: 2 },
    });
  });

  it.each(['ACCEPTED', 'DECLINED', 'WITHDRAWN'] as const)('refuses a counter on an offer that is %s', (status) => {
    const offer = anOffer({ status, version: 2 });
    expect(refusalOf(() => counterOffer(aJob().job, offer, 'POSTER', { price: 27, note: '', version: 2 }, NOW))).toEqual({
      code: 'OFFER_CLOSED',
      current: { status, version: 2 },
    });
  });

  it('counts a pending offer as closed when its job left OPEN or expired', () => {
    const input = { price: 27, note: '', version: 1 };
    const taken = aJob({ status: 'ASSIGNED', runnerId: 'runner-b', version: 2 }).job;
    expect(refusalOf(() => counterOffer(taken, anOffer(), 'POSTER', input, NOW))).toEqual({
      code: 'OFFER_CLOSED',
      current: { status: 'PENDING', version: 1 },
    });
    expect(refusalOf(() => counterOffer(aJob().job, anOffer(), 'POSTER', input, DEADLINE)).code).toBe('OFFER_CLOSED');
  });

  it('refuses in the order OFFER_CLOSED, OFFER_CHANGED, NOT_YOUR_TURN, ROUND_LIMIT', () => {
    const { job } = aJob();
    const stale = { price: 27, note: '', version: 1 };
    const closedAndStaleAndOwn = fromPoster({ status: 'DECLINED', round: 6 });
    expect(refusalOf(() => counterOffer(job, closedAndStaleAndOwn, 'POSTER', stale, NOW)).code).toBe('OFFER_CLOSED');
    const staleAndOwn = fromPoster({ round: 6 });
    expect(refusalOf(() => counterOffer(job, staleAndOwn, 'POSTER', stale, NOW)).code).toBe('OFFER_CHANGED');
    const ownAtTheLimit = fromPoster({ round: 6 });
    expect(refusalOf(() => counterOffer(job, ownAtTheLimit, 'POSTER', { ...stale, version: 2 }, NOW)).code).toBe('NOT_YOUR_TURN');
  });
});

describe('acceptOffer', () => {
  it('lets the poster accept the runner: the job assigned to the runner at the price of the offer, the offer ACCEPTED', () => {
    const open = aJob({ listedPrice: 20, dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 3 });
    const offer = anOffer({ price: 30 });
    const next = acceptOffer(open, offer, 'POSTER', { version: 1 }, NOW, '4821');
    expect(next.job).toEqual({
      assignmentVersion: 2,
      place: { lat: 28.61, lon: 77.21 },
      wrongTries: 0,
      job: {
        ...open.job,
        status: 'ASSIGNED',
        runnerId: 'runner-a',
        runnerName: 'Bala',
        agreedPrice: 30,
        handoffCode: '4821',
        version: 2,
        updatedAt: AT,
      },
    });
    expect(next.offer).toEqual({ ...offer, status: 'ACCEPTED', version: 2, updatedAt: AT });
    expect(open.job.status).toBe('OPEN');
    expect(offer.status).toBe('PENDING');
  });

  it('lets the runner accept the poster, also at round 6', () => {
    const next = acceptOffer(aJob(), fromPoster({ round: 6 }), 'RUNNER', { version: 2 }, NOW, '4821');
    expect(next.job.job).toMatchObject({ status: 'ASSIGNED', runnerId: 'runner-a', agreedPrice: 28 });
    expect(next.offer).toMatchObject({ status: 'ACCEPTED', price: 28, round: 6, version: 3 });
  });

  it('refuses an accept by the party who made the latest proposal', () => {
    expect(refusalOf(() => acceptOffer(aJob(), anOffer(), 'RUNNER', { version: 1 }, NOW, '4821'))).toEqual({
      code: 'NOT_YOUR_TURN',
      current: { status: 'PENDING', version: 1 },
    });
    expect(refusalOf(() => acceptOffer(aJob(), fromPoster(), 'POSTER', { version: 2 }, NOW, '4821'))).toEqual({
      code: 'NOT_YOUR_TURN',
      current: { status: 'PENDING', version: 2 },
    });
  });

  it('refuses with the status and the version of the job when the job left OPEN or expired', () => {
    const taken = aJob({ status: 'ASSIGNED', runnerId: 'runner-b', version: 2 });
    expect(refusalOf(() => acceptOffer(taken, anOffer(), 'POSTER', { version: 1 }, NOW, '4821'))).toEqual({
      code: 'JOB_NOT_OPEN',
      current: { status: 'ASSIGNED', version: 2 },
    });
    expect(refusalOf(() => acceptOffer(aJob(), anOffer(), 'POSTER', { version: 1 }, DEADLINE, '4821'))).toEqual({
      code: 'JOB_NOT_OPEN',
      current: { status: 'OPEN', version: 1 },
    });
  });

  it('refuses in the order JOB_NOT_OPEN, OFFER_CLOSED, OFFER_CHANGED, NOT_YOUR_TURN', () => {
    const cancelled = aJob({ status: 'CANCELLED', version: 2 });
    const closedAndStaleAndOwn = fromPoster({ status: 'WITHDRAWN' });
    expect(refusalOf(() => acceptOffer(cancelled, closedAndStaleAndOwn, 'POSTER', { version: 1 }, NOW, '4821')).code).toBe('JOB_NOT_OPEN');
    expect(refusalOf(() => acceptOffer(aJob(), closedAndStaleAndOwn, 'POSTER', { version: 1 }, NOW, '4821'))).toEqual({
      code: 'OFFER_CLOSED',
      current: { status: 'WITHDRAWN', version: 2 },
    });
    expect(refusalOf(() => acceptOffer(aJob(), fromPoster(), 'POSTER', { version: 1 }, NOW, '4821'))).toEqual({
      code: 'OFFER_CHANGED',
      current: { status: 'PENDING', version: 2 },
    });
  });
});

describe('closeOffer', () => {
  it('declines for the poster and withdraws for the runner, on either turn', () => {
    const { job } = aJob();
    expect(closeOffer(job, anOffer(), 'POSTER', NOW)).toEqual({ ...anOffer(), status: 'DECLINED', version: 2, updatedAt: AT });
    expect(closeOffer(job, anOffer(), 'RUNNER', NOW)).toEqual({ ...anOffer(), status: 'WITHDRAWN', version: 2, updatedAt: AT });
    expect(closeOffer(job, fromPoster(), 'POSTER', NOW)).toMatchObject({ status: 'DECLINED', version: 3 });
    expect(closeOffer(job, fromPoster(), 'RUNNER', NOW)).toMatchObject({ status: 'WITHDRAWN', version: 3 });
  });

  it.each(['ACCEPTED', 'DECLINED', 'WITHDRAWN'] as const)('refuses to close an offer that is %s', (status) => {
    const offer = anOffer({ status, version: 2 });
    for (const party of ['POSTER', 'RUNNER'] as const) {
      expect(refusalOf(() => closeOffer(aJob().job, offer, party, NOW))).toEqual({
        code: 'OFFER_CLOSED',
        current: { status, version: 2 },
      });
    }
  });

  it('counts a pending offer as closed when its job left OPEN or expired', () => {
    const taken = aJob({ status: 'ASSIGNED', runnerId: 'runner-b', version: 2 }).job;
    expect(refusalOf(() => closeOffer(taken, anOffer(), 'RUNNER', NOW))).toEqual({
      code: 'OFFER_CLOSED',
      current: { status: 'PENDING', version: 1 },
    });
    expect(refusalOf(() => closeOffer(aJob().job, anOffer(), 'POSTER', DEADLINE)).code).toBe('OFFER_CLOSED');
  });
});
