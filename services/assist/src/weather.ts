// GET /v1/assist/weather: the reading for the caller's place from Open-Meteo, cached in the table
// for 15 minutes. A person sees the last reading or a clear 503. Every wait here has a timer, so
// none of them can outlast the function's own timeout.
import { GetItemCommand, PutItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { HttpError } from './http';
import { log } from './log';

declare const cellBrand: unique symbol;
/**
 * A place rounded to one decimal of a degree, about 11 km. `readCell` is the only function that
 * makes one, and the cache, the log and Open-Meteo take nothing else, so none of them can hold
 * where a person is.
 */
export type Cell = { readonly id: string; readonly lat: number; readonly lon: number; readonly [cellBrand]: true };
/** What `readCell` made of two values. `absent` means that neither was sent. */
export type CellRead = { kind: 'cell'; cell: Cell } | { kind: 'absent' } | { kind: 'invalid'; fields: Record<string, string> };
/** Where the cell of a request came from: the caller's query values, or the stack's default place. */
export type PlaceSource = 'query' | 'default';

export type Reading = { tempC: number; condition: string; fetchedAt: string; utcOffsetSeconds: number };
export type WeatherAnswer = { tempC: number; condition: string; coldTip: 0 | 10; at: string };

export interface WeatherPort {
  current(cell: Cell): Promise<{ tempC: number; weatherCode: number; utcOffsetSeconds: number }>;
}
export interface CachePort {
  get(cell: Cell): Promise<Reading | undefined>;
  put(cell: Cell, value: Reading): Promise<void>;
}
export type WeatherDeps = { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number };

const FRESH_MS = 15 * 60_000;
const STALE_MS = 3 * 60 * 60_000;
// Twice the 3 hours for which a reading can still be served as stale.
const TTL_S = 6 * 60 * 60;
const MAX_LAT = 90;
const MAX_LON = 180;
// `Number('')` is 0 and `Number('0x10')` is 16, and neither is a coordinate.
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;
const REQUIRED = 'Required';

/** A plain decimal number from -max to max, or undefined. */
function coordinate(text: string, max: number): number | undefined {
  if (!PLAIN_DECIMAL.test(text)) return undefined;
  const value = Number(text);
  return Math.abs(value) <= max ? value : undefined;
}

// Adding 0 turns -0 into 0, so -0.04 gives 0.0 and never -0.0.
const oneDecimal = (value: number) => Math.round(value * 10) / 10 + 0;

/** Makes the cell of two values. They come together: one value alone is invalid. */
export function readCell(lat: string | undefined, lon: string | undefined): CellRead {
  if (lat === undefined && lon === undefined) return { kind: 'absent' };

  const exactLat = lat === undefined ? undefined : coordinate(lat, MAX_LAT);
  const exactLon = lon === undefined ? undefined : coordinate(lon, MAX_LON);
  if (exactLat === undefined || exactLon === undefined) {
    // The messages never repeat the value.
    const fields: Record<string, string> = {};
    if (exactLat === undefined) fields.lat = lat === undefined ? REQUIRED : `Must be a decimal number from -${MAX_LAT} to ${MAX_LAT}`;
    if (exactLon === undefined) fields.lon = lon === undefined ? REQUIRED : `Must be a decimal number from -${MAX_LON} to ${MAX_LON}`;
    return { kind: 'invalid', fields };
  }

  const cellLat = oneDecimal(exactLat);
  const cellLon = oneDecimal(exactLon);
  return { kind: 'cell', cell: { id: `${cellLat.toFixed(1)},${cellLon.toFixed(1)}`, lat: cellLat, lon: cellLon } as Cell };
}

/** The stack's default place. An unset, empty or broken setting is no default, and never latitude 0. */
export function defaultCell(env: { CAMPUS_LAT?: string | undefined; CAMPUS_LON?: string | undefined }): Cell | undefined {
  const read = readCell(env.CAMPUS_LAT?.trim() || undefined, env.CAMPUS_LON?.trim() || undefined);
  return read.kind === 'cell' ? read.cell : undefined;
}

/**
 * The cell of a request: the caller's place, or the default when the caller sent none.
 * Throws 400 `VALIDATION_FAILED` that names each bad value. A bad value never falls back to the default.
 */
export function placeFor(
  query: { lat?: string | undefined; lon?: string | undefined } | undefined,
  fallback: Cell | undefined,
): { cell: Cell; place: PlaceSource } {
  const asked = readCell(query?.lat, query?.lon);
  if (asked.kind === 'cell') return { cell: asked.cell, place: 'query' };
  if (asked.kind === 'invalid') {
    throw new HttpError(400, 'VALIDATION_FAILED', 'Send lat and lon together, as decimal degrees.', { fields: asked.fields });
  }
  if (fallback) return { cell: fallback, place: 'default' };
  throw new HttpError(400, 'VALIDATION_FAILED', 'Send lat and lon. No default place is set.', {
    fields: { lat: REQUIRED, lon: REQUIRED },
  });
}

/** Why Open-Meteo gave no reading. The reason goes to the log. The message never does. */
export class UpstreamError extends Error {
  reason: 'timeout' | 'network' | 'status' | 'body';
  status?: number;

  constructor(reason: UpstreamError['reason'], status?: number) {
    super(`open-meteo: ${reason}`);
    this.name = 'UpstreamError';
    this.reason = reason;
    if (status !== undefined) this.status = status;
  }
}

class CacheTimeout extends Error {
  constructor() {
    super('weather cache: no answer in time');
    this.name = 'CacheTimeout';
  }
}

/**
 * Settles with `work`, or rejects with `onTimeout()` after `ms`. The race ends the wait even when
 * `work` never settles, which is what a slow table or a transport that ignores its abort signal does.
 */
function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const errorName = (err: unknown) => (err instanceof Error ? err.name : 'unknown');

export function conditionFromCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code >= 1 && code <= 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95 && code <= 99) return 'Thunderstorm';
  return 'Unknown';
}

