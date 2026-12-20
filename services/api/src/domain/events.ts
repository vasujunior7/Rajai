// The log events of section 5.9 that the routes write. Each function copies the named fields and
// nothing else, so a line never holds a token, an email, a name, a code, job text or a place.
import type { ErrorCode, JobStatus } from '@oddjobs/contracts';
import type { Log } from '../log';

export type JobAction = 'post' | 'claim' | 'accept' | 'pickup' | 'handoff' | 'release' | 'cancel';
export type OfferMove = 'make' | 'counter' | 'accept' | 'decline' | 'withdraw';

export interface Transition {
  jobId: string;
  action: JobAction;
  /** `NONE` for a post. */
  from: JobStatus | 'NONE';
  to: JobStatus;
  /** The Cognito `sub` of the caller. */
  actorId: string;
}

export interface TransitionRefused {
  jobId: string;
  action: JobAction;
  actorId: string;
  reason: ErrorCode;
}

export interface OfferMoved {
  jobId: string;
  runnerId: string;
  move: OfferMove;
  /** The round of the offer after the move. */
  round: number;
}

export interface OfferMoveRefused {
  jobId: string;
  runnerId: string;
  move: OfferMove;
  /** The round of the stored offer. Absent when there is none. */
  round?: number;
  reason: ErrorCode;
}

export function logTransition(log: Log, t: Transition): void {
  log('job.transition', { jobId: t.jobId, action: t.action, from: t.from, to: t.to, actorId: t.actorId });
}

export function logTransitionRefused(log: Log, r: TransitionRefused): void {
  log('job.transition_refused', { jobId: r.jobId, action: r.action, actorId: r.actorId, reason: r.reason });
}

export function logOfferMove(log: Log, m: OfferMoved): void {
  log('offer.move', { jobId: m.jobId, runnerId: m.runnerId, move: m.move, round: m.round });
}

export function logOfferMoveRefused(log: Log, r: OfferMoveRefused): void {
  log('offer.move_refused', { jobId: r.jobId, runnerId: r.runnerId, move: r.move, round: r.round, reason: r.reason });
}

export function logPolicyBlocked(log: Log, b: { category: string }): void {
  log('policy.blocked', { category: b.category });
}
