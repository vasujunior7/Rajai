// The last four rows of section 5.2: pickup, handoff, release and cancel. `nextActions` of the
// contract says whether the party may make the move now. The rules it does not cover are here:
// which party a move belongs to, the repeat of a handoff, the count of wrong codes, and what
// each move changes in the job.
import { HandoffInput, MAX_WRONG_CODES, nextActions, type Action, type Job, type JobStatus, type Offer } from '@oddjobs/contracts';
import { ApiError } from '../http';
import type { StoredJob } from '../store/store';
import { readInput } from './input';
import { refusal } from './refusal';

export type LifecycleAction = Extract<Action, 'pickup' | 'handoff' | 'release' | 'cancel'>;

export interface LifecycleRequest {
  action: LifecycleAction;
  /** The Cognito `sub` of the caller. */
  callerId: string;
  /** The body as it arrived. Only a handoff reads it. */
  body: unknown;
  now: Date;
}

export type LifecycleOutcome =
  /** Store `next` with the version that was read. `offer` goes into the same write. */
  | { kind: 'moved'; next: StoredJob; offer?: { next: Offer; expectVersion: number } }
  /** Store `next`, which counts the try, and then answer 422 BAD_CODE with `triesLeft`. */
  | { kind: 'wrong_code'; next: StoredJob; triesLeft: number }
  /** The right code from the runner who already closed the job: answer 200 and write nothing. */
  | { kind: 'repeat' };

function touch(job: Job, now: Date): Job {
  return { ...job, version: job.version + 1, updatedAt: now.toISOString() };
}

function moveTo(stored: StoredJob, status: JobStatus, now: Date): LifecycleOutcome {
  return { kind: 'moved', next: { ...stored, job: { ...touch(stored.job, now), status } } };
}

function handoff(stored: StoredJob, code: string, may: boolean, now: Date): LifecycleOutcome {
  const { job } = stored;
  if (job.status === 'DONE' && code === job.handoffCode) return { kind: 'repeat' };
  if (!may) throw refusal('BAD_STATE', job);
  if (stored.wrongTries >= MAX_WRONG_CODES) throw refusal('CODE_LOCKED', job, 0);
  if (code === job.handoffCode) return moveTo(stored, 'DONE', now);

  const wrongTries = stored.wrongTries + 1;
  return {
    kind: 'wrong_code',
    next: { ...stored, wrongTries, job: touch(job, now) },
    triesLeft: MAX_WRONG_CODES - wrongTries,
  };
}

/** The code and the wrong tries belong to one assignment, so a release clears both. */
function release(stored: StoredJob, offer: Offer | undefined, now: Date): LifecycleOutcome {
  const { job, assignmentVersion, ...unassigned } = stored;
  const { runnerId, runnerName, agreedPrice, handoffCode, ...open } = job;
  const next: StoredJob = { ...unassigned, wrongTries: 0, job: { ...touch(open, now), status: 'OPEN' } };
  if (offer?.status !== 'ACCEPTED') return { kind: 'moved', next };
  return {
    kind: 'moved',
    next,
    offer: {
      next: { ...offer, status: 'WITHDRAWN', version: offer.version + 1, updatedAt: now.toISOString() },
      expectVersion: offer.version,
    },
  };
}

/**
 * What a pickup, a handoff, a release or a cancel does to the job that was read. `offer` is the
 * caller's own offer on the job, when there is one. It changes neither argument.
 *
 * Throws the refusal, in the order 403, 400, 409, 423: FORBIDDEN for a caller who is not the party
 * of the move (the poster for a cancel, the runner for the rest), VALIDATION_FAILED for a handoff
 * code that is not four digits, BAD_STATE for a status that the row does not allow, and
 * CODE_LOCKED after five wrong codes.
 */
export function decideLifecycle(stored: StoredJob, offer: Offer | undefined, req: LifecycleRequest): LifecycleOutcome {
  const { job } = stored;
  const { action, callerId, now } = req;
  const party = action === 'cancel' ? job.posterId : job.runnerId;
  if (callerId !== party) throw new ApiError('FORBIDDEN');

  const may = nextActions(job, undefined, callerId, now).includes(action);
  if (action === 'handoff') return handoff(stored, readInput(HandoffInput, req.body).code, may, now);
  if (!may) throw refusal('BAD_STATE', job);

  if (action === 'release') return release(stored, offer, now);
  return moveTo(stored, action === 'pickup' ? 'PICKED_UP' : 'CANCELLED', now);
}
