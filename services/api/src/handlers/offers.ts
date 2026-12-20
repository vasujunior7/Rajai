// Section 5.3: make offer, counter, accept, decline and withdraw. One offer per runner per job,
// made impossible to repeat by its key OFFER#<runnerId>. Accept writes the job and the offer in
// one transaction, so an accept that races a claim or a counter cannot half-succeed.
import {
  AcceptInput,
  CounterInput,
  isExpired,
  MAX_ROUND,
  OfferInput,
  viewJob,
  type ErrorCode,
  type Job,
  type Offer,
  type Party,
} from '@oddjobs/contracts';
import type { RequestContext, Routes } from '../app';
import { ApiError, json } from '../http';
import { jobPk, META, offeredSk, offerSk, userPk } from '../keys';
import type { Services } from '../services';
import { toJob, toOffer } from '../store';
import { currentOf, logMoved, refuse } from '../transition';
import { validate } from '../validate';
import { assignClauses, assignValues } from './claim';
import { jobFor } from './jobs';

export type Move = 'offer' | 'counter' | 'accept' | 'decline' | 'withdraw';

const live = (job: Job, now: Date) => job.status === 'OPEN' && !isExpired(job, now);
const other = (party: Party): Party => (party === 'POSTER' ? 'RUNNER' : 'POSTER');

/**
 * Why a counter or an accept by `party` at offer version `version` is refused, or undefined if it
 * is allowed. Checked before the write, and again on the state read back after a lost write.
 */
export function offerRefusal(
  move: 'counter' | 'accept',
  job: Job,
  offer: Offer,
  party: Party,
  version: number,
  now: Date,
): ErrorCode | undefined {
  if (!live(job, now)) return move === 'accept' ? 'JOB_NOT_OPEN' : 'OFFER_CLOSED';
  if (offer.status !== 'PENDING') return 'OFFER_CLOSED';
  if (offer.version !== version) return 'OFFER_CHANGED';
  if (offer.lastProposedBy === party) return 'NOT_YOUR_TURN';
  if (move === 'counter' && offer.round >= MAX_ROUND) return 'ROUND_LIMIT';
  return undefined;
}

function logOffer(ctx: RequestContext, offer: Pick<Offer, 'jobId' | 'runnerId' | 'round'>, move: Move): void {
  ctx.log('offer.move', { jobId: offer.jobId, runnerId: offer.runnerId, move, round: offer.round });
}

function refuseOffer(
  ctx: RequestContext,
  ids: { jobId: string; runnerId: string },
  move: Move,
  code: ErrorCode,
  round: number | null,
  current?: Record<string, unknown>,
): ApiError {
  ctx.log('offer.move_refused', { jobId: ids.jobId, runnerId: ids.runnerId, move, round, reason: code });
  return new ApiError(code, current ? { current } : {});
}

const offerCurrent = (offer: Offer) => ({
  status: offer.status,
  version: offer.version,
  round: offer.round,
  lastProposedBy: offer.lastProposedBy,
});