/** 10 when it is below 10°C, or night at the place: from 22:00 until 06:00 by its own clock. */
export function coldTip(tempC: number, now: Date, utcOffsetSeconds: number): 0 | 10 {
  // The offset comes with the reading, so the hour needs no time zone data.
  const hour = new Date(now.getTime() + utcOffsetSeconds * 1000).getUTCHours();
  return tempC < 10 || hour >= 22 || hour < 6 ? 10 : 0;
}

/**
 * Serves a reading younger than 15 minutes from the cache. Otherwise fetches, writes and answers.
 * When the fetch fails, a reading up to 3 hours old is served as stale. With none, 503.
 * A cache error, or a cache call that runs out of time, never fails the request.
 *
 * `trace` ties the log lines to the request and says where the cell came from. No line holds the cell.
 */
export async function getWeather(
  deps: WeatherDeps,
  cell: Cell,
  now: Date,
  trace: { requestId?: string | undefined; place?: PlaceSource } = {},
): Promise<WeatherAnswer> {
  const { requestId, place } = trace;
  const started = Date.now();
  const cacheTimeout = () => new CacheTimeout();
  // The first cache error of the request. When the table is down, the read and the write both fail.
  let cacheError: { cacheError: 'get' | 'put'; cacheErrorName: string } | undefined;

  // `upstreamMs` is the Open-Meteo call alone, so only a miss has one.
  const answer = (reading: Reading, cache: 'hit' | 'miss' | 'stale', upstreamMs?: number): WeatherAnswer => {
    log('weather.fetch', { cache, place, ms: Date.now() - started, upstreamMs, ...cacheError, requestId });
    // coldTip depends on the hour, so it is computed on every call and never cached.
    return {
      tempC: reading.tempC,
      condition: reading.condition,
      coldTip: coldTip(reading.tempC, now, reading.utcOffsetSeconds),
      at: reading.fetchedAt,
    };
  };

  let cached: Reading | undefined;
  try {
    cached = await withTimeout(deps.cache.get(cell), deps.cacheTimeoutMs, cacheTimeout);
  } catch (err) {
    cacheError = { cacheError: 'get', cacheErrorName: errorName(err) };
  }
  // NaN for a fetchedAt that is not a date. NaN is neither fresh nor usable as stale.
  const ageMs = cached ? now.getTime() - Date.parse(cached.fetchedAt) : Number.NaN;
  if (cached && ageMs < FRESH_MS) return answer(cached, 'hit');

  let fresh: Reading;
  const asked = Date.now();
  try {
    const { tempC, weatherCode, utcOffsetSeconds } = await deps.weather.current(cell);
    fresh = { tempC, condition: conditionFromCode(weatherCode), fetchedAt: now.toISOString(), utcOffsetSeconds };
  } catch (err) {
    log('weather.upstream_error', {
      reason: err instanceof UpstreamError ? err.reason : errorName(err),
      ...(err instanceof UpstreamError && err.status !== undefined ? { upstreamStatus: err.status } : {}),
      upstreamMs: Date.now() - asked,
      ms: Date.now() - started,
      ...cacheError,
      requestId,
    });
    if (cached && ageMs <= STALE_MS) return answer(cached, 'stale');
    throw new HttpError(503, 'UPSTREAM_DOWN', 'The weather is not available right now.');
  }
  const upstreamMs = Date.now() - asked;

  try {
    await withTimeout(deps.cache.put(cell, fresh), deps.cacheTimeoutMs, cacheTimeout);
  } catch (err) {
    cacheError ??= { cacheError: 'put', cacheErrorName: errorName(err) };
  }
  return answer(fresh, 'miss', upstreamMs);
}

