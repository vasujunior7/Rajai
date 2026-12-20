import {
  AcceptResponse,
  ERRORS,
  ErrorBody,
  FeedResponse,
  HealthResponse,
  JobDetailResponse,
  JobResponse,
  MineResponse,
  OfferResponse,
  ParseResponse,
  TodayResponse,
  WeatherResponse,
  type AcceptInput,
  type CounterInput,
  type CreateJobInput,
  type ErrorCode,
  type HandoffInput,
  type OfferInput,
  type ParseInput,
  type Point,
  type Thumb,
} from '@oddjobs/contracts';
import type { z } from 'zod';

import type { Log, RoutePattern } from '../lib/log';

/**
 * Why a call did not return its data. The set is closed: a caller that handles
 * these four has handled everything, and no call throws.
 */
export type ApiError =
  /** An error body of section 5.5, written by one of our functions. */
  | {
      kind: 'api';
      status: number;
      code: ErrorCode;
      message: string;
      requestId: string;
      fields?: Record<string, string>;
      current?: Record<string, unknown>;
    }
  /** An answer with no `error` key, as API Gateway writes them. The status is all it says. */
  | { kind: 'status'; status: number }
  /** An answer that is not what the contract's schema says. */
  | { kind: 'schema'; status: number }
  /** The request never got an answer. */
  | { kind: 'network' };

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export interface ClientOptions {
  baseUrl: string;
  /** The ID token of the person who is signed in, or undefined. */
  getToken: () => Promise<string | undefined>;
  log: Log;
  fetch?: typeof globalThis.fetch;
}

interface Call<S extends z.ZodType> {
  method: 'GET' | 'POST';
  route: RoutePattern;
  path: string;
  schema: S;
  body?: unknown;
  query?: Record<string, string | undefined>;
}

/** Two decimals, about 1.1 km. The app sends nothing more exact (section 5.4). */
const placeQuery = (place: Point | undefined) =>
  place === undefined ? {} : { lat: place.lat.toFixed(2), lon: place.lon.toFixed(2) };

const id = encodeURIComponent;

