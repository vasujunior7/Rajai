// The offer routes of docs/PLAN.md section 5.4, under the rules of section 5.3.
import {
  AcceptInput,
  CounterInput,
  isExpired,
  OfferInput,
  viewJob,
  type Job,
  type Offer,
  type OfferStatus,
  type Party,
} from '@oddjobs/contracts';
import { created, ok, param, parseBody, Refusal, type Ctx, type Result } from './http';
import { jobCurrent, jobOr404, may, moveJob } from './jobs';
import { offerKey } from './state';

const offerCurrent = (offer: Offer) => ({ status: offer.status, version: offer.version });
const isLive = (ctx: Ctx, job: Job) => job.status === 'OPEN' && !isExpired(job, ctx.now);

function writeOffer(ctx: Ctx, offer: Offer, change: Partial<Offer>): Offer {
  const next: Offer = { ...offer, ...change, version: offer.version + 1, updatedAt: ctx.now.toISOString() };
  ctx.state.offers.set(offerKey(offer.jobId, offer.runnerId), next);
  if (next.status !== offer.status) {
    ctx.events.push({ event: 'offer.moved', jobId: offer.jobId, from: offer.status, to: next.status });
  }
  return next;
}

export function makeOffer(ctx: Ctx): Result {
  const job = jobOr404(ctx);
  const me = ctx.caller.sub;
  if (me === job.posterId) throw new Refusal('OWN_JOB');
  const { price, note } = parseBody(ctx, OfferInput);

  const mine = ctx.state.offers.get(offerKey(job.jobId, me));
  if (!may(ctx, job, mine, 'offer')) {
    // With no offer of their own the caller could make one, so the job is live and the offer is in the way.
    throw mine !== undefined && may(ctx, job, undefined, 'offer')
      ? new Refusal('OFFER_EXISTS', { current: offerCurrent(mine) })
      : new Refusal('JOB_NOT_OPEN', { current: jobCurrent(job) });
  }

  const at = ctx.now.toISOString();
  const offer: Offer = {
    jobId: job.jobId,
    runnerId: me,
    runnerName: ctx.caller.name,
    price,
    lastProposedBy: 'RUNNER',
    round: 1,
    status: 'PENDING',
    history: [{ by: 'RUNNER', price, note, at }],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  ctx.state.offers.set(offerKey(job.jobId, me), offer);
  ctx.events.push({ event: 'offer.made', jobId: job.jobId, round: 1 });
  return created({ offer });
}

/** The job, the offer and which of its two parties is calling. A third person gets 403 `FORBIDDEN`. */
function thread(ctx: Ctx): { job: Job; offer: Offer; party: Party } {
  const job = jobOr404(ctx);
  const offer = ctx.state.offers.get(offerKey(job.jobId, param(ctx, 'runnerId')));
  if (offer === undefined) throw new Refusal('NOT_FOUND');
  if (ctx.caller.sub === job.posterId) return { job, offer, party: 'POSTER' };
  if (ctx.caller.sub === offer.runnerId) return { job, offer, party: 'RUNNER' };
  throw new Refusal('FORBIDDEN');
}

export function counter(ctx: Ctx): Result {
  const { job, offer, party } = thread(ctx);
  const { price, note, version } = parseBody(ctx, CounterInput);
  // When a job leaves OPEN, its pending offers are closed without a write (section 5.3).
  if (offer.status !== 'PENDING' || !isLive(ctx, job)) throw new Refusal('OFFER_CLOSED', { current: offerCurrent(offer) });
  if (version !== offer.version) throw new Refusal('OFFER_CHANGED', { current: offerCurrent(offer) });
  if (!may(ctx, job, offer, 'counter')) {
    throw new Refusal(offer.lastProposedBy === party ? 'NOT_YOUR_TURN' : 'ROUND_LIMIT', { current: offerCurrent(offer) });
  }

  const next = writeOffer(ctx, offer, {
    price,
    lastProposedBy: party,
    round: offer.round + 1,
    history: [...offer.history, { by: party, price, note, at: ctx.now.toISOString() }],
  });
  ctx.events.push({ event: 'offer.countered', jobId: job.jobId, round: next.round });
  return ok({ offer: next });
}

export function accept(ctx: Ctx): Result {
  const { job, offer } = thread(ctx);
  const { version } = parseBody(ctx, AcceptInput);
  if (!isLive(ctx, job)) throw new Refusal('JOB_NOT_OPEN', { current: jobCurrent(job) });
  if (offer.status !== 'PENDING') throw new Refusal('OFFER_CLOSED', { current: offerCurrent(offer) });
  if (version !== offer.version) throw new Refusal('OFFER_CHANGED', { current: offerCurrent(offer) });
  if (!may(ctx, job, offer, 'accept')) throw new Refusal('NOT_YOUR_TURN', { current: offerCurrent(offer) });

  const nextJob = moveJob(ctx, job, 'ASSIGNED', (open) => ({
    ...open,
    runnerId: offer.runnerId,
    runnerName: offer.runnerName,
    agreedPrice: offer.price,
  }));
  const nextOffer = writeOffer(ctx, offer, { status: 'ACCEPTED' });
  return ok({ job: viewJob(nextJob, ctx.caller.sub), offer: nextOffer });
}

function close(ctx: Ctx, by: Party, to: OfferStatus): Result {
  const { job, offer, party } = thread(ctx);
  if (party !== by) throw new Refusal('FORBIDDEN');
  // Section 5.3 lets the poster decline any PENDING offer. `nextActions` lists `decline` only on the
  // poster's turn, so the table decides here and not the function.
  if (offer.status !== 'PENDING' || !isLive(ctx, job)) throw new Refusal('OFFER_CLOSED', { current: offerCurrent(offer) });
  return ok({ offer: writeOffer(ctx, offer, { status: to }) });
}

export const decline = (ctx: Ctx) => close(ctx, 'POSTER', 'DECLINED');
export const withdraw = (ctx: Ctx) => close(ctx, 'RUNNER', 'WITHDRAWN');
