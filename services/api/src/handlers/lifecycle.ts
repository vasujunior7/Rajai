// The rest of section 5.2: pickup, handoff, release and cancel. Each is one conditional write.
// The handoff code is compared inside the write's condition, and 5 wrong tries lock it.
import { HandoffInput, MAX_WRONG_CODES, viewJob, type Job, type JobStatus } from '@oddjobs/contracts';
import type { RequestContext, Routes } from '../app';
import { json } from '../http';
import { feedSk, jobPk, META, offerSk, openPk } from '../keys';
import type { Services } from '../services';
import { toJob, toOffer, type Item, type TransactItem } from '../store';
import { currentOf, logMoved, refuse, type JobAction } from '../transition';
import { validate } from '../validate';
import { jobFor } from './jobs';

const ACTIVE: readonly JobStatus[] = ['ASSIGNED', 'PICKED_UP'];

export type HandoffOutcome = 'CLOSES' | 'CLOSED_BY_YOU' | 'FORBIDDEN' | 'BAD_STATE' | 'CODE_LOCKED' | 'WRONG_CODE';

/** What a handoff with `code` by `me` does to the job item as it stands. */
export function handoffOutcome(item: Item, me: string, code: string): HandoffOutcome {
  const job = toJob(item);
  if (job.runnerId !== me) return 'FORBIDDEN';
  if (job.status === 'DONE') return job.handoffCode === code ? 'CLOSED_BY_YOU' : 'BAD_STATE';
  if (!ACTIVE.includes(job.status)) return 'BAD_STATE';
  if (Number(item.wrongTries ?? 0) >= MAX_WRONG_CODES) return 'CODE_LOCKED';
  return job.handoffCode === code ? 'CLOSES' : 'WRONG_CODE';
}

