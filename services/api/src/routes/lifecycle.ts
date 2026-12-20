import { Job, JobId, viewJob } from '@oddjobs/contracts';
import type { RequestContext, RouteHandler, Routes } from '../app';
import type { RouteDeps } from '../deps';
import { logTransition, logTransitionRefused } from '../domain/events';
import { decideLifecycle, type LifecycleAction, type LifecycleOutcome } from '../domain/lifecycle';
import { istDay } from '../domain/day';
import { refusal } from '../domain/refusal';
import { ApiError, json, type HttpResponse } from '../http';
import type { Store } from '../store/store';

export type LifecycleRoutes = Pick<Routes, 'pickup' | 'handoff' | 'release' | 'cancel'>;

// A handoff meets at most five wrong tries, a pickup and a cancel on its way, so a request that
// still conflicts after this many reads points at a fault and not at a busy job.
const MAX_READS = 8;

/** The job as the caller may see it, after it went through the schema. */
const answer = (job: Job, viewerId: string): HttpResponse => json(200, { job: viewJob(Job.parse(job), viewerId) });

type Written = Exclude<LifecycleOutcome, { kind: 'repeat' }>;

/** One conditional write on the version that was read: the job, or the job and the offer together. */
function write(store: Store, outcome: Written, readVersion: number): Promise<'ok' | 'conflict' | 'job_conflict' | 'offer_conflict'> {
  if (outcome.kind === 'moved' && outcome.offer) {
    return store.writeJobAndOffer(outcome.next, readVersion, outcome.offer.next, outcome.offer.expectVersion);
  }
  return store.writeJob(outcome.next, readVersion);
}

/**
 * Adds a closed job to today's count of its board. The handoff is already written, so a count
 * that fails is logged and the person still gets their answer.
 */
async function countDone(deps: RouteDeps, ctx: RequestContext, job: Job): Promise<void> {
  try {
    await deps.store.countDone(job.campus, istDay(deps.now()), job.agreedPrice ?? 0);
  } catch (err) {
    ctx.log('board.count_failed', { jobId: job.jobId, errorName: err instanceof Error ? err.name : 'unknown' });
  }
}

async function run(deps: RouteDeps, action: LifecycleAction, ctx: RequestContext): Promise<HttpResponse> {
  const { store } = deps;
  const actorId = ctx.caller.sub;
  const jobId = ctx.params.jobId ?? '';
  // Text that is no job id names no job, and it stays out of the log.
  if (!JobId.safeParse(jobId).success) throw new ApiError('NOT_FOUND');
  const refused = (err: ApiError): ApiError => {
    logTransitionRefused(ctx.log, { jobId, action, actorId, reason: err.code });
    return err;
  };

  let assignmentVersion: number | undefined;
  for (let attempt = 1; attempt <= MAX_READS; attempt++) {
    const stored = await store.getJob(jobId);
    if (stored?.job.campus !== ctx.caller.campus) throw refused(new ApiError('NOT_FOUND'));
    const { job } = stored;
    if (attempt === 1) assignmentVersion = stored.assignmentVersion;
    if (action !== 'cancel' && job.runnerId === actorId && stored.assignmentVersion !== assignmentVersion) {
      throw refused(refusal('BAD_STATE', job));
    }
    const offer = action === 'release' ? await store.getOffer(jobId, actorId) : undefined;

    let outcome: LifecycleOutcome;
    try {
      outcome = decideLifecycle(stored, offer, { action, callerId: actorId, body: ctx.body, now: deps.now() });
    } catch (err) {
      throw err instanceof ApiError ? refused(err) : err;
    }

    if (outcome.kind === 'repeat') {
      // Nothing moved, so `from` and `to` are the same status, as for the claim's repeat.
      logTransition(ctx.log, { jobId, action, from: job.status, to: job.status, actorId });
      return answer(job, actorId);
    }
    if ((await write(store, outcome, job.version)) !== 'ok') {
      ctx.log('job.write_conflict', { jobId, action, actorId, expectVersion: job.version, attempt });
      continue;
    }
    if (outcome.kind === 'wrong_code') throw refused(refusal('BAD_CODE', outcome.next.job, outcome.triesLeft));

    logTransition(ctx.log, { jobId, action, from: job.status, to: outcome.next.job.status, actorId });
    if (outcome.next.job.status === 'DONE') await countDone(deps, ctx, outcome.next.job);
    return answer(outcome.next.job, actorId);
  }
  throw new Error('lifecycle: the write conflicted on every read');
}

export function lifecycleRoutes(deps: RouteDeps): LifecycleRoutes {
  const route =
    (action: LifecycleAction): RouteHandler =>
    (ctx) =>
      run(deps, action, ctx);
  return { pickup: route('pickup'), handoff: route('handoff'), release: route('release'), cancel: route('cancel') };
}
