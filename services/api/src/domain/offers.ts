// The offer moves of section 5.3. The state that was read, the party, the body and the clock go
// in, and the next state comes out, or the refusal of section 5.4. `nextActions` of the package
// decides whether a party may move. It gives no reason, so the code of each refusal and the check
// of the `version` that a request names are written here.
import {
  nextActions,
  type AcceptInput,
  type Action,
  type CounterInput,
  type Job,
  type Offer,
  type OfferInput,
  type Party,
} from '@oddjobs/contracts';
import type { StoredJob } from '../store/store';
import { assignJob } from './assign';
import { refusal } from './refusal';

/** Which party of the offer the caller is. A third person is neither. */
export function partyOf(job: Job, offer: Offer, callerId: string): Party | undefined {
  if (callerId === job.posterId) return 'POSTER';
  if (callerId === offer.runnerId) return 'RUNNER';
  return undefined;
}

function may(job: Job, offer: Offer, party: Party, now: Date, action: Action): boolean {
  const viewerId = party === 'POSTER' ? job.posterId : offer.runnerId;
  return nextActions(job, offer, viewerId, now).includes(action);
}

const CLOSING = { POSTER: 'decline', RUNNER: 'withdraw' } as const;
const CLOSED = { POSTER: 'DECLINED', RUNNER: 'WITHDRAWN' } as const;

/**
 * An offer takes moves while it is PENDING on a job that is OPEN and not expired, which is when
 * its party may close it. A job that left OPEN closes its offers without a write.
 */
const takesMoves = (job: Job, offer: Offer, party: Party, now: Date) => may(job, offer, party, now, CLOSING[party]);

/**
 * The first offer of a runner on a job. `mine` is the offer that the runner already has on it.
 * Refuses with JOB_NOT_OPEN, then OFFER_EXISTS. The route refuses the poster before this.
 */
export function makeOffer(
  job: Job,
  mine: Offer | undefined,
  runner: { id: string; name: string },
  input: OfferInput,
  now: Date,
): Offer {
  const mayOffer = (own: Offer | undefined) => nextActions(job, own, runner.id, now).includes('offer');
  if (!mayOffer(mine)) {
    // A runner who could offer with no offer of their own is stopped by that offer, not by the job.
    throw mine !== undefined && mayOffer(undefined) ? refusal('OFFER_EXISTS', mine) : refusal('JOB_NOT_OPEN', job);
  }
  const at = now.toISOString();
  return {
    jobId: job.jobId,
    runnerId: runner.id,
    runnerName: runner.name,
    price: input.price,
    lastProposedBy: 'RUNNER',
    round: 1,
    status: 'PENDING',
    history: [{ by: 'RUNNER', price: input.price, note: input.note, at }],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
}

/** A counter by `party`. Refuses with OFFER_CLOSED, OFFER_CHANGED, NOT_YOUR_TURN, ROUND_LIMIT, in that order. */
export function counterOffer(job: Job, offer: Offer, party: Party, input: CounterInput, now: Date): Offer {
  if (!takesMoves(job, offer, party, now)) throw refusal('OFFER_CLOSED', offer);
  if (input.version !== offer.version) throw refusal('OFFER_CHANGED', offer);
  if (!may(job, offer, party, now, 'counter')) {
    throw refusal(offer.lastProposedBy === party ? 'NOT_YOUR_TURN' : 'ROUND_LIMIT', offer);
  }
  const at = now.toISOString();
  return {
    ...offer,
    price: input.price,
    lastProposedBy: party,
    round: offer.round + 1,
    history: [...offer.history, { by: party, price: input.price, note: input.note, at }],
    version: offer.version + 1,
    updatedAt: at,
  };
}

/**
 * An accept by `party`: the job assigned to the runner of the offer at its price, and the offer
 * ACCEPTED. Refuses with JOB_NOT_OPEN, OFFER_CLOSED, OFFER_CHANGED, NOT_YOUR_TURN, in that order.
 * The caller stores both with one write, with the two versions that were read.
 */
export function acceptOffer(
  open: StoredJob,
  offer: Offer,
  party: Party,
  input: AcceptInput,
  now: Date,
  code: string,
): { job: StoredJob; offer: Offer } {
  const job = assignJob(open, { id: offer.runnerId, name: offer.runnerName }, offer.price, now, code);
  if (!takesMoves(open.job, offer, party, now)) throw refusal('OFFER_CLOSED', offer);
  if (input.version !== offer.version) throw refusal('OFFER_CHANGED', offer);
  if (!may(open.job, offer, party, now, 'accept')) throw refusal('NOT_YOUR_TURN', offer);
  return { job, offer: { ...offer, status: 'ACCEPTED', version: offer.version + 1, updatedAt: now.toISOString() } };
}

/** A decline by the poster or a withdraw by the runner. Refuses with OFFER_CLOSED. */
export function closeOffer(job: Job, offer: Offer, party: Party, now: Date): Offer {
  if (!takesMoves(job, offer, party, now)) throw refusal('OFFER_CLOSED', offer);
  return { ...offer, status: CLOSED[party], version: offer.version + 1, updatedAt: now.toISOString() };
}