export function offerRoutes(s: Services): Routes {
  /** The job, the offer in the path, and the caller's side of it. */
  async function load(ctx: RequestContext) {
    const jobId = ctx.params.jobId ?? '';
    const runnerId = ctx.params.runnerId ?? '';
    const [jobItem, offerItem] = await Promise.all([s.store.getJob(jobId), s.store.getOffer(jobId, runnerId)]);
    const job = jobFor(ctx, jobItem);
    if (!offerItem) throw new ApiError('NOT_FOUND');
    const offer = toOffer(offerItem);
    const me = ctx.caller.sub;
    const party: Party | undefined = me === job.posterId ? 'POSTER' : me === offer.runnerId ? 'RUNNER' : undefined;
    return { jobId, runnerId, job, offer, party };
  }

  /** Decline (poster) and withdraw (runner): PENDING to a closed status. */
  function close(move: 'decline' | 'withdraw', by: Party, to: 'DECLINED' | 'WITHDRAWN') {
    return async (ctx: RequestContext) => {
      const { jobId, runnerId, job, offer, party } = await load(ctx);
      if (party !== by) throw refuseOffer(ctx, { jobId, runnerId }, move, 'FORBIDDEN', offer.round);
      const now = s.now();
      if (offer.status !== 'PENDING' || !live(job, now)) {
        throw refuseOffer(ctx, { jobId, runnerId }, move, 'OFFER_CLOSED', offer.round, offerCurrent(offer));
      }
      const written = await s.store.updateIf(
        { PK: jobPk(jobId), SK: offerSk(runnerId) },
        {
          update: 'SET #status = :to, version = version + :one, updatedAt = :at',
          condition: '#status = :pending',
          names: { '#status': 'status' },
          values: { ':to': to, ':one': 1, ':at': now.toISOString(), ':pending': 'PENDING' },
        },
      );
      if (!written) {
        const latest = toOffer((await s.store.getOffer(jobId, runnerId)) ?? {});
        throw refuseOffer(ctx, { jobId, runnerId }, move, 'OFFER_CLOSED', latest.round, offerCurrent(latest));
      }
      const closed = toOffer(written);
      logOffer(ctx, closed, move);
      return json(200, { offer: closed });
    };
  }

  return {
    async makeOffer(ctx) {
      const jobId = ctx.params.jobId ?? '';
      const me = ctx.caller.sub;
      const input = validate(OfferInput, ctx.body);
      const now = s.now();
      const job = jobFor(ctx, await s.store.getJob(jobId));
      const ids = { jobId, runnerId: me };
      if (job.posterId === me) throw refuseOffer(ctx, ids, 'offer', 'OWN_JOB', null);
      if (!live(job, now)) throw refuseOffer(ctx, ids, 'offer', 'JOB_NOT_OPEN', null, currentOf(job));

      const at = now.toISOString();
      const offer: Offer = {
        jobId,
        runnerId: me,
        runnerName: ctx.caller.name,
        price: input.price,
        lastProposedBy: 'RUNNER',
        round: 1,
        status: 'PENDING',
        history: [{ by: 'RUNNER', price: input.price, note: input.note, at }],
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      const reasons = await s.store.transact([
        {
          Put: {
            Item: { PK: jobPk(jobId), SK: offerSk(me), GSI2PK: userPk(me), GSI2SK: offeredSk(at, jobId), ...offer },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          ConditionCheck: {
            Key: { PK: jobPk(jobId), SK: META },
            ConditionExpression: '#status = :open AND deadline > :now',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':open': 'OPEN', ':now': at },
          },
        },
      ]);
      if (reasons) {
        if (reasons[0] === 'ConditionalCheckFailed') throw refuseOffer(ctx, ids, 'offer', 'OFFER_EXISTS', null);
        const latest = jobFor(ctx, await s.store.getJob(jobId));
        throw refuseOffer(ctx, ids, 'offer', 'JOB_NOT_OPEN', null, currentOf(latest));
      }
      logOffer(ctx, offer, 'offer');
      return json(201, { offer });
    },

    async counter(ctx) {
      const input = validate(CounterInput, ctx.body);
      const { jobId, runnerId, job, offer, party } = await load(ctx);
      const ids = { jobId, runnerId };
      if (!party) throw refuseOffer(ctx, ids, 'counter', 'FORBIDDEN', offer.round);
      const now = s.now();
      const problem = offerRefusal('counter', job, offer, party, input.version, now);
      if (problem) throw refuseOffer(ctx, ids, 'counter', problem, offer.round, offerCurrent(offer));

      const at = now.toISOString();
      const written = await s.store.updateIf(
        { PK: jobPk(jobId), SK: offerSk(runnerId) },
        {
          update:
            'SET price = :price, lastProposedBy = :party, round = round + :one, history = list_append(history, :entry),' +
            ' version = version + :one, updatedAt = :at',
          condition: '#status = :pending AND version = :version AND lastProposedBy = :other AND round < :max',
          names: { '#status': 'status' },
          values: {
            ':price': input.price,
            ':party': party,
            ':one': 1,
            ':entry': [{ by: party, price: input.price, note: input.note, at }],
            ':at': at,
            ':pending': 'PENDING',
            ':version': input.version,
            ':other': other(party),
            ':max': MAX_ROUND,
          },
        },
      );
      if (!written) {
        const latest = toOffer((await s.store.getOffer(jobId, runnerId)) ?? {});
        const code = offerRefusal('counter', job, latest, party, input.version, now) ?? 'OFFER_CHANGED';
        throw refuseOffer(ctx, ids, 'counter', code, latest.round, offerCurrent(latest));
      }
      const countered = toOffer(written);
      logOffer(ctx, countered, 'counter');
      return json(200, { offer: countered });
    },

    async accept(ctx) {
      const input = validate(AcceptInput, ctx.body);
      const first = await load(ctx);
      const { jobId, runnerId, party } = first;
      const ids = { jobId, runnerId };
      if (!party) throw refuseOffer(ctx, ids, 'accept', 'FORBIDDEN', first.offer.round);

      let { job, offer } = first;
      // A TransactionConflict means another write held one of the items. Try once more on fresh state.
      for (let attempt = 0; attempt < 2; attempt++) {
        const now = s.now();
        const problem = offerRefusal('accept', job, offer, party, input.version, now);
        if (problem === 'JOB_NOT_OPEN') {
          ctx.log('offer.move_refused', { jobId, runnerId, move: 'accept', round: offer.round, reason: problem });
          throw refuse(ctx, jobId, 'accept', problem, currentOf(job));
        }
        if (problem) throw refuseOffer(ctx, ids, 'accept', problem, offer.round, offerCurrent(offer));

        const at = now.toISOString();
        const reasons = await s.store.transact([
          {
            Update: {
              Key: { PK: jobPk(jobId), SK: META },
              UpdateExpression: assignClauses(':price'),
              ConditionExpression: '#status = :open AND deadline > :now',
              ExpressionAttributeNames: { '#status': 'status' },
              ExpressionAttributeValues: {
                ...assignValues(jobId, { id: offer.runnerId, name: offer.runnerName }, s.newCode(), at),
                ':price': offer.price,
                ':open': 'OPEN',
                ':now': at,
              },
            },
          },
          {
            Update: {
              Key: { PK: jobPk(jobId), SK: offerSk(runnerId) },
              UpdateExpression: 'SET #status = :accepted, version = version + :one, updatedAt = :at',
              ConditionExpression: '#status = :pending AND version = :version AND lastProposedBy = :other',
              ExpressionAttributeNames: { '#status': 'status' },
              ExpressionAttributeValues: {
                ':accepted': 'ACCEPTED',
                ':one': 1,
                ':at': at,
                ':pending': 'PENDING',
                ':version': input.version,
                ':other': other(party),
              },
            },
          },
        ]);

        const [jobItem, offerItem] = await Promise.all([s.store.getJob(jobId), s.store.getOffer(jobId, runnerId)]);
        job = jobFor(ctx, jobItem);
        offer = toOffer(offerItem ?? {});
        if (!reasons) {
          logMoved(ctx, jobId, 'accept', 'OPEN', 'ASSIGNED');
          logOffer(ctx, offer, 'accept');
          return json(200, { job: viewJob(job, ctx.caller.sub), offer });
        }
      }
      // Two conflicts in a row with no rule broken: tell the caller to look again.
      throw refuseOffer(ctx, ids, 'accept', 'OFFER_CHANGED', offer.round, offerCurrent(offer));
    },

    decline: close('decline', 'POSTER', 'DECLINED'),
    withdraw: close('withdraw', 'RUNNER', 'WITHDRAWN'),
  };
}
