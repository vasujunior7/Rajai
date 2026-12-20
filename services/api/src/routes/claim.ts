import { Job, JobId, viewJob } from '@oddjobs/contracts';
import type { Routes } from '../app';
import type { RouteDeps } from '../deps';
import { afterLostWrite, claimJob, type Settled } from '../domain/claim';
import { logTransition, logTransitionRefused } from '../domain/events';
import { ApiError, json } from '../http';
import type { StoredJob } from '../store/store';

export type ClaimRoutes = Pick<Routes, 'claim'>;

export function claimRoutes(deps: RouteDeps): ClaimRoutes {
  return {
    claim: async ({ caller, params, log }) => {
      const jobId = params.jobId ?? '';
      // Text that is no job id names no job, and it stays out of the log.
      if (!JobId.safeParse(jobId).success) throw new ApiError('NOT_FOUND');
      const event = { jobId, action: 'claim', actorId: caller.sub } as const;

      const refused = (error: ApiError) => {
        logTransitionRefused(log, { ...event, reason: error.code });
        return error;
      };
      const read = async (): Promise<StoredJob> => {
        const stored = await deps.store.getJob(jobId);
        if (stored?.job.campus !== caller.campus) throw refused(new ApiError('NOT_FOUND'));
        return stored;
      };
      const answer = (stored: StoredJob) => json(200, { job: viewJob(Job.parse(stored.job), caller.sub) });
      const settle = (claim: Settled, stored: StoredJob) => {
        if (claim.outcome === 'refused') throw refused(claim.error);
        // The caller holds the job already. Nothing moved, so `from` and `to` are the same status.
        logTransition(log, { ...event, from: stored.job.status, to: stored.job.status });
        return answer(stored);
      };

      const stored = await read();
      const claim = claimJob(stored, caller, deps.now(), deps.newCode);
      if (claim.outcome !== 'assign') return settle(claim, stored);

      if ((await deps.store.writeJob(claim.next, stored.job.version)) === 'conflict') {
        log('job.write_conflict', { ...event, expectVersion: stored.job.version });
        const there = await read();
        return settle(afterLostWrite(there, caller.sub), there);
      }
      logTransition(log, { ...event, from: stored.job.status, to: claim.next.job.status });
      return answer(claim.next);
    },
  };
}
