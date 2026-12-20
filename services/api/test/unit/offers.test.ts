import type { Job, Offer } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { offerRefusal } from '../../src/handlers/offers';

const NOW = new Date('2026-12-20T18:00:00.000Z');

const job = (o: Partial<Job> = {}): Job => ({
  jobId: 'J1',
  campus: 'college.ac.in',
  kind: 'FETCH',
  title: 'Milk from the parlour',
  details: '',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 20,
  deadline: '2026-12-20T19:00:00.000Z',
  status: 'OPEN',
  posterId: 'poster',
  posterName: 'Asha',
  version: 1,
  createdAt: '2026-12-20T17:00:00.000Z',
  updatedAt: '2026-12-20T17:00:00.000Z',
  ...o,
});

const offer = (o: Partial<Offer> = {}): Offer => ({
  jobId: 'J1',
  runnerId: 'runner',
  runnerName: 'Ravi',
  price: 30,
  lastProposedBy: 'RUNNER',
  round: 1,
  status: 'PENDING',
  history: [],
  version: 1,
  createdAt: '2026-12-20T17:30:00.000Z',
  updatedAt: '2026-12-20T17:30:00.000Z',
  ...o,
});

describe('offerRefusal', () => {
  it("lets the other party counter or accept the latest proposal", () => {
    expect(offerRefusal('counter', job(), offer(), 'POSTER', 1, NOW)).toBeUndefined();
    expect(offerRefusal('accept', job(), offer(), 'POSTER', 1, NOW)).toBeUndefined();
    const countered = offer({ lastProposedBy: 'POSTER', round: 2, version: 2 });
    expect(offerRefusal('accept', job(), countered, 'RUNNER', 2, NOW)).toBeUndefined();
  });

  it('refuses a counter or an accept of your own latest proposal with NOT_YOUR_TURN', () => {
    expect(offerRefusal('counter', job(), offer(), 'RUNNER', 1, NOW)).toBe('NOT_YOUR_TURN');
    expect(offerRefusal('accept', job(), offer(), 'RUNNER', 1, NOW)).toBe('NOT_YOUR_TURN');
  });

  it('refuses a stale version with OFFER_CHANGED, before the turn check', () => {
    expect(offerRefusal('counter', job(), offer({ version: 2 }), 'POSTER', 1, NOW)).toBe('OFFER_CHANGED');
    expect(offerRefusal('accept', job(), offer({ version: 2 }), 'RUNNER', 1, NOW)).toBe('OFFER_CHANGED');
  });

  it('refuses a counter at round 6 with ROUND_LIMIT, but still allows an accept', () => {
    const last = offer({ round: 6, lastProposedBy: 'POSTER', version: 6 });
    expect(offerRefusal('counter', job(), last, 'RUNNER', 6, NOW)).toBe('ROUND_LIMIT');
    expect(offerRefusal('accept', job(), last, 'RUNNER', 6, NOW)).toBeUndefined();
  });

  it('refuses a closed offer with OFFER_CLOSED', () => {
    for (const status of ['DECLINED', 'WITHDRAWN', 'ACCEPTED'] as const) {
      expect(offerRefusal('counter', job(), offer({ status }), 'POSTER', 1, NOW)).toBe('OFFER_CLOSED');
    }
  });

  it('treats an offer on a job that left OPEN or expired as closed for a counter and JOB_NOT_OPEN for an accept', () => {
    for (const j of [job({ status: 'ASSIGNED', runnerId: 'x' }), job({ deadline: '2026-12-20T17:59:00.000Z' })]) {
      expect(offerRefusal('counter', j, offer(), 'POSTER', 1, NOW)).toBe('OFFER_CLOSED');
      expect(offerRefusal('accept', j, offer(), 'POSTER', 1, NOW)).toBe('JOB_NOT_OPEN');
    }
  });
});
