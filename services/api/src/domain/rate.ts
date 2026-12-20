// A thumb after a DONE job. The poster rates the runner and the runner rates the poster, once each.
import type { Job, Thumb } from '@oddjobs/contracts';
import { ApiError } from '../http';
import type { StoredJob } from '../store/store';
import { refusal } from './refusal';

export type RateOutcome =
  /** Store `next` with the version that was read, and count `thumb` on the record of `subjectId`. */
  | { kind: 'rated'; next: StoredJob; subjectId: string }
  /** The same thumb again, as from a double tap: answer 200 and write nothing. */
  | { kind: 'repeat' };

/** Who rates whom on this job, or a refusal. */
export function decideRate(stored: StoredJob, callerId: string, thumb: Thumb, now: Date): RateOutcome {
  const { job } = stored;
  const side = callerId === job.posterId ? 'posterThumb' : callerId === job.runnerId ? 'runnerThumb' : undefined;
  if (side === undefined) throw new ApiError('FORBIDDEN');
  if (job.status !== 'DONE' || job.runnerId === undefined) throw refusal('BAD_STATE', job);

  const given = job[side];
  if (given === thumb) return { kind: 'repeat' };
  // A thumb is given once. A different one later is a change of mind that the record cannot take back.
  if (given !== undefined) throw refusal('BAD_STATE', job);

  const next: Job = { ...job, [side]: thumb, version: job.version + 1, updatedAt: now.toISOString() };
  return { kind: 'rated', next: { ...stored, job: next }, subjectId: side === 'posterThumb' ? job.runnerId : job.posterId };
}
