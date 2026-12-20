// The job routes of docs/PLAN.md section 5.4, under the rules of section 5.2.
import {
  canMove,
  CreateJobInput,
  deadlineProblem,
  distanceKm,
  FEED_RADIUS_KM,
  HandoffInput,
  RateInput,
  isExpired,
  MAX_WRONG_CODES,
  nextActions,
  viewJob,
  type Action,
  type Job,
  type JobStatus,
  type Offer,
} from '@oddjobs/contracts';
import { checkPolicy } from '@oddjobs/policy';
import { created, ok, param, parseBody, Refusal, type Ctx, type Result } from './http';
import { placeFromQuery, roundTo } from './place';
import { handoffCodeFor, offerKey, ulid } from './state';

/** How many open jobs one feed query reads, as one page of the index does. */
export const FEED_PAGE = 20;

export const jobCurrent = (job: Job) => ({ status: job.status, version: job.version });

export function jobOr404(ctx: Ctx): Job {
  const job = ctx.state.jobs.get(param(ctx, 'jobId'));
  if (job === undefined) throw new Refusal('NOT_FOUND');
  if (job.campus !== ctx.caller.board) {
    ctx.events.push({ event: 'job.board_mismatch', jobId: job.jobId });
    throw new Refusal('NOT_FOUND');
  }
  return job;
}

/** Whether `nextActions` lets the caller do this now. The real API asks the same function. */
export function may(ctx: Ctx, job: Job, offer: Offer | undefined, action: Action): boolean {
  return nextActions(job, offer, ctx.caller.sub, ctx.now).includes(action);
}

/** The one place that changes the status of a job. A move that `canMove` refuses is a bug, not a refusal. */
function moveJob(ctx: Ctx, job: Job, to: JobStatus, change: (job: Job) => Job = (same) => same): Job {
  if (!canMove(job.status, to)) throw new Error(`nextActions allowed a move from ${job.status} to ${to} that canMove refuses`);
  const next: Job = { ...change(job), status: to, version: job.version + 1, updatedAt: ctx.now.toISOString() };
  ctx.state.jobs.set(job.jobId, next);
  ctx.events.push({ event: 'job.moved', jobId: job.jobId, from: job.status, to });
  return next;
}

export function assignJob(ctx: Ctx, job: Job, runner: { id: string; name: string }, agreedPrice: number): Job {
  const sequence = ctx.state.assignmentCounter + 1;
  const next = moveJob(ctx, job, 'ASSIGNED', (open) => ({
    ...open,
    runnerId: runner.id,
    runnerName: runner.name,
    agreedPrice,
    handoffCode: handoffCodeFor(sequence),
  }));
  ctx.state.assignmentCounter = sequence;
  ctx.state.wrongCodes.delete(job.jobId);
  return next;
}

const sortKey = (job: Job) => `${job.createdAt}#${job.jobId}`;
const newestFirst = (a: Job, b: Job) => (sortKey(a) < sortKey(b) ? 1 : -1);

export function createJob(ctx: Ctx): Result {
  const { kind, title, details, pickup, dropArea, dropExact, listedPrice, deadline, lat, lon } = parseBody(ctx, CreateJobInput);
  const late = deadlineProblem(deadline, ctx.now);
  if (late !== undefined) throw new Refusal('VALIDATION_FAILED', { fields: { deadline: late } });

  // Each text on its own: a refused term must not form across two fields.
  for (const text of [title, details, pickup, dropArea, dropExact ?? '']) {
    const policy = checkPolicy(text);
    if (!policy.allowed) {
      ctx.events.push({ event: 'policy.blocked', category: policy.category });
      throw new Refusal('ITEM_BLOCKED');
    }
  }

  ctx.state.counter += 1;
  const at = ctx.now.toISOString();
  const job: Job = {
    jobId: ulid(ctx.now.getTime(), ctx.state.counter),
    campus: ctx.caller.board,
    kind,
    title,
    details,
    pickup,
    dropArea,
    ...(dropExact === undefined ? {} : { dropExact }),
    listedPrice,
    deadline,
    status: 'OPEN',
    posterId: ctx.caller.sub,
    posterName: ctx.caller.name,
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  ctx.state.jobs.set(job.jobId, job);
  // The schema lets `lat` and `lon` in only together.
  const hasPlace = lat !== undefined && lon !== undefined;
  if (hasPlace) ctx.state.places.set(job.jobId, { lat: roundTo(lat, 2), lon: roundTo(lon, 2) });
  ctx.events.push({ event: 'job.posted', jobId: job.jobId, kind, hasPlace });
  return created({ job: viewJob(job, ctx.caller.sub) });
}

const CURSOR_KEY = /^\d{4}-\d\d-\d\dT[\d:.]+Z#[0-9A-Z]{26}$/;

/** The sort key of the last job that the page before this one read. */
function readCursor(cursor: string | undefined): string | undefined {
  if (cursor === undefined || cursor === '') return undefined;
  const key = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!CURSOR_KEY.test(key)) throw new Refusal('VALIDATION_FAILED', { fields: { cursor: 'Not a cursor of this feed' } });
  return key;
}

