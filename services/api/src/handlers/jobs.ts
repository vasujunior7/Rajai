// POST /v1/jobs, GET /v1/jobs, GET /v1/jobs/mine and GET /v1/jobs/{jobId}.
import { CreateJobInput, deadlineProblem, isExpired, viewJob, type Job } from '@oddjobs/contracts';
import type { RequestContext, Routes } from '../app';
import { ApiError, json } from '../http';
import {
  decodeCursor,
  encodeCursor,
  feedSk,
  jobPk,
  META,
  openPk,
  postedSk,
  userPk,
} from '../keys';
import type { Services } from '../services';
import { isJobItem, isOfferItem, toJob, toOffer, type Item } from '../store';
import { validate } from '../validate';

const FEED_PAGE = 50;
const MINE_LIMIT = 50;
/** A deadline is at most 24 hours after posting, so nothing older than this can still be open. */
const MAX_OPEN_MS = 24 * 60 * 60_000;

const BLOCKED_WHAT: Record<string, string> = {
  TOBACCO: 'tobacco',
  ALCOHOL: 'alcohol',
  VAPE: 'vapes',
  DRUGS: 'drugs',
  WEAPONS: 'weapons',
  PROXY: 'proxy attendance',
};

/** The job a caller may read, or 404 when it does not exist or belongs to another campus. */
export function jobFor(ctx: RequestContext, item: Item | undefined): Job {
  if (!item) throw new ApiError('NOT_FOUND');
  const job = toJob(item);
  if (job.campus !== ctx.caller.campus) throw new ApiError('NOT_FOUND');
  return job;
}

export function jobRoutes(s: Services): Routes {
  return {
    async postJob(ctx) {
      const input = validate(CreateJobInput, ctx.body);
      const now = s.now();
      const problem = deadlineProblem(input.deadline, now);
      if (problem) throw new ApiError('VALIDATION_FAILED', { fields: { deadline: problem } });

      const verdict = s.checkPolicy([input.title, input.details, input.pickup].join('\n'));
      if (!verdict.allowed) {
        ctx.log('policy.blocked', { category: verdict.category });
        const what = BLOCKED_WHAT[verdict.category] ?? 'an item we do not allow';
        throw new ApiError('ITEM_BLOCKED', { message: `We can't post jobs for ${what}.` });
      }

      const jobId = s.newId();
      const at = now.toISOString();
      const job: Job = {
        jobId,
        campus: ctx.caller.campus,
        kind: input.kind,
        title: input.title,
        details: input.details,
        pickup: input.pickup,
        dropArea: input.dropArea,
        ...(input.dropExact ? { dropExact: input.dropExact } : {}),
        listedPrice: input.listedPrice,
        deadline: new Date(input.deadline).toISOString(),
        status: 'OPEN',
        posterId: ctx.caller.sub,
        posterName: ctx.caller.name,
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      await s.store.putNew({
        PK: jobPk(jobId),
        SK: META,
        GSI1PK: openPk(job.campus),
        GSI1SK: feedSk(at, jobId),
        GSI2PK: userPk(job.posterId),
        GSI2SK: postedSk(at, jobId),
        wrongTries: 0,
        ...job,
      });
      ctx.log('job.transition', { jobId, action: 'post', from: null, to: 'OPEN', actorId: ctx.caller.sub });
      return json(201, { job: viewJob(job, ctx.caller.sub) });
    },

    async feed(ctx) {
      const now = s.now();
      const cursor = ctx.query.cursor;
      const { items, lastKey } = await s.store.queryIndex('GSI1', openPk(ctx.caller.campus), {
        limit: FEED_PAGE,
        skAbove: new Date(now.getTime() - MAX_OPEN_MS).toISOString(),
        ...(cursor ? { startKey: decodeCursor(cursor, ctx.caller.campus) } : {}),
      });
      const jobs = items
        .map(toJob)
        .filter((job) => job.status === 'OPEN' && !isExpired(job, now))
        .map((job) => viewJob(job, ctx.caller.sub));
      return json(200, { jobs, nextCursor: lastKey ? encodeCursor(lastKey) : null });
    },

    async mine(ctx) {
      const me = ctx.caller.sub;
      const [mineItems, runningItems] = await Promise.all([
        s.store.queryIndex('GSI2', userPk(me), { limit: MINE_LIMIT * 2 }),
        s.store.queryIndex('GSI3', userPk(me), { limit: MINE_LIMIT }),
      ]);
      const posted = mineItems.items.filter(isJobItem).slice(0, MINE_LIMIT).map(toJob);
      const offers = mineItems.items.filter(isOfferItem).slice(0, MINE_LIMIT).map(toOffer);
      const offerJobs = new Map(
        (await s.store.getJobs(offers.map((o) => o.jobId))).map(toJob).map((job) => [job.jobId, job]),
      );
      return json(200, {
        posted: posted.map((job) => viewJob(job, me)),
        running: runningItems.items.map(toJob).map((job) => viewJob(job, me)),
        offered: offers.flatMap((offer) => {
          const job = offerJobs.get(offer.jobId);
          return job ? [{ job: viewJob(job, me), offer }] : [];
        }),
      });
    },

    async getJob(ctx) {
      const jobId = ctx.params.jobId ?? '';
      const { job: item, offers } = await s.store.getJobAndOffers(jobId);
      const job = jobFor(ctx, item);
      const me = ctx.caller.sub;
      const visible = offers.map(toOffer).filter((offer) => me === job.posterId || offer.runnerId === me);
      return json(200, { job: viewJob(job, me), offers: visible });
    },
  };
}