export function createClient(options: ClientOptions) {
  const send = options.fetch ?? globalThis.fetch.bind(globalThis);
  const base = options.baseUrl.replace(/\/+$/, '');

  async function call<S extends z.ZodType>(spec: Call<S>): Promise<ApiResult<z.output<S>>> {
    const { method, route } = spec;
    const fail = (error: ApiError): ApiResult<z.output<S>> => {
      options.log({
        event: 'http.error',
        method,
        route,
        kind: error.kind,
        ...(error.kind === 'network' ? {} : { status: error.status }),
        ...(error.kind === 'api' ? { code: error.code, requestId: error.requestId } : {}),
      });
      return { ok: false, error };
    };

    const url = new URL(base + spec.path);
    for (const [key, value] of Object.entries(spec.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }

    const started = performance.now();
    let status: number;
    let text: string;
    try {
      // A person whose session cannot be read is signed out, and the API says so with a 401.
      const token = await options.getToken().catch(() => undefined);
      const response = await send(url, {
        method,
        headers: {
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
          ...(spec.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(spec.body === undefined ? {} : { body: JSON.stringify(spec.body) }),
      });
      status = response.status;
      text = await response.text();
    } catch {
      return fail({ kind: 'network' });
    }
    options.log({ event: 'http.request', method, route, status, ms: Math.round(performance.now() - started) });

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }

    if (status >= 200 && status < 300) {
      const parsed = spec.schema.safeParse(body);
      return parsed.success ? { ok: true, data: parsed.data } : fail({ kind: 'schema', status });
    }
    if (typeof body !== 'object' || body === null || !('error' in body)) {
      return fail({ kind: 'status', status });
    }
    const refused = ErrorBody.safeParse(body);
    if (!refused.success) return fail({ kind: 'schema', status });
    return fail({ kind: 'api', status, ...refused.data.error });
  }

  const post = <S extends z.ZodType>(route: RoutePattern, path: string, schema: S, body?: unknown) =>
    call({ method: 'POST', route, path, schema, body });
  const get = <S extends z.ZodType>(route: RoutePattern, path: string, schema: S, query?: Call<S>['query']) =>
    call({ method: 'GET', route, path, schema, query });

  const offerPath = (jobId: string, runnerId: string) => `/v1/jobs/${id(jobId)}/offers/${id(runnerId)}`;

  // One function for each row of the table in section 5.4, in the order of the table.
  return {
    health: () => get('/health', '/health', HealthResponse),
    createJob: (input: z.input<typeof CreateJobInput>) => post('/v1/jobs', '/v1/jobs', JobResponse, input),
    listJobs: (page: { cursor?: string; place?: Point } = {}) =>
      get('/v1/jobs', '/v1/jobs', FeedResponse, { cursor: page.cursor, ...placeQuery(page.place) }),
    listMine: () => get('/v1/jobs/mine', '/v1/jobs/mine', MineResponse),
    getToday: () => get('/v1/board/today', '/v1/board/today', TodayResponse),
    getJob: (jobId: string) => get('/v1/jobs/{jobId}', `/v1/jobs/${id(jobId)}`, JobDetailResponse),
    claimJob: (jobId: string) => post('/v1/jobs/{jobId}/claim', `/v1/jobs/${id(jobId)}/claim`, JobResponse),
    makeOffer: (jobId: string, input: z.input<typeof OfferInput>) =>
      post('/v1/jobs/{jobId}/offers', `/v1/jobs/${id(jobId)}/offers`, OfferResponse, input),
    counterOffer: (jobId: string, runnerId: string, input: z.input<typeof CounterInput>) =>
      post('/v1/jobs/{jobId}/offers/{runnerId}/counter', `${offerPath(jobId, runnerId)}/counter`, OfferResponse, input),
    acceptOffer: (jobId: string, runnerId: string, input: AcceptInput) =>
      post('/v1/jobs/{jobId}/offers/{runnerId}/accept', `${offerPath(jobId, runnerId)}/accept`, AcceptResponse, input),
    declineOffer: (jobId: string, runnerId: string) =>
      post('/v1/jobs/{jobId}/offers/{runnerId}/decline', `${offerPath(jobId, runnerId)}/decline`, OfferResponse),
    withdrawOffer: (jobId: string, runnerId: string) =>
      post('/v1/jobs/{jobId}/offers/{runnerId}/withdraw', `${offerPath(jobId, runnerId)}/withdraw`, OfferResponse),
    pickupJob: (jobId: string) => post('/v1/jobs/{jobId}/pickup', `/v1/jobs/${id(jobId)}/pickup`, JobResponse),
    handoffJob: (jobId: string, input: HandoffInput) =>
      post('/v1/jobs/{jobId}/handoff', `/v1/jobs/${id(jobId)}/handoff`, JobResponse, input),
    releaseJob: (jobId: string) => post('/v1/jobs/{jobId}/release', `/v1/jobs/${id(jobId)}/release`, JobResponse),
    cancelJob: (jobId: string) => post('/v1/jobs/{jobId}/cancel', `/v1/jobs/${id(jobId)}/cancel`, JobResponse),
    rateJob: (jobId: string, thumb: Thumb) => post('/v1/jobs/{jobId}/rate', `/v1/jobs/${id(jobId)}/rate`, JobResponse, { thumb }),
    parseText: (input: ParseInput) => post('/v1/assist/parse', '/v1/assist/parse', ParseResponse, input),
    getWeather: (place?: Point) => get('/v1/assist/weather', '/v1/assist/weather', WeatherResponse, placeQuery(place)),
  };
}

export type Client = ReturnType<typeof createClient>;

/** The one sentence a person reads for an error, whatever its kind. */
export function errorSentence(error: ApiError): string {
  switch (error.kind) {
    case 'api':
      return error.message;
    case 'status':
      if (error.status === 401) return ERRORS.UNAUTHENTICATED.message;
      if (error.status === 404) return ERRORS.NOT_FOUND.message;
      if (error.status === 429) return ERRORS.RATE_LIMITED.message;
      return ERRORS.INTERNAL.message;
    case 'schema':
      return "We got an answer this page can't read. Try again.";
    case 'network':
      return "Can't reach Rajai. Check your connection and try again.";
  }
}
