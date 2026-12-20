import { describe, expect, it } from 'vitest';
import {
  canMove,
  deadlineProblem,
  distanceKm,
  FEED_RADIUS_KM,
  isExpired,
  JOB_TRANSITIONS,
  JobStatus,
  nextActions,
  OPEN_BOARD,
  resolveBoard,
  viewJob,
  type Action,
  type Job,
  type Offer,
} from '../src/index';

const NOW = new Date('2026-12-20T18:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

const POSTER = 'poster-1';
const RUNNER = 'runner-1';
const OTHER = 'runner-2';

function job(overrides: Partial<Job> = {}): Job {
  return {
    jobId: 'job-1',
    campus: 'college.ac.in',
    kind: 'FETCH',
    title: 'Milk from the parlour',
    details: '',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: at(60 * MIN),
    status: 'OPEN',
    posterId: POSTER,
    posterName: 'Asha',
    version: 1,
    createdAt: at(-5 * MIN),
    updatedAt: at(-5 * MIN),
    ...overrides,
  };
}

function assigned(overrides: Partial<Job> = {}): Job {
  return job({
    status: 'ASSIGNED',
    runnerId: RUNNER,
    runnerName: 'Ravi',
    agreedPrice: 20,
    handoffCode: '0427',
    version: 2,
    ...overrides,
  });
}

function offer(overrides: Partial<Offer> = {}): Offer {
  return {
    jobId: 'job-1',
    runnerId: RUNNER,
    runnerName: 'Ravi',
    price: 30,
    lastProposedBy: 'RUNNER',
    round: 1,
    status: 'PENDING',
    history: [{ by: 'RUNNER', price: 30, note: '', at: at(-1 * MIN) }],
    version: 1,
    createdAt: at(-1 * MIN),
    updatedAt: at(-1 * MIN),
    ...overrides,
  };
}

const sorted = (a: Action[]) => [...a].sort();

describe('canMove', () => {
  const allowed = new Set([
    'OPEN>ASSIGNED',
    'OPEN>CANCELLED',
    'ASSIGNED>PICKED_UP',
    'ASSIGNED>DONE',
    'ASSIGNED>OPEN',
    'ASSIGNED>CANCELLED',
    'PICKED_UP>DONE',
  ]);
  const statuses = JobStatus.options;

  for (const from of statuses) {
    for (const to of statuses) {
      const expected = allowed.has(`${from}>${to}`);
      it(`${from} -> ${to} is ${expected ? 'allowed' : 'refused'}`, () => {
        expect(canMove(from, to)).toBe(expected);
      });
    }
  }

  it('covers every status and nothing leaves a terminal status', () => {
    expect(Object.keys(JOB_TRANSITIONS).sort()).toEqual([...statuses].sort());
    expect(JOB_TRANSITIONS.DONE).toEqual([]);
    expect(JOB_TRANSITIONS.CANCELLED).toEqual([]);
  });
});

describe('isExpired', () => {
  it('is true for an OPEN job whose deadline has passed', () => {
    expect(isExpired(job({ deadline: at(-1) }), NOW)).toBe(true);
  });
  it('is true at the exact deadline', () => {
    expect(isExpired(job({ deadline: at(0) }), NOW)).toBe(true);
  });
  it('is false for an OPEN job before its deadline', () => {
    expect(isExpired(job({ deadline: at(1) }), NOW)).toBe(false);
  });
  it('is false for a job that is no longer OPEN, even past its deadline', () => {
    expect(isExpired(assigned({ deadline: at(-1) }), NOW)).toBe(false);
  });
});

describe('viewJob', () => {
  const full = assigned();

  it('shows the poster the handoff code and the exact place', () => {
    const v = viewJob(full, POSTER);
    expect(v.handoffCode).toBe('0427');
    expect(v.dropExact).toBe('Room 214');
  });

  it('shows the assigned runner the exact place but not the code', () => {
    const v = viewJob(full, RUNNER);
    expect(v).not.toHaveProperty('handoffCode');
    expect(v.dropExact).toBe('Room 214');
  });

  it('shows an outsider neither', () => {
    const v = viewJob(full, OTHER);
    expect(v).not.toHaveProperty('handoffCode');
    expect(v).not.toHaveProperty('dropExact');
  });

  it('shows an outsider neither on a closed job', () => {
    const v = viewJob(assigned({ status: 'DONE', version: 3 }), OTHER);
    expect(v).not.toHaveProperty('handoffCode');
    expect(v).not.toHaveProperty('dropExact');
  });

  it('does not change the job it was given', () => {
    viewJob(full, OTHER);
    expect(full.handoffCode).toBe('0427');
    expect(full.dropExact).toBe('Room 214');
  });
});

describe('nextActions', () => {
  it('gives the poster cancel and never claim or offer on an open job', () => {
    expect(nextActions(job(), undefined, POSTER, NOW)).toEqual(['cancel']);
  });

  it('gives a runner with no offer claim and offer', () => {
    expect(sorted(nextActions(job(), undefined, RUNNER, NOW))).toEqual(['claim', 'offer']);
  });

  it("gives the poster accept, counter and decline on the runner's proposal", () => {
    expect(sorted(nextActions(job(), offer(), POSTER, NOW))).toEqual(['accept', 'cancel', 'counter', 'decline']);
  });

  it('gives a runner whose proposal is latest only claim and withdraw', () => {
    expect(sorted(nextActions(job(), offer(), RUNNER, NOW))).toEqual(['claim', 'withdraw']);
  });

  it("gives a runner accept and counter once the poster has countered", () => {
    const o = offer({ lastProposedBy: 'POSTER', round: 2, price: 25 });
    expect(sorted(nextActions(job(), o, RUNNER, NOW))).toEqual(['accept', 'claim', 'counter', 'withdraw']);
  });

  it('gives the poster decline, and no accept or counter, while waiting for the runner', () => {
    const o = offer({ lastProposedBy: 'POSTER', round: 2 });
    expect(sorted(nextActions(job(), o, POSTER, NOW))).toEqual(['cancel', 'decline']);
  });

  it('gives nobody accept on their own latest proposal, at any round', () => {
    for (const round of [1, 2, 3, 4, 5, 6]) {
      expect(nextActions(job(), offer({ round, lastProposedBy: 'RUNNER' }), RUNNER, NOW)).not.toContain('accept');
      expect(nextActions(job(), offer({ round, lastProposedBy: 'POSTER' }), POSTER, NOW)).not.toContain('accept');
    }
  });

  it('gives the poster no claim and no offer on their own job, in any status', () => {
    for (const status of JobStatus.options) {
      const actions = nextActions(assigned({ status }), offer(), POSTER, NOW);
      expect(actions).not.toContain('claim');
      expect(actions).not.toContain('offer');
    }
  });

  it('gives nobody counter at round 6', () => {
    const toPoster = offer({ round: 6, lastProposedBy: 'RUNNER' });
    const toRunner = offer({ round: 6, lastProposedBy: 'POSTER' });
    expect(nextActions(job(), toPoster, POSTER, NOW)).not.toContain('counter');
    expect(nextActions(job(), toRunner, RUNNER, NOW)).not.toContain('counter');
    expect(nextActions(job(), toPoster, POSTER, NOW)).toContain('accept');
  });

  it('gives a runner with a declined offer claim but no new offer', () => {
    const o = offer({ status: 'DECLINED', version: 2 });
    expect(nextActions(job(), o, RUNNER, NOW)).toEqual(['claim']);
  });

  it('gives no claim, offer or offer moves on an expired job', () => {
    const expired = job({ deadline: at(-1) });
    expect(nextActions(expired, undefined, RUNNER, NOW)).toEqual([]);
    expect(nextActions(expired, offer(), RUNNER, NOW)).toEqual([]);
    expect(nextActions(expired, offer(), POSTER, NOW)).toEqual(['cancel']);
  });

  it('gives an outsider nothing on an assigned job', () => {
    expect(nextActions(assigned(), undefined, OTHER, NOW)).toEqual([]);
  });

  it('gives the assigned runner pickup, handoff and release', () => {
    expect(sorted(nextActions(assigned(), undefined, RUNNER, NOW))).toEqual(['handoff', 'pickup', 'release']);
  });

  it('gives the runner only handoff once picked up', () => {
    expect(nextActions(assigned({ status: 'PICKED_UP' }), undefined, RUNNER, NOW)).toEqual(['handoff']);
  });

  it('gives the poster cancel on an assigned job and nothing once picked up', () => {
    expect(nextActions(assigned(), undefined, POSTER, NOW)).toEqual(['cancel']);
    expect(nextActions(assigned({ status: 'PICKED_UP' }), undefined, POSTER, NOW)).toEqual([]);
  });

  it('gives everyone nothing on a terminal job', () => {
    for (const status of ['DONE', 'CANCELLED'] as const) {
      const j = assigned({ status });
      for (const viewer of [POSTER, RUNNER, OTHER]) {
        expect(nextActions(j, undefined, viewer, NOW)).toEqual([]);
      }
    }
  });

  it('closes pending offers once the job has left OPEN', () => {
    const j = assigned({ runnerId: OTHER, runnerName: 'Meera' });
    expect(nextActions(j, offer(), POSTER, NOW)).toEqual(['cancel']);
    expect(nextActions(j, offer({ lastProposedBy: 'POSTER', round: 2 }), RUNNER, NOW)).toEqual([]);
  });
});

describe('resolveBoard', () => {
  const LISTED = ['college.ac.in', 'other.edu'];
  const SMOKE = 'smoke.oddjobs.test';

  it('gives the smoke domain a board of its own, verified or not', () => {
    expect(resolveBoard(SMOKE, false, LISTED, SMOKE)).toBe(SMOKE);
    expect(resolveBoard(SMOKE, true, [], SMOKE)).toBe(SMOKE);
  });

  it('gives a listed domain with a verified address the domain', () => {
    expect(resolveBoard('college.ac.in', true, LISTED, SMOKE)).toBe('college.ac.in');
    expect(resolveBoard('other.edu', true, LISTED, SMOKE)).toBe('other.edu');
  });

  it('gives anything else the open board', () => {
    expect(resolveBoard('college.ac.in', false, LISTED, SMOKE)).toBe(OPEN_BOARD);
    expect(resolveBoard('example.com', true, LISTED, SMOKE)).toBe(OPEN_BOARD);
    expect(resolveBoard('example.com', false, LISTED, SMOKE)).toBe(OPEN_BOARD);
    expect(resolveBoard('college.ac.in', true, [], SMOKE)).toBe(OPEN_BOARD);
  });

  it('names the open board open, which no domain can equal', () => {
    expect(OPEN_BOARD).toBe('open');
    expect(OPEN_BOARD).not.toContain('.');
  });
});

describe('distanceKm', () => {
  it('is 0 between a point and itself', () => {
    expect(distanceKm({ lat: 26.76, lon: 80.95 }, { lat: 26.76, lon: 80.95 })).toBe(0);
  });

  it('is 111.19 km for one degree along a meridian and along the equator', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111.19, 1);
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.19, 1);
  });

  it('is a quarter of the great circle from the equator to the pole', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 90, lon: 0 })).toBeCloseTo(10007.5, 0);
  });

  it('is the same in both directions and crosses the date line the short way', () => {
    const a = { lat: 26.76, lon: 80.95 };
    const b = { lat: 26.82, lon: 80.82 };
    expect(distanceKm(a, b)).toBe(distanceKm(b, a));
    expect(distanceKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(111.19, 1);
  });

  it('does not round, so the feed can compare it with a radius of 4 km', () => {
    expect(FEED_RADIUS_KM).toBe(4);
    const here = { lat: 26.76, lon: 80.95 };
    const north = (km: number) => ({ lat: here.lat + km / 111.19, lon: here.lon });
    expect(distanceKm(here, north(3.96))).toBeLessThan(FEED_RADIUS_KM);
    expect(distanceKm(here, north(4.04))).toBeGreaterThan(FEED_RADIUS_KM);
  });
});

describe('deadlineProblem', () => {
  it('refuses a deadline under 10 minutes ahead', () => {
    expect(deadlineProblem(at(9 * MIN), NOW)).toBeDefined();
  });
  it('accepts exactly 10 minutes ahead', () => {
    expect(deadlineProblem(at(10 * MIN), NOW)).toBeUndefined();
  });
  it('accepts exactly 24 hours ahead', () => {
    expect(deadlineProblem(at(24 * 60 * MIN), NOW)).toBeUndefined();
  });
  it('refuses a deadline over 24 hours ahead', () => {
    expect(deadlineProblem(at(25 * 60 * MIN), NOW)).toBeDefined();
  });
  it('refuses a deadline in the past', () => {
    expect(deadlineProblem(at(-1 * MIN), NOW)).toBeDefined();
  });
  it('refuses something that is not a time', () => {
    expect(deadlineProblem('tonight', NOW)).toBeDefined();
  });
});
