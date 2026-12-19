// GET /v1/assist/weather: the campus reading from Open-Meteo, cached in the table for 15 minutes.
// A person sees the last reading or a clear 503. Every wait here has a timer, so none of them can
// outlast the function's own timeout.
import { GetItemCommand, PutItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { HttpError } from './http';
import { log } from './log';

export type Reading = { tempC: number; condition: string; fetchedAt: string };
export type WeatherAnswer = { tempC: number; condition: string; coldTip: 0 | 10; at: string };

/** The adapter holds the place. */
export interface WeatherPort {
  current(): Promise<{ tempC: number; weatherCode: number }>;
}
export interface CachePort {
  get(campus: string): Promise<Reading | undefined>;
  put(campus: string, value: Reading): Promise<void>;
}
export type WeatherDeps = { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number };

const FRESH_MS = 15 * 60_000;
const STALE_MS = 3 * 60 * 60_000;
const IST_OFFSET_MS = 5.5 * 60 * 60_000;

/** Why Open-Meteo gave no reading. The reason goes to the log. The message never does. */
export class UpstreamError extends Error {
  reason: 'timeout' | 'network' | 'status' | 'body' | 'config';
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

/** 10 when it is below 10°C, or night in India: from 22:00 until 06:00. */
export function coldTip(tempC: number, now: Date): 0 | 10 {
  // Asia/Kolkata is UTC+05:30 all year, so the hour needs no time zone data.
  const hour = new Date(now.getTime() + IST_OFFSET_MS).getUTCHours();
  return tempC < 10 || hour >= 22 || hour < 6 ? 10 : 0;
}

/**
 * Serves a reading younger than 15 minutes from the cache. Otherwise fetches, writes and answers.
 * When the fetch fails, a reading up to 3 hours old is served as stale. With none, 503.
 * A cache error, or a cache call that runs out of time, never fails the request.
 *
 * `requestId` is not in the plan's signature. It ties the log lines to the request.
 */
export async function getWeather(deps: WeatherDeps, campus: string, now: Date, requestId?: string): Promise<WeatherAnswer> {
  const started = Date.now();
  const cacheTimeout = () => new CacheTimeout();
  // The first cache error of the request. When the table is down, the read and the write both fail.
  let cacheError: { cacheError: 'get' | 'put'; cacheErrorName: string } | undefined;

  const answer = (reading: Reading, cache: 'hit' | 'miss' | 'stale'): WeatherAnswer => {
    log('weather.fetch', { cache, ms: Date.now() - started, ...cacheError, requestId });
    // coldTip depends on the hour, so it is computed on every call and never cached.
    return { tempC: reading.tempC, condition: reading.condition, coldTip: coldTip(reading.tempC, now), at: reading.fetchedAt };
  };

  let cached: Reading | undefined;
  try {
    cached = await withTimeout(deps.cache.get(campus), deps.cacheTimeoutMs, cacheTimeout);
  } catch (err) {
    cacheError = { cacheError: 'get', cacheErrorName: errorName(err) };
  }
  // NaN for a fetchedAt that is not a date. NaN is neither fresh nor usable as stale.
  const ageMs = cached ? now.getTime() - Date.parse(cached.fetchedAt) : Number.NaN;
  if (cached && ageMs < FRESH_MS) return answer(cached, 'hit');

  let fresh: Reading;
  try {
    const { tempC, weatherCode } = await deps.weather.current();
    fresh = { tempC, condition: conditionFromCode(weatherCode), fetchedAt: now.toISOString() };
  } catch (err) {
    log('weather.upstream_error', {
      reason: err instanceof UpstreamError ? err.reason : errorName(err),
      ...(err instanceof UpstreamError && err.status !== undefined ? { upstreamStatus: err.status } : {}),
      ms: Date.now() - started,
      ...cacheError,
      requestId,
    });
    if (cached && ageMs <= STALE_MS) return answer(cached, 'stale');
    throw new HttpError(503, 'UPSTREAM_DOWN', 'The weather is not available right now.');
  }

  try {
    await withTimeout(deps.cache.put(campus, fresh), deps.cacheTimeoutMs, cacheTimeout);
  } catch (err) {
    cacheError ??= { cacheError: 'put', cacheErrorName: errorName(err) };
  }
  return answer(fresh, 'miss');
}

function readCurrent(body: unknown): { tempC: number; weatherCode: number } {
  const current = (body as { current?: { temperature_2m?: unknown; weather_code?: unknown } } | null)?.current;
  const tempC = current?.temperature_2m;
  const weatherCode = current?.weather_code;
  if (typeof tempC !== 'number' || !Number.isFinite(tempC) || typeof weatherCode !== 'number' || !Number.isFinite(weatherCode)) {
    throw new UpstreamError('body');
  }
  return { tempC, weatherCode };
}

/** The real adapter. One timer covers the request and the read of the body. */
export function openMeteoPort(deps: { fetch: typeof fetch; lat: number; lon: number; timeoutMs: number }): WeatherPort {
  const { fetch: send, lat, lon, timeoutMs } = deps;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`;

  return {
    async current() {
      // A missing CAMPUS_LAT or CAMPUS_LON must not become a request for some other place.
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new UpstreamError('config');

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

const cacheKey = (campus: string) => ({ PK: { S: `WEATHER#${campus}` }, SK: { S: 'LATEST' } });

/** The real cache. GetItem and PutItem on the `WEATHER#<campus>` item, which is all the role allows. */
export function dynamoCachePort(deps: { client: Pick<DynamoDBClient, 'send'>; tableName: string }): CachePort {
  const { client, tableName } = deps;

  return {
    async get(campus) {
      const out = await client.send(new GetItemCommand({ TableName: tableName, Key: cacheKey(campus) }));
      // Number(undefined) is NaN, so an item with no number in tempC is no reading.
      const tempC = Number(out.Item?.tempC?.N);
      const condition = out.Item?.condition?.S;
      const fetchedAt = out.Item?.fetchedAt?.S;
      if (!Number.isFinite(tempC) || !condition || !fetchedAt) return undefined;
      return { tempC, condition, fetchedAt };
    },
    async put(campus, value) {
      await client.send(
        new PutItemCommand({
          TableName: tableName,
          Item: {
            ...cacheKey(campus),
            tempC: { N: String(value.tempC) },
            condition: { S: value.condition },
            fetchedAt: { S: value.fetchedAt },
          },
        }),
      );
    },
  };
}