function readCurrent(body: unknown): { tempC: number; weatherCode: number; utcOffsetSeconds: number } {
  const answer = body as { utc_offset_seconds?: unknown; current?: { temperature_2m?: unknown; weather_code?: unknown } } | null;
  const tempC = answer?.current?.temperature_2m;
  const weatherCode = answer?.current?.weather_code;
  const utcOffsetSeconds = answer?.utc_offset_seconds;
  const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  if (!isNumber(tempC) || !isNumber(weatherCode) || !isNumber(utcOffsetSeconds)) throw new UpstreamError('body');
  return { tempC, weatherCode, utcOffsetSeconds };
}

/** The real adapter. One timer covers the request and the read of the body. */
export function openMeteoPort(deps: { fetch: typeof fetch; timeoutMs: number }): WeatherPort {
  const { fetch: send, timeoutMs } = deps;

  return {
    async current(cell) {
      // The rounded values of the cell. `timezone=auto` makes the answer carry `utc_offset_seconds`.
      const url =
        'https://api.open-meteo.com/v1/forecast' +
        `?latitude=${cell.lat.toFixed(1)}&longitude=${cell.lon.toFixed(1)}&current=temperature_2m,weather_code&timezone=auto`;

      const controller = new AbortController();
      const request = async () => {
        let res: Response;
        try {
          res = await send(url, { signal: controller.signal });
        } catch {
          throw new UpstreamError('network');
        }
        if (!res.ok) throw new UpstreamError('status', res.status);
        let body: unknown;
        try {
          body = await res.json();
        } catch {
          throw new UpstreamError('body');
        }
        return readCurrent(body);
      };

      try {
        return await withTimeout(request(), timeoutMs, () => new UpstreamError('timeout'));
      } finally {
        // Tells the transport to stop. The race above has already ended the wait, because a
        // transport may ignore the signal.
        controller.abort();
      }
    },
  };
}

const cacheKey = (cell: Cell) => ({ PK: { S: `WEATHER#${cell.id}` }, SK: { S: 'LATEST' } });

/** The real cache. GetItem and PutItem on the `WEATHER#<cell id>` item, which is all the role allows. */
export function dynamoCachePort(deps: { client: Pick<DynamoDBClient, 'send'>; tableName: string }): CachePort {
  const { client, tableName } = deps;

  return {
    async get(cell) {
      const out = await client.send(new GetItemCommand({ TableName: tableName, Key: cacheKey(cell) }));
      // Number(undefined) is NaN, so an item with no number in tempC or in utcOffsetSeconds is no reading.
      const tempC = Number(out.Item?.tempC?.N);
      const utcOffsetSeconds = Number(out.Item?.utcOffsetSeconds?.N);
      const condition = out.Item?.condition?.S;
      const fetchedAt = out.Item?.fetchedAt?.S;
      if (!Number.isFinite(tempC) || !Number.isFinite(utcOffsetSeconds) || !condition || !fetchedAt) return undefined;
      return { tempC, condition, fetchedAt, utcOffsetSeconds };
    },
    async put(cell, value) {
      await client.send(
        new PutItemCommand({
          TableName: tableName,
          Item: {
            ...cacheKey(cell),
            tempC: { N: String(value.tempC) },
            condition: { S: value.condition },
            fetchedAt: { S: value.fetchedAt },
            utcOffsetSeconds: { N: String(value.utcOffsetSeconds) },
            // An epoch second, for the table to delete by once its time to live is turned on.
            ttl: { N: String(Math.floor(Date.parse(value.fetchedAt) / 1000) + TTL_S) },
          },
        }),
      );
    },
  };
}
