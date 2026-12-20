import { Job, JobId, RateInput, viewJob } from '@oddjobs/contracts';
import type { Routes } from '../app';
import type { RouteDeps } from '../deps';
import { readInput } from '../domain/input';
import { decideRate } from '../domain/rate';
import { ApiError, json } from '../http';

export type RateRoutes = Pick<Routes, 'rate'>;

// Two people can rate one job, so a write meets at most one other write.
const MAX_READS = 4;

export function rateRoutes(deps: RouteDeps): RateRoutes {
  return {
    rate: async (ctx) => {
      const jobId = ctx.params.jobId ?? '';
      if (!JobId.safeParse(jobId).success) throw new ApiError('NOT_FOUND');
      const { thumb } = readInput(RateInput, ctx.body);
      const actorId = ctx.caller.sub;

      for (let attempt = 1; attempt <= MAX_READS; attempt++) {
        const stored = await deps.store.getJob(jobId);
        if (stored?.job.campus !== ctx.caller.campus) throw new ApiError('NOT_FOUND');
        let outcome;
        try {
          outcome = decideRate(stored, actorId, thumb, deps.now());
        } catch (err) {
          if (err instanceof ApiError) ctx.log('job.rate_refused', { jobId, actorId, reason: err.code });
          throw err;
        }
        if (outcome.kind === 'repeat') return json(200, { job: viewJob(Job.parse(stored.job), actorId) });
        if ((await deps.store.rate(outcome.next, stored.job.version, outcome.subjectId, thumb)) !== 'ok') {
          ctx.log('job.write_conflict', { jobId, action: 'rate', actorId, expectVersion: stored.job.version, attempt });
          continue;
        }
        // The thumb is not logged: it is an opinion of one person about another.
        ctx.log('job.rated', { jobId, actorId });
        return json(200, { job: viewJob(Job.parse(outcome.next.job), actorId) });
      }
      throw new Error('rate: the write conflicted on every read');
    },
  };
}
