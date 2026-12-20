import { nextActions, type Job } from '@oddjobs/contracts';
import type { Caller } from '../auth';
import { ApiError } from '../http';
import type { StoredJob } from '../store/store';
import { assignJob } from './assign';
import { refusal } from './refusal';

/** A claim that stores nothing: the caller already holds the job, or the claim is refused. */
export type Settled = { outcome: 'held' } | { outcome: 'refused'; error: ApiError };
/** What a claim comes to: the next state to store, or an answer that stores nothing. */
export type Claim = { outcome: 'assign'; next: StoredJob } | Settled;

const notOpen = (job: Job): Settled => ({ outcome: 'refused', error: refusal('JOB_NOT_OPEN', job) });

// Section 5.2 answers a claim from the runner who holds the job with 200. `nextActions` gives that runner no `claim`.
const holds = (job: Job, callerId: string) =>
  job.runnerId === callerId && (job.status === 'ASSIGNED' || job.status === 'PICKED_UP');

/**
 * The claim of section 5.2 on the job that was read. The poster gets OWN_JOB in every status,
 * because a 403 comes before a 409. `newCode` is called only when the job is assigned.
 */
export function claimJob(
  stored: StoredJob,
  caller: Pick<Caller, 'sub' | 'name'>,
  now: Date,
  newCode: () => string,
): Claim {
  const { job } = stored;
  if (caller.sub === job.posterId) return { outcome: 'refused', error: new ApiError('OWN_JOB') };
  if (holds(job, caller.sub)) return { outcome: 'held' };
  if (!nextActions(job, undefined, caller.sub, now).includes('claim')) return notOpen(job);
  const runner = { id: caller.sub, name: caller.name };
  return { outcome: 'assign', next: assignJob(stored, runner, job.listedPrice, now, newCode()) };
}

/** The answer to a claim whose write lost, from the job that is there now. The claim is not tried again. */
export function afterLostWrite(stored: StoredJob, callerId: string): Settled {
  return holds(stored.job, callerId) ? { outcome: 'held' } : notOpen(stored.job);
}