export function lifecycleRoutes(s: Services): Routes {
  const key = (jobId: string) => ({ PK: jobPk(jobId), SK: META });

  /** Read the job, check who may act and from which status, or throw the refusal. */
  async function load(ctx: RequestContext, action: JobAction, who: 'runner' | 'poster', from: readonly JobStatus[]) {
    const jobId = ctx.params.jobId ?? '';
    const item = await s.store.getJob(jobId);
    const job = jobFor(ctx, item);
    const me = ctx.caller.sub;
    const allowed = who === 'runner' ? job.runnerId === me : job.posterId === me;
    if (!allowed) throw refuse(ctx, jobId, action, 'FORBIDDEN');
    if (!from.includes(job.status)) throw refuse(ctx, jobId, action, 'BAD_STATE', currentOf(job));
    return { jobId, job, item: item as Item, me };
  }

  /** After a failed condition, the state as it now stands, refused as BAD_STATE. */
  async function badState(ctx: RequestContext, jobId: string, action: JobAction) {
    return refuse(ctx, jobId, action, 'BAD_STATE', currentOf(jobFor(ctx, await s.store.getJob(jobId))));
  }

  function done(ctx: RequestContext, job: Job) {
    return json(200, { job: viewJob(job, ctx.caller.sub) });
  }

  return {
    async pickup(ctx) {
      const { jobId, me } = await load(ctx, 'pickup', 'runner', ['ASSIGNED']);
      const written = await s.store.updateIf(key(jobId), {
        update: 'SET #status = :picked, version = version + :one, updatedAt = :at',
        condition: '#status = :assigned AND runnerId = :me',
        names: { '#status': 'status' },
        values: { ':picked': 'PICKED_UP', ':one': 1, ':at': s.now().toISOString(), ':assigned': 'ASSIGNED', ':me': me },
      });
      if (!written) throw await badState(ctx, jobId, 'pickup');
      logMoved(ctx, jobId, 'pickup', 'ASSIGNED', 'PICKED_UP');
      return done(ctx, toJob(written));
    },

    async handoff(ctx) {
      const { code } = validate(HandoffInput, ctx.body);
      const jobId = ctx.params.jobId ?? '';
      const me = ctx.caller.sub;
      const first = await s.store.getJob(jobId);
      const job = jobFor(ctx, first);

      // A repeat by the runner who already closed the job, with the right code, is the same success.
      const before = handoffOutcome(first as Item, me, code);
      if (before === 'CLOSED_BY_YOU') return done(ctx, job);
      if (before === 'FORBIDDEN' || before === 'BAD_STATE' || before === 'CODE_LOCKED') {
        throw refuse(ctx, jobId, 'handoff', before, before === 'FORBIDDEN' ? undefined : currentOf(job));
      }

      const at = s.now().toISOString();
      const closed = await s.store.updateIf(key(jobId), {
        update: 'SET #status = :done, version = version + :one, updatedAt = :at',
        condition: '#status IN (:assigned, :picked) AND runnerId = :me AND handoffCode = :code AND wrongTries < :max',
        names: { '#status': 'status' },
        values: {
          ':done': 'DONE',
          ':one': 1,
          ':at': at,
          ':assigned': 'ASSIGNED',
          ':picked': 'PICKED_UP',
          ':me': me,
          ':code': code,
          ':max': MAX_WRONG_CODES,
        },
      });
      if (closed) {
        logMoved(ctx, jobId, 'handoff', job.status, 'DONE');
        return done(ctx, toJob(closed));
      }

      const latest = (await s.store.getJob(jobId)) as Item;
      const outcome = handoffOutcome(latest, me, code);
      if (outcome === 'CLOSED_BY_YOU') return done(ctx, toJob(latest));
      if (outcome !== 'WRONG_CODE') {
        // CLOSES here means the state moved under us between the write and this read.
        const reason = outcome === 'CLOSES' ? 'BAD_STATE' : outcome;
        throw refuse(ctx, jobId, 'handoff', reason, reason === 'FORBIDDEN' ? undefined : currentOf(toJob(latest)));
      }

      // A wrong code: count it, but only while the job is still active and not locked.
      const counted = await s.store.updateIf(key(jobId), {
        update: 'SET wrongTries = wrongTries + :one, version = version + :one, updatedAt = :at',
        condition: '#status IN (:assigned, :picked) AND runnerId = :me AND handoffCode <> :code AND wrongTries < :max',
        names: { '#status': 'status' },
        values: { ':one': 1, ':at': at, ':assigned': 'ASSIGNED', ':picked': 'PICKED_UP', ':me': me, ':code': code, ':max': MAX_WRONG_CODES },
      });
      if (!counted) {
        const now = (await s.store.getJob(jobId)) as Item;
        const again = handoffOutcome(now, me, code);
        throw refuse(ctx, jobId, 'handoff', again === 'CODE_LOCKED' ? 'CODE_LOCKED' : 'BAD_STATE', currentOf(toJob(now)));
      }
      const triesLeft = Math.max(0, MAX_WRONG_CODES - Number(counted.wrongTries));
      throw refuse(ctx, jobId, 'handoff', 'BAD_CODE', { triesLeft });
    },

    async release(ctx) {
      const { jobId, job, me } = await load(ctx, 'release', 'runner', ['ASSIGNED']);
      const at = s.now().toISOString();
      const offerItem = await s.store.getOffer(jobId, me);
      const accepted = offerItem && toOffer(offerItem).status === 'ACCEPTED';

      const items: TransactItem[] = [
        {
          Update: {
            Key: key(jobId),
            UpdateExpression:
              'SET #status = :open, GSI1PK = :openPk, GSI1SK = :feedSk, wrongTries = :zero, version = version + :one,' +
              ' updatedAt = :at REMOVE runnerId, runnerName, agreedPrice, handoffCode, GSI3PK, GSI3SK',
            ConditionExpression: '#status = :assigned AND runnerId = :me',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':open': 'OPEN',
              ':openPk': openPk(job.campus),
              ':feedSk': feedSk(job.createdAt, jobId),
              ':zero': 0,
              ':one': 1,
              ':at': at,
              ':assigned': 'ASSIGNED',
              ':me': me,
            },
          },
        },
      ];
      if (accepted) {
        items.push({
          Update: {
            Key: { PK: jobPk(jobId), SK: offerSk(me) },
            UpdateExpression: 'SET #status = :withdrawn, version = version + :one, updatedAt = :at',
            ConditionExpression: '#status = :accepted',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':withdrawn': 'WITHDRAWN', ':one': 1, ':at': at, ':accepted': 'ACCEPTED' },
          },
        });
      }
      if (await s.store.transact(items)) throw await badState(ctx, jobId, 'release');
      logMoved(ctx, jobId, 'release', 'ASSIGNED', 'OPEN');
      return done(ctx, jobFor(ctx, await s.store.getJob(jobId)));
    },

    async cancel(ctx) {
      const { jobId, job, me } = await load(ctx, 'cancel', 'poster', ['OPEN', 'ASSIGNED']);
      const written = await s.store.updateIf(key(jobId), {
        update: 'SET #status = :cancelled, version = version + :one, updatedAt = :at REMOVE GSI1PK, GSI1SK',
        condition: '#status IN (:open, :assigned) AND posterId = :me',
        names: { '#status': 'status' },
        values: { ':cancelled': 'CANCELLED', ':one': 1, ':at': s.now().toISOString(), ':open': 'OPEN', ':assigned': 'ASSIGNED', ':me': me },
      });
      if (!written) throw await badState(ctx, jobId, 'cancel');
      logMoved(ctx, jobId, 'cancel', job.status, 'CANCELLED');
      return done(ctx, toJob(written));
    },
  };
}
