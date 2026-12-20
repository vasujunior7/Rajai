import { canMove, isExpired } from '@oddjobs/contracts';
import type { StoredJob } from '../store/store';
import { refusal } from './refusal';

/**
 * What a claim and an accept share: the job assigned to `runner` at `agreedPrice`, with a new
 * handoff code and no wrong tries. Throws JOB_NOT_OPEN for a job that is not OPEN or has expired.
 * The caller stores the result with `open.job.version` as the expected version.
 */
export function assignJob(
  open: StoredJob,
  runner: { id: string; name: string },
  agreedPrice: number,
  now: Date,
  code: string,
): StoredJob {
  const { job } = open;
  if (!canMove(job.status, 'ASSIGNED') || isExpired(job, now)) throw refusal('JOB_NOT_OPEN', job);
  const version = job.version + 1;
  return {
    ...open,
    wrongTries: 0,
    assignmentVersion: version,
    job: {
      ...job,
      status: 'ASSIGNED',
      runnerId: runner.id,
      runnerName: runner.name,
      agreedPrice,
      handoffCode: code,
      version,
      updatedAt: now.toISOString(),
    },
  };
}
