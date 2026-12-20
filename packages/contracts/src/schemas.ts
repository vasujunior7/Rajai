// Section 5.1, 5.4 and 5.5 of docs/PLAN.md as zod schemas. Types are inferred from them.
import { z } from 'zod';

export const JobStatus = z.enum(['OPEN', 'ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED']);
export type JobStatus = z.infer<typeof JobStatus>;

export const JobKind = z.enum(['FETCH', 'BORROW', 'OTHER']);
export type JobKind = z.infer<typeof JobKind>;

export const Party = z.enum(['POSTER', 'RUNNER']);
export type Party = z.infer<typeof Party>;

export const OfferStatus = z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN']);
export type OfferStatus = z.infer<typeof OfferStatus>;

/** Whole rupees, 0 to 500. */
export const Price = z.number().int().min(0).max(500);
/** ISO 8601 in UTC, as Date.prototype.toISOString writes it. */
export const IsoTime = z.iso.datetime();
export const HandoffCode = z.string().regex(/^\d{4}$/);
export const JobId = z.ulid();

const Lat = z.number().min(-90).max(90);
const Lon = z.number().min(-180).max(180);
/** A place in decimal degrees. */
export const Point = z.object({ lat: Lat, lon: Lon });
export type Point = z.infer<typeof Point>;

export const MAX_ROUND = 6;
export const MAX_WRONG_CODES = 5;

/** A thumb after a job: how it went with the other person. */
export const Thumb = z.enum(['UP', 'DOWN']);
export type Thumb = z.infer<typeof Thumb>;

/** The thumbs a person was given after their jobs, as poster and as runner together. */
export const PersonRecord = z.object({ up: z.number().int().min(0), down: z.number().int().min(0) });
export type PersonRecord = z.infer<typeof PersonRecord>;

export const Job = z.object({
  jobId: JobId,
  /** The poster's board: an email domain or `open`. */
  campus: z.string().min(1),
  kind: JobKind,
  title: z.string().min(3).max(80),
  details: z.string().max(280),
  pickup: z.string().min(2).max(60),
  dropArea: z.string().min(2).max(40),
  dropExact: z.string().max(60).optional(),
  listedPrice: Price,
  deadline: IsoTime,
  status: JobStatus,
  posterId: z.string().min(1),
  posterName: z.string(),
  runnerId: z.string().min(1).optional(),
  runnerName: z.string().optional(),
  agreedPrice: Price.optional(),
  handoffCode: HandoffCode.optional(),
  version: z.number().int().min(1),
  createdAt: IsoTime,
  updatedAt: IsoTime,
  /** One decimal. Only in a feed answer, on a job with a place, for a caller who sent a place. */
  distanceKm: z.number().min(0).optional(),
  /** On a DONE job: the poster's thumb for the runner, once given. */
  posterThumb: Thumb.optional(),
  /** On a DONE job: the runner's thumb for the poster, once given. */
  runnerThumb: Thumb.optional(),
});
export type Job = z.infer<typeof Job>;

/** POST /v1/jobs/{jobId}/rate: the poster or the runner of a DONE job, once each. */
export const RateInput = z.object({ thumb: Thumb });
export type RateInput = z.infer<typeof RateInput>;

export const Proposal = z.object({
  by: Party,
  price: Price,
  note: z.string().max(140),
  at: IsoTime,
});
export type Proposal = z.infer<typeof Proposal>;

export const Offer = z.object({
  jobId: JobId,
  runnerId: z.string().min(1),
  runnerName: z.string(),
  price: Price,
  lastProposedBy: Party,
  round: z.number().int().min(1).max(MAX_ROUND),
  status: OfferStatus,
  history: z.array(Proposal),
  version: z.number().int().min(1),
  createdAt: IsoTime,
  updatedAt: IsoTime,
});
export type Offer = z.infer<typeof Offer>;

export const JobDraft = z.object({
  kind: JobKind.optional(),
  title: z.string().optional(),
  pickup: z.string().optional(),
  dropArea: z.string().optional(),
  listedPrice: Price.optional(),
  deadline: IsoTime.optional(),
});
export type JobDraft = z.infer<typeof JobDraft>;

// ---- Request bodies ----

