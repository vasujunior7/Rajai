import type { Job, Offer, PersonRecord, Point, Thumb } from '@oddjobs/contracts';

/**
 * A job as the table holds it: the whole job, with `handoffCode` and `dropExact` and without
 * `distanceKm`, the place it was posted with, and the wrong handoff codes since it was assigned.
 */
export interface StoredJob {
  job: Job;
  place?: Point;
  wrongTries: number;
  /** The job version at assignment, absent on older records and unassigned jobs. */
  assignmentVersion?: number;
}

/** What `GET /v1/jobs/mine` reads. The jobs are whole: the route passes each through `viewJob`. */
export interface Mine {
  /** Jobs the user posted, newest `createdAt` first. */
  posted: Job[];
  /** Jobs whose `runnerId` is the user, in any status, newest `updatedAt` first. */
  running: Job[];
  /** Every offer the user made, in any status, with its job, newest offer `createdAt` first. */
  offered: Array<{ job: Job; offer: Offer }>;
}

/** The most jobs in one page of the feed. */
export const FEED_PAGE_SIZE = 20;

/** `feedPage` was given a cursor that it did not issue. The feed route answers it with 400. */
export class BadCursor extends Error {
  constructor() {
    super('store: bad cursor');
    this.name = 'BadCursor';
  }
}

/**
 * A route reads the stored state, a pure function works out the next state, and one conditional
 * write stores it. The store keeps what it is given: the caller raises `version` by 1 in `next`.
 * Every value that goes in or comes out is a copy.
 */
export interface Store {
  /** A new job. An id that exists is a bug and throws. */
  createJob(stored: StoredJob): Promise<void>;
  /** A strongly consistent read. */
  getJob(jobId: string): Promise<StoredJob | undefined>;
  /** The job and every offer on it, strongly consistent. The offers are in the order of `runnerId`. */
  getJobWithOffers(jobId: string): Promise<{ stored: StoredJob; offers: Offer[] } | undefined>;
  getOffer(jobId: string, runnerId: string): Promise<Offer | undefined>;
  /**
   * One page of the open jobs of a board, newest `createdAt` first and at most `FEED_PAGE_SIZE`.
   * Expired jobs are still in it. `nextCursor` is absent on the last page. A cursor that this
   * store did not issue rejects with `BadCursor`. Read from an index, so it can trail a write by
   * a moment.
   */
  feedPage(campus: string, cursor?: string): Promise<{ jobs: StoredJob[]; nextCursor?: string }>;
  /** Index discovery can trail a write. Job records and membership are checked against current state. */
  mine(userId: string): Promise<Mine>;
  /** Replaces the job when the stored version is `expectVersion`. A job that is not there is a conflict. */
  writeJob(next: StoredJob, expectVersion: number): Promise<'ok' | 'conflict'>;
  /** A new offer, when the job is OPEN and this runner has none. A job that is not there is not open. */
  createOffer(offer: Offer): Promise<'ok' | 'exists' | 'job_not_open'>;
  /** Replaces the offer when its job is OPEN and the stored offer version is `expectVersion`. */
  writeOffer(next: Offer, expectVersion: number): Promise<'ok' | 'conflict' | 'job_not_open'>;
  /**
   * Both writes or neither: an accept, and a release that withdraws the accepted offer.
   * When both versions are old the answer is `job_conflict`.
   */
  writeJobAndOffer(
    nextJob: StoredJob,
    expectJobVersion: number,
    nextOffer: Offer,
    expectOfferVersion: number,
  ): Promise<'ok' | 'job_conflict' | 'offer_conflict'>;
  /**
   * Both writes or neither: the job with a new thumb on it, when the stored version is
   * `expectVersion`, and one more of that thumb on the record of `subjectId`.
   */
  rate(next: StoredJob, expectVersion: number, subjectId: string, thumb: Thumb): Promise<'ok' | 'conflict'>;
  /** The records of these people. A person with no thumb yet is not in the answer. */
  records(userIds: string[]): Promise<Record<string, PersonRecord>>;
  /** One more errand done on a board on a day, paid `price`. A count, not a rule: no condition. */
  countDone(campus: string, day: string, price: number): Promise<void>;
  /** What `countDone` added up for a board on a day. */
  today(campus: string, day: string): Promise<{ done: number; paid: number }>;
}
