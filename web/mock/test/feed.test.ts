// "The feed" of docs/PLAN.md section 5.4: the filter and the order, with a place and without one.
import { FeedResponse } from '@oddjobs/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { FEED_PAGE } from '../src/jobs';
import { ASHA, MEERA, RAVI, SAM } from '../src/personas';
import { minutesAfter, parsed, Sim } from './helpers';

let sim: Sim;
beforeEach(() => {
  sim = new Sim();
});

// 0.01 of a degree of latitude is 1.11 km.
const HERE = { lat: '28.61', lon: '77.21' };
const titles = (answer: ReturnType<Sim['get']>) => parsed(answer, 200, FeedResponse).jobs.map((job) => job.title);
const distances = (answer: ReturnType<Sim['get']>) =>
  (answer.body as { jobs: { title: string; distanceKm?: number }[] }).jobs.map((job) => [job.title, job.distanceKm]);

/** Posts one job a minute, so every job has its own age. */
function post(title: string, extra: Record<string, unknown> = {}, as = ASHA): void {
  sim.postJob(as, { title, ...extra });
  sim.tick(1);
}

describe('the filter', () => {
  it('shows a person the open jobs of their own board only', () => {
    post('Campus job');
    post('Open-board job', {}, SAM);
    expect(titles(sim.get('/v1/jobs', RAVI))).toEqual(['Campus job']);
    expect(titles(sim.get('/v1/jobs', SAM))).toEqual(['Open-board job']);
  });

  it('leaves out a job that is assigned, cancelled or past its deadline', () => {
    post('Stays');
    post('Taken');
    post('Called off');
    post('Too late', { deadline: minutesAfter(sim.now, 20).toISOString() });
    const ids = Object.fromEntries([...sim.state.jobs.values()].map((job) => [job.title, job.jobId]));
    sim.post(`/v1/jobs/${ids.Taken}/claim`, RAVI);
    sim.post(`/v1/jobs/${ids['Called off']}/cancel`, ASHA);
    sim.tick(21);

    expect(titles(sim.get('/v1/jobs', MEERA))).toEqual(['Stays']);
  });

  it('shows the poster their own open job', () => {
    post('Mine');
    expect(titles(sim.get('/v1/jobs', ASHA))).toEqual(['Mine']);
  });
});

describe('the order with no place', () => {
  it('is newest first, and no job carries a distanceKm', () => {
    post('First', { lat: 28.61, lon: 77.21 });
    post('Second');
    post('Third', { lat: 28.7, lon: 77.21 });
    expect(distances(sim.get('/v1/jobs', RAVI))).toEqual([
      ['Third', undefined],
      ['Second', undefined],
      ['First', undefined],
    ]);
  });
});

describe('the order with a place', () => {
  it('leaves out a job more than 4 km away and gives the others a distanceKm of one decimal', () => {
    post('At the gate', { lat: 28.61, lon: 77.21 });
    post('One block north', { lat: 28.62, lon: 77.21 });
    post('Across town', { lat: 28.65, lon: 77.21 });
    expect(distances(sim.get('/v1/jobs', RAVI, HERE))).toEqual([
      ['At the gate', 0],
      ['One block north', 1.1],
    ]);
  });

  it('puts the jobs with a distance first, nearest first, and then the others, newest first', () => {
    post('No place, older');
    post('Far', { lat: 28.64, lon: 77.21 });
    post('Near', { lat: 28.62, lon: 77.21 });
    post('No place, newer');
    expect(distances(sim.get('/v1/jobs', RAVI, HERE))).toEqual([
      ['Near', 1.1],
      ['Far', 3.3],
      ['No place, newer', undefined],
      ['No place, older', undefined],
    ]);
  });

  it('orders by the rounded distance: two jobs at 1.5 km come newest first, though the older one is a hair nearer', () => {
    post('Older, a hair nearer', { lat: 28.62, lon: 77.22 });
    post('Newer, a hair farther', { lat: 28.6, lon: 77.2 });
    expect(distances(sim.get('/v1/jobs', RAVI, HERE))).toEqual([
      ['Newer, a hair farther', 1.5],
      ['Older, a hair nearer', 1.5],
    ]);
  });

  it('measures from the stored place, which is the posted place rounded to two decimals', () => {
    // 28.6449 is stored as 28.64, 3.3 km away. The place as posted is 3.9 km away.
    post('Rounded', { lat: 28.6449, lon: 77.21 });
    expect(distances(sim.get('/v1/jobs', RAVI, HERE))).toEqual([['Rounded', 3.3]]);
  });

  it('compares the unrounded distance with the limit: of two jobs that round to 4.0 km, one is kept', () => {
    post('On the edge', { lat: 28.65, lon: 77.21 });
    // 3.98 km from the first place, 4.03 km from the second.
    expect(distances(sim.get('/v1/jobs', RAVI, { lat: '28.6142', lon: '77.21' }))).toEqual([['On the edge', 4]]);
    expect(distances(sim.get('/v1/jobs', RAVI, { lat: '28.6138', lon: '77.21' }))).toEqual([]);
  });
});

describe('pages', () => {
  it('gives one page and a cursor for the next, newest first across both', () => {
    for (let i = 1; i <= FEED_PAGE + 3; i++) post(`Job ${String(i).padStart(2, '0')}`);

    const first = parsed(sim.get('/v1/jobs', RAVI), 200, FeedResponse);
    expect(first.jobs).toHaveLength(FEED_PAGE);
    expect(first.jobs[0]?.title).toBe(`Job ${FEED_PAGE + 3}`);
    expect(first.nextCursor).not.toBeNull();

    const second = parsed(sim.get('/v1/jobs', RAVI, { cursor: first.nextCursor ?? '' }), 200, FeedResponse);
    expect(second.jobs.map((job) => job.title)).toEqual(['Job 03', 'Job 02', 'Job 01']);
    expect(second.nextCursor).toBeNull();
  });

  it('filters inside one page, so a page can come back short while the cursor still points at more', () => {
    post('Old and near', { lat: 28.61, lon: 77.21 });
    for (let i = 1; i <= FEED_PAGE; i++) post(`Far ${i}`, { lat: 28.7, lon: 77.21 });

    const first = parsed(sim.get('/v1/jobs', RAVI, HERE), 200, FeedResponse);
    expect(first.jobs).toEqual([]);
    expect(first.nextCursor).not.toBeNull();
    const second = sim.get('/v1/jobs', RAVI, { ...HERE, cursor: first.nextCursor ?? '' });
    expect(distances(second)).toEqual([['Old and near', 0]]);
  });
});
