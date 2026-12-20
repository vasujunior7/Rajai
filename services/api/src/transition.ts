// The log lines of section 5.9 for job transitions, and the refusal they pair with.
import type { ErrorCode, Job, JobStatus } from '@oddjobs/contracts';
import type { RequestContext } from './app';
import { ApiError } from './http';

export type JobAction = 'post' | 'claim' | 'accept' | 'pickup' | 'handoff' | 'release' | 'cancel';

export const currentOf = (job: Pick<Job, 'status' | 'version'>) => ({ status: job.status, version: job.version });

export function logMoved(ctx: RequestContext, jobId: string, action: JobAction, from: JobStatus | null, to: JobStatus): void {
  ctx.log('job.transition', { jobId, action, from, to, actorId: ctx.caller.sub });
}

/** Logs job.transition_refused and returns the error to throw. */
export function refuse(
  ctx: RequestContext,
  jobId: string,
  action: JobAction,
  code: ErrorCode,
  current?: Record<string, unknown>,
): ApiError {
  ctx.log('job.transition_refused', { jobId, action, actorId: ctx.caller.sub, reason: code });
  return new ApiError(code, current ? { current } : {});
}