export const CreateJobInput = z
  .object({
    kind: JobKind,
    title: z.string().trim().min(3).max(80),
    details: z.string().trim().max(280).default(''),
    pickup: z.string().trim().min(2).max(60),
    dropArea: z.string().trim().min(2).max(40),
    dropExact: z.string().trim().max(60).optional(),
    listedPrice: Price,
    deadline: IsoTime,
    lat: Lat.optional(),
    lon: Lon.optional(),
  })
  .superRefine((input, ctx) => {
    if ((input.lat === undefined) === (input.lon === undefined)) return;
    const missing = input.lat === undefined ? 'lat' : 'lon';
    ctx.addIssue({ code: 'custom', path: [missing], message: 'lat and lon come together' });
  });
export type CreateJobInput = z.infer<typeof CreateJobInput>;

const Note = z.string().trim().max(140).default('');

export const OfferInput = z.object({ price: Price, note: Note });
export type OfferInput = z.infer<typeof OfferInput>;

export const CounterInput = z.object({ price: Price, note: Note, version: z.number().int().min(1) });
export type CounterInput = z.infer<typeof CounterInput>;

export const AcceptInput = z.object({ version: z.number().int().min(1) });
export type AcceptInput = z.infer<typeof AcceptInput>;

export const HandoffInput = z.object({ code: HandoffCode });
export type HandoffInput = z.infer<typeof HandoffInput>;

export const ParseInput = z.object({ text: z.string().trim().min(1).max(280) });
export type ParseInput = z.infer<typeof ParseInput>;

// ---- Responses ----

export const HealthResponse = z.object({ ok: z.literal(true), stage: z.string() });
export type HealthResponse = z.infer<typeof HealthResponse>;

export const JobResponse = z.object({ job: Job });
export type JobResponse = z.infer<typeof JobResponse>;

export const FeedResponse = z.object({ jobs: z.array(Job), nextCursor: z.string().nullable() });

/** GET /v1/board/today: the errands done on the caller's board today (IST), and what runners were paid for them. */
export const TodayResponse = z.object({
  /** The day in IST, as YYYY-MM-DD. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  done: z.number().int().min(0),
  paid: z.number().int().min(0),
});
export type TodayResponse = z.infer<typeof TodayResponse>;
export type FeedResponse = z.infer<typeof FeedResponse>;

export const MineResponse = z.object({
  posted: z.array(Job),
  running: z.array(Job),
  offered: z.array(z.object({ job: Job, offer: Offer })),
  // jobId -> how many PENDING offers on that posted OPEN job wait for the poster's answer.
  // Present only when at least one job has such an offer.
  waiting: z.record(z.string(), z.number().int().positive()).optional(),
});
export type MineResponse = z.infer<typeof MineResponse>;

export const JobDetailResponse = z.object({
  job: Job,
  offers: z.array(Offer),
  /** The thumbs of the people this answer names (the poster, the runner, each runner with an offer), when they have any. */
  records: z.record(z.string(), PersonRecord).optional(),
});
export type JobDetailResponse = z.infer<typeof JobDetailResponse>;

export const OfferResponse = z.object({ offer: Offer });
export type OfferResponse = z.infer<typeof OfferResponse>;

export const AcceptResponse = z.object({ job: Job, offer: Offer });
export type AcceptResponse = z.infer<typeof AcceptResponse>;

export const ParseResponse = z.object({
  draft: JobDraft,
  blocked: z.object({ category: z.string(), matched: z.string() }).optional(),
});
export type ParseResponse = z.infer<typeof ParseResponse>;

export const WeatherResponse = z.object({
  tempC: z.number(),
  condition: z.string(),
  coldTip: z.number(),
  at: IsoTime,
});
export type WeatherResponse = z.infer<typeof WeatherResponse>;

// ---- Errors (5.5) ----

export const ErrorCode = z.enum([
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'OWN_JOB',
  'NOT_FOUND',
  'JOB_NOT_OPEN',
  'OFFER_EXISTS',
  'NOT_YOUR_TURN',
  'OFFER_CHANGED',
  'OFFER_CLOSED',
  'ROUND_LIMIT',
  'BAD_STATE',
  'ITEM_BLOCKED',
  'BAD_CODE',
  'CODE_LOCKED',
  'RATE_LIMITED',
  'INTERNAL',
  'UPSTREAM_DOWN',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    requestId: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
    current: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;
