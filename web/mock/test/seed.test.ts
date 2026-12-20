// The first screen: what a person sees before anyone has posted anything.
import { FeedResponse, Job, MineResponse, Offer } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACE } from '../src/assist';
import { handle } from '../src/handle';
import { ASHA, MEERA, RAVI, SAM, type Persona } from '../src/personas';
import { seedState } from '../src/seed';
import { NOW, parsed } from './helpers';

const state = seedState(NOW);
const HERE = { lat: String(DEFAULT_PLACE.lat), lon: String(DEFAULT_PLACE.lon) };

function get(path: string, as: Persona, query: Record<string, string> = {}) {
  return handle({ method: 'GET', path, query, authorization: `Bearer ${as.token}`, requestId: 'req-1' }, state, NOW);
}
const feedOf = (as: Persona, query?: Record<string, string>) => parsed(get('/v1/jobs', as, query), 200, FeedResponse).jobs;
const distinct = <T>(values: T[]) => new Set(values).size;

describe('the seed', () => {
  it('holds only jobs and offers that the contract accepts', () => {
    for (const job of state.jobs.values()) Job.parse(job);
    for (const offer of state.offers.values()) Offer.parse(offer);
    expect(state.offers.size).toBeGreaterThanOrEqual(2);
  });

  it('is the same every time for the same clock', () => {
    expect(seedState(NOW)).toEqual(state);
  });

  it('shows at least eight open jobs on campus.example and four on open', () => {
    expect(feedOf(ASHA).length).toBeGreaterThanOrEqual(8);
    expect(feedOf(ASHA).every((job) => job.campus === 'campus.example')).toBe(true);
    expect(feedOf(SAM).length).toBeGreaterThanOrEqual(4);
    expect(feedOf(SAM).every((job) => job.campus === 'open')).toBe(true);
  });

  it('varies the kinds, the prices and the deadlines on each board', () => {
    for (const jobs of [feedOf(ASHA), feedOf(SAM)]) {
      expect(distinct(jobs.map((job) => job.kind))).toBe(3);
      expect(distinct(jobs.map((job) => job.listedPrice))).toBeGreaterThanOrEqual(4);
      expect(distinct(jobs.map((job) => job.deadline))).toBe(jobs.length);
    }
  });

  it('varies the distances: some jobs near, one too far, some with no place', () => {
    const all = feedOf(ASHA);
    const near = get('/v1/jobs', ASHA, HERE).body as { jobs: { distanceKm?: number }[] };
    const km = near.jobs.flatMap((job) => (job.distanceKm === undefined ? [] : [job.distanceKm]));

    expect(distinct(km)).toBeGreaterThanOrEqual(5);
    expect(Math.max(...km)).toBeLessThanOrEqual(4);
    expect(near.jobs.length).toBeLessThan(all.length);
    expect(near.jobs.length - km.length).toBeGreaterThanOrEqual(1);
  });

  it('has one assigned job between Asha and Ravi', () => {
    const assigned = [...state.jobs.values()].filter((job) => job.status === 'ASSIGNED');
    expect(assigned).toHaveLength(1);
    expect(assigned[0]).toMatchObject({ posterId: ASHA.sub, runnerId: RAVI.sub });
    expect(parsed(get('/v1/jobs/mine', RAVI), 200, MineResponse).running.map((job) => job.status)).toContain('ASSIGNED');
  });

  it('has one offer thread in its second round on an open job, with the turn at the runner', () => {
    const second = [...state.offers.values()].filter((offer) => offer.round === 2);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ status: 'PENDING', lastProposedBy: 'POSTER', runnerId: RAVI.sub });
    expect(second[0]?.history).toHaveLength(2);
    expect(state.jobs.get(second[0]?.jobId ?? '')).toMatchObject({ status: 'OPEN', posterId: ASHA.sub });
  });

  it('gives every one of the four people something of their own', () => {
    for (const person of [ASHA, RAVI, MEERA, SAM]) {
      const mine = parsed(get('/v1/jobs/mine', person), 200, MineResponse);
      expect(mine.posted.length + mine.running.length + mine.offered.length, person.board).toBeGreaterThanOrEqual(1);
    }
  });
});
