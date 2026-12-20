import { FeedResponse, JobDetailResponse, JobResponse, MineResponse } from '@oddjobs/contracts';
import { expect, vi } from 'vitest';
import type { Store } from '../src/store/store';
import type { TestUser } from './unit/event';

export type Send = (
  who: TestUser,
  method: string,
  path: string,
  opts?: { body?: unknown; query?: Record<string, string> },
) => Promise<{ status: number; body: unknown }>;

export interface FlowApp {
  send: Send;
  store: Store;
  /** Two people of one board. */
  poster: TestUser;
  reader: TestUser;
  board: string;
  /** The clock of the app, for a deadline that it accepts. */
  now: Date;
}

/** The feed and "mine" read indexes, which a real table fills a moment after the write. */
const settled = <T>(read: () => Promise<T>) => vi.waitFor(read, { timeout: 8_000, interval: 100 });

const ids = (jobs: Array<{ jobId: string }>) => jobs.map((job) => job.jobId);

/**
 * Task B2 from end to end, on any store: a person posts a job with a place, reads it by key, a
 * second person of the board reads it through the feed with no exact drop-off place, and the
 * poster reads it through "mine". It runs on the store in memory in `npm test` and on the table
 * in `npm run test:int`.
 */
export async function aPostedJobIsReadByASecondPerson({ send, store, poster, reader, board, now }: FlowApp): Promise<void> {
  const sent = {
    kind: 'FETCH',
    title: 'Milk from the campus parlour',
    details: 'Two packets of toned milk',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: new Date(now.getTime() + 30 * 60_000).toISOString(),
    lat: 28.61394,
    lon: 77.20902,
  };

  const posted = await send(poster, 'POST', '/v1/jobs', { body: sent });
  expect(posted.status).toBe(201);
  const { job } = JobResponse.parse(posted.body);
  expect(job).toMatchObject({
    status: 'OPEN',
    version: 1,
    campus: board,
    posterId: poster.sub,
    posterName: poster.name,
    title: sent.title,
    dropExact: 'Room 214',
    deadline: sent.deadline,
  });
  expect(job.jobId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  expect(JSON.stringify(posted.body)).not.toMatch(/"(lat|lon|distanceKm)"/);

  // By key. The table holds the place rounded to two decimals, and no answer shows it.
  expect((await store.getJob(job.jobId))?.place).toEqual({ lat: 28.61, lon: 77.21 });
  const byKey = await send(poster, 'GET', `/v1/jobs/${job.jobId}`);
  expect(byKey.status).toBe(200);
  expect(JobDetailResponse.parse(byKey.body)).toEqual({ job, offers: [] });
  expect(JSON.stringify(byKey.body)).not.toMatch(/"(lat|lon|distanceKm)"/);

  // Through the feed, as a second person of the board.
  const { dropExact: _hidden, ...shown } = job;
  await settled(async () => {
    const feed = await send(reader, 'GET', '/v1/jobs');
    expect(feed.status).toBe(200);
    expect(JSON.stringify(feed.body)).not.toMatch(/"(lat|lon|dropExact|handoffCode|distanceKm)"/);
    const { jobs, nextCursor } = FeedResponse.parse(feed.body);
    expect(jobs).toEqual([shown]);
    expect(nextCursor).toBeNull();
  });

  // The same read from the place of the job carries the distance, and still no place.
  const near = await send(reader, 'GET', '/v1/jobs', { query: { lat: '28.61', lon: '77.21' } });
  expect(near.status).toBe(200);
  expect(FeedResponse.parse(near.body).jobs).toEqual([{ ...shown, distanceKm: 0 }]);
  expect(JSON.stringify(near.body)).not.toMatch(/"(lat|lon|dropExact)"/);

  // Through "mine": the poster finds it under `posted`, and the reader has nothing.
  await settled(async () => {
    const mine = await send(poster, 'GET', '/v1/jobs/mine');
    expect(mine.status).toBe(200);
    expect(MineResponse.parse(mine.body)).toEqual({ posted: [job], running: [], offered: [] });
  });
  const others = await send(reader, 'GET', '/v1/jobs/mine');
  expect(ids(MineResponse.parse(others.body).posted)).toEqual([]);

  // A second person reads the job by its id: no exact drop-off place, and `offers` is an empty list.
  const asReader = await send(reader, 'GET', `/v1/jobs/${job.jobId}`);
  expect(asReader.status).toBe(200);
  expect(asReader.body).toEqual({ job: shown, offers: [] });
}
