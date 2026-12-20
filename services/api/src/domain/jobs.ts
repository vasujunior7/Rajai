// What the post, the feed, "mine" and the read of one job work out, as pure functions.
import {
  distanceKm,
  FEED_RADIUS_KM,
  isExpired,
  Job,
  Point,
  viewJob,
  type CreateJobInput,
  type Offer,
} from '@oddjobs/contracts';
import { checkPolicy, type PolicyCategory } from '@oddjobs/policy';
import type { StoredJob } from '../store/store';
import { readInput } from './input';

/** The one sentence of a 422 ITEM_BLOCKED for each kind of refused text. The term that matched is in none. */
export const BLOCKED_MESSAGE: Readonly<Record<PolicyCategory, string>> = {
  DRUGS: 'Rajai does not post jobs for drugs.',
  WEAPONS: 'Rajai does not post jobs for weapons.',
  PROXY: "Rajai does not post jobs for marking someone's attendance.",
};

// Adding 0 turns -0 into 0.
const roundTo = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals + 0;

/** A job as `viewerId` may see it, after the stored job went through the schema. */
export const viewOf = (job: Job, viewerId: string): Job => viewJob(Job.parse(job), viewerId);

/** The new job of a post: OPEN, version 1, on the board of the caller, with the place rounded to two decimals. */
export function newJob(
  input: CreateJobInput,
  caller: { sub: string; name: string; campus: string },
  now: Date,
  jobId: string,
): StoredJob {
  const { lat, lon, dropExact, ...texts } = input;
  const at = now.toISOString();
  return {
    job: {
      jobId,
      campus: caller.campus,
      ...texts,
      ...(dropExact === undefined ? {} : { dropExact }),
      status: 'OPEN',
      posterId: caller.sub,
      posterName: caller.name,
      version: 1,
      createdAt: at,
      updatedAt: at,
    },
    // `CreateJobInput` lets `lat` and `lon` in only together.
    ...(lat === undefined || lon === undefined ? {} : { place: { lat: roundTo(lat, 2), lon: roundTo(lon, 2) } }),
    wrongTries: 0,
  };
}

/** The category of the first text of a post that the policy refuses. Each text is read alone. */
export function blockedCategory(input: CreateJobInput): PolicyCategory | undefined {
  for (const text of [input.title, input.details, input.pickup, input.dropArea, input.dropExact ?? '']) {
    const policy = checkPolicy(text);
    if (!policy.allowed) return policy.category;
  }
  return undefined;
}

// `Number('')` is 0 and `Number('0x10')` is 16, and neither names a place.
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;
const decimal = (text: string | undefined) => (text !== undefined && PLAIN_DECIMAL.test(text) ? Number(text) : text);

/**
 * The place of the caller from the query of the feed: `lat` and `lon` as plain decimals that come
 * together, within the limits of `Point`. Nothing when the query names neither.
 */
export function callerPlace(query: Record<string, string | undefined>): Point | undefined {
  if (query.lat === undefined && query.lon === undefined) return undefined;
  return readInput(Point, { lat: decimal(query.lat), lon: decimal(query.lon) });
}

/**
 * One page of the feed as the caller sees it (section 5.4, "The feed"). Expired jobs are left out.
 * With a place of the caller, a job with a place more than `FEED_RADIUS_KM` away is left out, the
 * other jobs with a place come first with `distanceKm`, nearest first, and the rest keep the order
 * of the page, which is newest first.
 */
export function feedJobs(page: StoredJob[], viewerId: string, now: Date, from: Point | undefined): Job[] {
  const rows = page
    .filter(({ job }) => !isExpired(job, now))
    .map(({ job, place }) => ({ job: viewOf(job, viewerId), km: from && place ? distanceKm(from, place) : undefined }));
  const near = rows
    .flatMap(({ job, km }) => (km !== undefined && km <= FEED_RADIUS_KM ? [{ ...job, distanceKm: roundTo(km, 1) }] : []))
    // The sort is stable, so two jobs with the same rounded distance stay newest first.
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return [...near, ...rows.flatMap(({ job, km }) => (km === undefined ? [job] : []))];
}

/** The offers on a job that `viewerId` may see, oldest first: the poster every one, anyone else their own. */
export function offersFor(job: Job, offers: Offer[], viewerId: string): Offer[] {
  return offers
    .filter((offer) => viewerId === job.posterId || offer.runnerId === viewerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}