export function feed(ctx: Ctx): Result {
  const asked = placeFromQuery(ctx.req.query);
  if (asked.kind === 'invalid') throw new Refusal('VALIDATION_FAILED', { fields: asked.fields });
  const from = asked.kind === 'place' ? asked.place : undefined;
  const after = readCursor(ctx.req.query.cursor);

  // One page of the index, newest first: every job that is stored as OPEN, expired or not.
  const unread = [...ctx.state.jobs.values()]
    .filter((job) => job.campus === ctx.caller.board && job.status === 'OPEN')
    .filter((job) => after === undefined || sortKey(job) < after)
    .sort(newestFirst);
  const page = unread.slice(0, FEED_PAGE);
  const last = page.at(-1);
  const nextCursor = unread.length > FEED_PAGE && last !== undefined ? Buffer.from(sortKey(last)).toString('base64url') : null;

  // The filter and the order work inside that page.
  const rows = page
    .filter((job) => !isExpired(job, ctx.now))
    .map((job) => {
      const to = ctx.state.places.get(job.jobId);
      return { job: viewJob(job, ctx.caller.sub), km: from !== undefined && to !== undefined ? distanceKm(from, to) : undefined };
    });
  const near = rows
    .flatMap(({ job, km }) => (km !== undefined && km <= FEED_RADIUS_KM ? [{ ...job, distanceKm: roundTo(km, 1) }] : []))
    // A stable sort: two jobs with the same rounded distance stay newest first.
    .sort((a, b) => a.distanceKm - b.distanceKm);
  const noDistance = rows.flatMap(({ job, km }) => (km === undefined ? [job] : []));
  return ok({ jobs: [...near, ...noDistance], nextCursor });
}

export function mine(ctx: Ctx): Result {
  const me = ctx.caller.sub;
  const jobs = [...ctx.state.jobs.values()];
  const offers = [...ctx.state.offers.values()].filter((offer) => offer.runnerId === me);
  // As the API: per open posted job, the offers that wait for the poster. Sent only when one does.
  const waiting: Record<string, number> = {};
  for (const offer of ctx.state.offers.values()) {
    const job = ctx.state.jobs.get(offer.jobId);
    if (job?.posterId !== me || job.status !== 'OPEN' || isExpired(job, ctx.now)) continue;
    if (offer.status === 'PENDING' && offer.lastProposedBy === 'RUNNER') waiting[job.jobId] = (waiting[job.jobId] ?? 0) + 1;
  }
  return ok({
    ...(Object.keys(waiting).length > 0 ? { waiting } : {}),
    posted: jobs.filter((job) => job.posterId === me).sort(newestFirst).map((job) => viewJob(job, me)),
    running: jobs
      .filter((job) => job.runnerId === me)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((job) => viewJob(job, me)),
    offered: offers
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap((offer) => {
        const job = ctx.state.jobs.get(offer.jobId);
        return job === undefined ? [] : [{ job: viewJob(job, me), offer }];
      }),
  });
}

/** The date in India of a moment, as YYYY-MM-DD. */
const istDay = (at: Date) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** As the API: the jobs of the caller's board that closed today in India, and what their runners were paid. */
export function today(ctx: Ctx): Result {
  const day = istDay(ctx.now);
  const closed = [...ctx.state.jobs.values()].filter(
    (job) => job.campus === ctx.caller.board && job.status === 'DONE' && istDay(new Date(job.updatedAt)) === day,
  );
  return ok({ day, done: closed.length, paid: closed.reduce((sum, job) => sum + (job.agreedPrice ?? 0), 0) });
}

export function detail(ctx: Ctx): Result {
  const job = jobOr404(ctx);
  const me = ctx.caller.sub;
  const offers = [...ctx.state.offers.values()]
    .filter((offer) => offer.jobId === job.jobId && (me === job.posterId || offer.runnerId === me))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const named = [job.posterId, ...(job.runnerId === undefined ? [] : [job.runnerId]), ...offers.map((offer) => offer.runnerId)];
  const records = Object.fromEntries(named.flatMap((id) => {
    const record = ctx.state.records.get(id);
    return record ? [[id, record]] : [];
  }));
  return ok({ job: viewJob(job, me), offers, ...(Object.keys(records).length > 0 ? { records } : {}) });
}

