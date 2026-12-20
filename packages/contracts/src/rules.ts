// Section 5.2, 5.3 and 5.7 of docs/PLAN.md. The API uses nextActions to authorise a request
// and the web app uses it to decide which buttons to show.
import { MAX_ROUND, type Job, type JobStatus, type Offer, type Point } from './schemas';

export const JOB_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = Object.freeze({
  OPEN: Object.freeze(['ASSIGNED', 'CANCELLED'] as const),
  ASSIGNED: Object.freeze(['PICKED_UP', 'DONE', 'OPEN', 'CANCELLED'] as const),
  PICKED_UP: Object.freeze(['DONE'] as const),
  DONE: Object.freeze([] as const),
  CANCELLED: Object.freeze([] as const),
});

export function canMove(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

/** A job is expired when it is OPEN and its deadline has passed. Computed on read, never stored. */
export function isExpired(job: Pick<Job, 'status' | 'deadline'>, now: Date): boolean {
  return job.status === 'OPEN' && Date.parse(job.deadline) <= now.getTime();
}

/** Strips handoffCode for everyone but the poster, and dropExact for everyone but the poster and the runner. */
export function viewJob(job: Job, viewerId: string): Job {
  const { handoffCode, dropExact, ...rest } = job;
  const isPoster = viewerId === job.posterId;
  const isRunner = job.runnerId !== undefined && viewerId === job.runnerId;
  return {
    ...rest,
    ...(isPoster && handoffCode !== undefined ? { handoffCode } : {}),
    ...((isPoster || isRunner) && dropExact !== undefined ? { dropExact } : {}),
  };
}

export type Action =
  | 'claim'
  | 'offer'
  | 'counter'
  | 'accept'
  | 'decline'
  | 'withdraw'
  | 'pickup'
  | 'handoff'
  | 'release'
  | 'cancel';

/**
 * What the viewer may do next. `offer` is the offer in question: for the poster, any one runner's
 * offer on this job; for anyone else, their own offer, or undefined if they have none.
 */
export function nextActions(job: Job, offer: Offer | undefined, viewerId: string, now: Date): Action[] {
  const live = job.status === 'OPEN' && !isExpired(job, now);
  const pending = offer !== undefined && offer.jobId === job.jobId && offer.status === 'PENDING' && live;

  if (viewerId === job.posterId) {
    const actions: Action[] = [];
    if (job.status === 'OPEN' || job.status === 'ASSIGNED') actions.push('cancel');
    if (!pending) return actions;
    actions.push('decline');
    if (offer.lastProposedBy === 'RUNNER') {
      actions.push('accept');
      if (offer.round < MAX_ROUND) actions.push('counter');
    }
    return actions;
  }

  if (job.runnerId !== undefined && viewerId === job.runnerId) {
    if (job.status === 'ASSIGNED') return ['pickup', 'handoff', 'release'];
    if (job.status === 'PICKED_UP') return ['handoff'];
    return [];
  }

  if (!live) return [];
  const mine = offer !== undefined && offer.runnerId === viewerId ? offer : undefined;
  const actions: Action[] = ['claim'];
  if (mine === undefined) {
    actions.push('offer');
  } else if (pending) {
    actions.push('withdraw');
    if (mine.lastProposedBy === 'POSTER') {
      actions.push('accept');
      if (mine.round < MAX_ROUND) actions.push('counter');
    }
  }
  return actions;
}

export const OPEN_BOARD = 'open';

/**
 * The board of a caller, by the table of section 5.1. `emailDomain` is the lower-cased text after
 * the last `@`, and `listed` holds lower-cased domains.
 */
export function resolveBoard(
  emailDomain: string,
  emailVerified: boolean,
  listed: readonly string[],
  smokeDomain: string,
): string {
  if (emailDomain === smokeDomain) return emailDomain;
  if (emailVerified && listed.includes(emailDomain)) return emailDomain;
  return OPEN_BOARD;
}

export const FEED_RADIUS_KM = 4;

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The great-circle distance in kilometres, by the haversine formula. Not rounded. */
export function distanceKm(a: Point, b: Point): number {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

const MIN_AHEAD_MS = 10 * 60_000;
const MAX_AHEAD_MS = 24 * 60 * 60_000;

/** Why a deadline is not allowed, or undefined if it is 10 minutes to 24 hours ahead of now. */
export function deadlineProblem(deadline: string, now: Date): string | undefined {
  const t = Date.parse(deadline);
  if (Number.isNaN(t)) return 'Not a valid time';
  const ahead = t - now.getTime();
  if (ahead < MIN_AHEAD_MS) return 'Must be at least 10 minutes from now';
  if (ahead > MAX_AHEAD_MS) return 'Must be within 24 hours';
  return undefined;
}
