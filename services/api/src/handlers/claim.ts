// POST /v1/jobs/{jobId}/claim. One conditional update decides the race: of any number of
// claims that reach the table together, only the first can find the job OPEN.
import { nextActions, viewJob, type Job } from '@oddjobs/contracts';
import type { Routes } from '../app';
import { json } from '../http';
import { jobPk, META, runningSk, userPk } from '../keys';
import type { Services } from '../services';
import { toJob } from '../store';
import { currentOf, logMoved, refuse } from '../transition';
import { jobFor } from './jobs';

/** True when the caller already holds the job, so a repeated claim is the same success. */
export const holds = (job: Job, me: string) =>
  job.runnerId === me && (job.status === 'ASSIGNED' || job.status === 'PICKED_UP');

/**
 * The SET and REMOVE clauses that assign a runner: a new handoff code, a fresh count of wrong
 * tries, the runner's GSI3 entry, and no GSI1 entry, so the job leaves the feed.
 * `price` is an update operand, such as `listedPrice` or `:price`.
 */
export function assignClauses(price: string): string {
  return (
    'SET #status = :assigned, runnerId = :runner, runnerName = :runnerName, agreedPrice = ' +
    price +
    ', handoffCode = :code, wrongTries = :zero, version = version + :one, updatedAt = :at,' +
    ' GSI3PK = :runnerPk, GSI3SK = :runningSk REMOVE GSI1PK, GSI1SK'
  );
}

export function assignValues(jobId: string, runner: { id: string; name: string }, code: string, at: string) {
  return {
    ':assigned': 'ASSIGNED',
    ':runner': runner.id,
    ':runnerName': runner.name,
    ':code': code,
    ':zero': 0,
    ':one': 1,
    ':at': at,
    ':runnerPk': userPk(runner.id),
    ':runningSk': runningSk(at, jobId),
  };
}

export function claimRoutes(s: Services): Routes {
  return {
    async claim(ctx) {
      const jobId = ctx.params.jobId ?? '';
      const me = ctx.caller.sub;
      const now = s.now();
      const job = jobFor(ctx, await s.store.getJob(jobId));

      if (holds(job, me)) return json(200, { job: viewJob(job, me) });
      if (job.posterId === me) throw refuse(ctx, jobId, 'claim', 'OWN_JOB');
      if (!nextActions(job, undefined, me, now).includes('claim')) {
        throw refuse(ctx, jobId, 'claim', 'JOB_NOT_OPEN', currentOf(job));
      }

      const at = now.toISOString();
      const written = await s.store.updateIf(
        { PK: jobPk(jobId), SK: META },
        {
          update: assignClauses('listedPrice'),
          condition: '#status = :open AND deadline > :now AND posterId <> :runner',
          names: { '#status': 'status' },
          values: { ...assignValues(jobId, { id: me, name: ctx.caller.name }, s.newCode(), at), ':open': 'OPEN', ':now': at },
        },
      );

      if (!written) {
        // Lost the race, or a double tap whose other half won. Read the job again to tell which.
        const latest = jobFor(ctx, await s.store.getJob(jobId));
        if (holds(latest, me)) return json(200, { job: viewJob(latest, me) });
        throw refuse(ctx, jobId, 'claim', 'JOB_NOT_OPEN', currentOf(latest));
      }

      const claimed = toJob(written);
      logMoved(ctx, jobId, 'claim', 'OPEN', 'ASSIGNED');
      return json(200, { job: viewJob(claimed, me) });
    },
  };
}
