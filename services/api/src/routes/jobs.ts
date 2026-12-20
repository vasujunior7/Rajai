import { CreateJobInput, deadlineProblem, isExpired } from '@oddjobs/contracts';
import type { Routes } from '../app';
import type { RouteDeps } from '../deps';
import { logPolicyBlocked, logTransition } from '../domain/events';
import { readInput } from '../domain/input';
import { BLOCKED_MESSAGE, blockedCategory, callerPlace, feedJobs, newJob, offersFor, viewOf } from '../domain/jobs';
import { istDay } from '../domain/day';
import { ApiError, json } from '../http';
import { BadCursor } from '../store/store';

export type JobRoutes = Pick<Routes, 'postJob' | 'feed' | 'mine' | 'getJob' | 'today'>;

export function jobRoutes(deps: RouteDeps): JobRoutes {
  return {
    postJob: async (ctx) => {
      const input = readInput(CreateJobInput, ctx.body);
      const now = deps.now();
      const late = deadlineProblem(input.deadline, now);
      if (late !== undefined) throw new ApiError('VALIDATION_FAILED', { fields: { deadline: late } });

      const category = blockedCategory(input);
      if (category !== undefined) {
        logPolicyBlocked(ctx.log, { category });
        throw new ApiError('ITEM_BLOCKED', { message: BLOCKED_MESSAGE[category] });
      }

      const stored = newJob(input, ctx.caller, now, deps.newJobId());
      await deps.store.createJob(stored);
      logTransition(ctx.log, {
        jobId: stored.job.jobId,
        action: 'post',
        from: 'NONE',
        to: 'OPEN',
        actorId: ctx.caller.sub,
      });
      return json(201, { job: viewOf(stored.job, ctx.caller.sub) });
    },

    feed: async (ctx) => {
      const from = callerPlace(ctx.query);
      // An empty `cursor=` is the first page.
      const page = await deps.store.feedPage(ctx.caller.campus, ctx.query.cursor || undefined).catch((err: unknown) => {
        if (err instanceof BadCursor) throw new ApiError('VALIDATION_FAILED', { fields: { cursor: 'Not a cursor of this feed' } });
        throw err;
      });
      const jobs = feedJobs(page.jobs, ctx.caller.sub, deps.now(), from);
      ctx.log('feed.page', { read: page.jobs.length, shown: jobs.length, more: page.nextCursor !== undefined });
      return json(200, { jobs, nextCursor: page.nextCursor ?? null });
    },

    mine: async (ctx) => {
      const me = ctx.caller.sub;
      // A job of another board does not exist for the caller, on this route too.
      const onMyBoard = (job: { campus: string }) => job.campus === ctx.caller.campus;
      const mine = await deps.store.mine(me);
      const posted = mine.posted.filter(onMyBoard);
      // How many offers on each open posted job wait for the poster to answer.
      const now = deps.now();
      const counts = await Promise.all(
        posted
          .filter((job) => job.status === 'OPEN' && !isExpired(job, now))
          .map(async (job) => {
            const found = await deps.store.getJobWithOffers(job.jobId);
            const pending = (found?.offers ?? []).filter((o) => o.status === 'PENDING' && o.lastProposedBy === 'RUNNER');
            return [job.jobId, pending.length] as const;
          }),
      );
      const waiting = Object.fromEntries(counts.filter(([, n]) => n > 0));
      return json(200, {
        posted: posted.map((job) => viewOf(job, me)),
        running: mine.running.filter(onMyBoard).map((job) => viewOf(job, me)),
        offered: mine.offered.filter(({ job }) => onMyBoard(job)).map(({ job, offer }) => ({ job: viewOf(job, me), offer })),
        ...(Object.keys(waiting).length > 0 ? { waiting } : {}),
      });
    },

    today: async (ctx) => {
      const day = istDay(deps.now());
      const { done, paid } = await deps.store.today(ctx.caller.campus, day);
      return json(200, { day, done, paid });
    },

    getJob: async (ctx) => {
      const found = await deps.store.getJobWithOffers(ctx.params.jobId ?? '');
      if (!found || found.stored.job.campus !== ctx.caller.campus) throw new ApiError('NOT_FOUND');
      const { job } = found.stored;
      const me = ctx.caller.sub;
      const offers = offersFor(job, found.offers, me);
      // The thumbs of everyone this answer names, so a poster can weigh an offer and a runner a poster.
      const named = [job.posterId, ...(job.runnerId === undefined ? [] : [job.runnerId]), ...offers.map((offer) => offer.runnerId)];
      const records = await deps.store.records(named);
      return json(200, { job: viewOf(job, me), offers, ...(Object.keys(records).length > 0 ? { records } : {}) });
    },
  };
}