export function claim(ctx: Ctx): Result {
  const job = jobOr404(ctx);
  const me = ctx.caller.sub;
  if (me === job.posterId) throw new Refusal('OWN_JOB');
  // Section 5.2: a claim from the runner who already holds the job answers 200 and writes nothing.
  if (job.runnerId === me && (job.status === 'ASSIGNED' || job.status === 'PICKED_UP')) return ok({ job: viewJob(job, me) });
  if (!may(ctx, job, ctx.state.offers.get(offerKey(job.jobId, me)), 'claim')) {
    throw new Refusal('JOB_NOT_OPEN', { current: jobCurrent(job) });
  }

  const next = assignJob(ctx, job, { id: me, name: ctx.caller.name }, job.listedPrice);
  return ok({ job: viewJob(next, me) });
}

/** The job of a route that only its runner may call. Anyone else gets 403 `FORBIDDEN`. */
function jobOfRunner(ctx: Ctx): Job {
  const job = jobOr404(ctx);
  if (job.runnerId !== ctx.caller.sub) throw new Refusal('FORBIDDEN');
  return job;
}

export function pickup(ctx: Ctx): Result {
  const job = jobOfRunner(ctx);
  if (!may(ctx, job, undefined, 'pickup')) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });
  return ok({ job: viewJob(moveJob(ctx, job, 'PICKED_UP'), ctx.caller.sub) });
}

export function handoff(ctx: Ctx): Result {
  const job = jobOfRunner(ctx);
  const { code } = parseBody(ctx, HandoffInput);
  // Section 5.2: the right code from the runner who already closed the job answers 200 and writes nothing.
  if (job.status === 'DONE' && code === job.handoffCode) return ok({ job: viewJob(job, ctx.caller.sub) });
  if (!may(ctx, job, undefined, 'handoff')) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });

  const wrong = ctx.state.wrongCodes.get(job.jobId) ?? 0;
  if (wrong >= MAX_WRONG_CODES) throw new Refusal('CODE_LOCKED');
  if (code !== job.handoffCode) {
    const triesLeft = MAX_WRONG_CODES - wrong - 1;
    ctx.state.wrongCodes.set(job.jobId, wrong + 1);
    ctx.events.push({ event: 'handoff.wrong_code', jobId: job.jobId, triesLeft });
    throw new Refusal('BAD_CODE', { current: { triesLeft } });
  }
  return ok({ job: viewJob(moveJob(ctx, job, 'DONE'), ctx.caller.sub) });
}

export function release(ctx: Ctx): Result {
  const job = jobOfRunner(ctx);
  const me = ctx.caller.sub;
  if (!may(ctx, job, undefined, 'release')) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });

  const next = moveJob(ctx, job, 'OPEN', ({ runnerId, runnerName, agreedPrice, handoffCode, ...open }) => open);
  ctx.state.wrongCodes.delete(job.jobId);
  const offer = ctx.state.offers.get(offerKey(job.jobId, me));
  if (offer?.status === 'ACCEPTED') {
    ctx.state.offers.set(offerKey(job.jobId, me), {
      ...offer,
      status: 'WITHDRAWN',
      version: offer.version + 1,
      updatedAt: ctx.now.toISOString(),
    });
    ctx.events.push({ event: 'offer.moved', jobId: job.jobId, from: 'ACCEPTED', to: 'WITHDRAWN' });
  }
  return ok({ job: viewJob(next, me) });
}

/** As the API: the poster and the runner of a DONE job give the other one thumb, once each. */
export function rate(ctx: Ctx): Result {
  const job = jobOr404(ctx);
  const me = ctx.caller.sub;
  const { thumb } = parseBody(ctx, RateInput);
  const side = me === job.posterId ? 'posterThumb' : me === job.runnerId ? 'runnerThumb' : undefined;
  if (side === undefined) throw new Refusal('FORBIDDEN');
  if (job.status !== 'DONE' || job.runnerId === undefined) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });
  if (job[side] === thumb) return ok({ job: viewJob(job, me) });
  if (job[side] !== undefined) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });

  const next: Job = { ...job, [side]: thumb, version: job.version + 1, updatedAt: ctx.now.toISOString() };
  ctx.state.jobs.set(job.jobId, next);
  const subject = side === 'posterThumb' ? job.runnerId : job.posterId;
  const before = ctx.state.records.get(subject) ?? { up: 0, down: 0 };
  ctx.state.records.set(subject, thumb === 'UP' ? { ...before, up: before.up + 1 } : { ...before, down: before.down + 1 });
  return ok({ job: viewJob(next, me) });
}

export function cancel(ctx: Ctx): Result {
  const job = jobOr404(ctx);
  if (ctx.caller.sub !== job.posterId) throw new Refusal('FORBIDDEN');
  if (!may(ctx, job, undefined, 'cancel')) throw new Refusal('BAD_STATE', { current: jobCurrent(job) });
  return ok({ job: viewJob(moveJob(ctx, job, 'CANCELLED'), ctx.caller.sub) });
}
