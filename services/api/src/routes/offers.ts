// The five offer routes of section 5.4. Each reads the job and the offer, lets a function of
// `domain/offers` work out the next state, and stores it with one conditional write.
import { AcceptInput, CounterInput, Job, JobId, OfferInput, viewJob, type Offer, type Party } from '@oddjobs/contracts';
import type { RequestContext, RouteHandler, Routes } from '../app';
import type { RouteDeps } from '../deps';
import { logOfferMove, logOfferMoveRefused, logTransition, type OfferMoveRefused } from '../domain/events';
import { readInput } from '../domain/input';
import { acceptOffer, closeOffer, counterOffer, makeOffer, partyOf } from '../domain/offers';
import { refusal } from '../domain/refusal';
import { ApiError, json } from '../http';
import type { StoredJob } from '../store/store';

export type OfferRoutes = Pick<Routes, 'makeOffer' | 'counter' | 'accept' | 'decline' | 'withdraw'>;

/** Runs the checks and the write of a move, and logs the refusal that one of them throws. */
async function refusing<T>(ctx: RequestContext, seen: Omit<OfferMoveRefused, 'reason'>, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ApiError) logOfferMoveRefused(ctx.log, { ...seen, reason: err.code });
    throw err;
  }
}

/** Text in the path that is no job id names no job, and it is not read. */
function jobIdOf(ctx: RequestContext): string {
  const { jobId = '' } = ctx.params;
  if (!JobId.safeParse(jobId).success) throw new ApiError('NOT_FOUND');
  return jobId;
}

/** The caller as a party of the offer, and as `only` where one party owns the move. Anyone else gets 403. */
function partyOr403(job: Job, offer: Offer, callerId: string, only?: Party): Party {
  const party = partyOf(job, offer, callerId);
  if (party === undefined || (only !== undefined && party !== only)) throw new ApiError('FORBIDDEN');
  return party;
}

export function offerRoutes(deps: RouteDeps): OfferRoutes {
  const { store } = deps;

  /** The job with the caller's own offer on it. A job of another board does not exist for the caller. */
  async function readOwn(ctx: RequestContext): Promise<{ stored: StoredJob; mine: Offer | undefined }> {
    const jobId = jobIdOf(ctx);
    const [stored, mine] = await Promise.all([store.getJob(jobId), store.getOffer(jobId, ctx.caller.sub)]);
    if (!stored || stored.job.campus !== ctx.caller.campus) throw new ApiError('NOT_FOUND');
    return { stored, mine };
  }

  /** The job with the offer that the path names. */
  async function readThread(ctx: RequestContext): Promise<{ stored: StoredJob; offer: Offer }> {
    const jobId = jobIdOf(ctx);
    const { runnerId = '' } = ctx.params;
    const [stored, offer] = await Promise.all([store.getJob(jobId), store.getOffer(jobId, runnerId)]);
    if (!stored || stored.job.campus !== ctx.caller.campus || !offer) throw new ApiError('NOT_FOUND');
    return { stored, offer };
  }

  // A decline and a withdraw name no version. When a move of the other party lands first, the
  // close is decided again on the offer as it is now.
  const close =
    (move: 'decline' | 'withdraw', by: Party): RouteHandler =>
    async (ctx) => {
      for (;;) {
        const { stored, offer } = await readThread(ctx);
        const next = await refusing(ctx, { ...offer, move }, async () => {
          partyOr403(stored.job, offer, ctx.caller.sub, by);
          const updated = closeOffer(stored.job, offer, by, deps.now());
          const written = await store.writeOffer(updated, offer.version);
          if (written === 'job_not_open') throw refusal('OFFER_CLOSED', (await readThread(ctx)).offer);
          if (written === 'conflict') {
            ctx.log('offer.write_conflict', { jobId: offer.jobId, runnerId: offer.runnerId, move, expectVersion: offer.version });
            return undefined;
          }
          return updated;
        });
        if (!next) continue;
        logOfferMove(ctx.log, { ...next, move });
        return json(200, { offer: next });
      }
    };

  return {
    // When the store refuses the new offer, the state changed after the read, and the next pass
    // answers for the state that is there now.
    makeOffer: async (ctx) => {
      const runner = { id: ctx.caller.sub, name: ctx.caller.name };
      for (;;) {
        const { stored, mine } = await readOwn(ctx);
        const { job } = stored;
        const offer = await refusing(ctx, { jobId: job.jobId, runnerId: runner.id, move: 'make', round: mine?.round }, async () => {
          if (runner.id === job.posterId) throw new ApiError('OWN_JOB');
          return makeOffer(job, mine, runner, readInput(OfferInput, ctx.body), deps.now());
        });
        if ((await store.createOffer(offer)) === 'ok') {
          logOfferMove(ctx.log, { ...offer, move: 'make' });
          return json(201, { offer });
        }
      }
    },

    counter: async (ctx) => {
      const { stored, offer } = await readThread(ctx);
      return refusing(ctx, { ...offer, move: 'counter' }, async () => {
        const party = partyOr403(stored.job, offer, ctx.caller.sub);
        const next = counterOffer(stored.job, offer, party, readInput(CounterInput, ctx.body), deps.now());
        const written = await store.writeOffer(next, offer.version);
        if (written !== 'ok') {
          const current = (await readThread(ctx)).offer;
          // A concurrent acceptance can change both records. Report the stale offer version.
          const code = written === 'job_not_open' && current.version === offer.version ? 'OFFER_CLOSED' : 'OFFER_CHANGED';
          throw refusal(code, current);
        }
        logOfferMove(ctx.log, { ...next, move: 'counter' });
        return json(200, { offer: next });
      });
    },

    // Every write to an OPEN job takes it out of OPEN, so a job version that moved is JOB_NOT_OPEN.
    accept: async (ctx) => {
      const { stored, offer } = await readThread(ctx);
      return refusing(ctx, { ...offer, move: 'accept' }, async () => {
        const party = partyOr403(stored.job, offer, ctx.caller.sub);
        const next = acceptOffer(stored, offer, party, readInput(AcceptInput, ctx.body), deps.now(), deps.newCode());
        const written = await store.writeJobAndOffer(next.job, stored.job.version, next.offer, offer.version);
        if (written !== 'ok') {
          const now = await readThread(ctx);
          throw written === 'job_conflict' ? refusal('JOB_NOT_OPEN', now.stored.job) : refusal('OFFER_CHANGED', now.offer);
        }
        const { job } = next.job;
        logOfferMove(ctx.log, { ...next.offer, move: 'accept' });
        logTransition(ctx.log, { jobId: job.jobId, action: 'accept', from: stored.job.status, to: job.status, actorId: ctx.caller.sub });
        return json(200, { job: viewJob(Job.parse(job), ctx.caller.sub), offer: next.offer });
      });
    },

    decline: close('decline', 'POSTER'),
    withdraw: close('withdraw', 'RUNNER'),
  };
}
