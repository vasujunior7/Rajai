import { GetItemCommand, PutItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler } from '../src/http';
import { buildRoutes, realDeps } from '../src/index';
import {
  coldTip,
  conditionFromCode,
  defaultCell,
  dynamoCachePort,
  getWeather,
  openMeteoPort,
  readCell,
  type CachePort,
  type Cell,
  type WeatherPort,
} from '../src/weather';

const EMAIL = 'asha@example.org';
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.test-payload.test-signature';
const ID_CLAIMS = { sub: 'user-1', email: EMAIL, name: 'Asha', token_use: 'id' };
const MIN = 60_000;
const HOUR = 60 * MIN;

// Public landmarks as a caller sends them, never a campus. The fixture was recorded for the cell of PLACE.
const PLACE = { lat: '28.61', lon: '77.21' };
const ELSEWHERE = { lat: '18.92', lon: '72.83' };
const FAR_WEST = { lat: '37.82', lon: '-122.48' };
/** India is UTC+05:30 all year. */
const IST_OFFSET = 19800;
/** The offset of FAR_WEST in December, UTC-08:00. */
const FAR_WEST_OFFSET = -28800;
const RECORDED = readFileSync(new URL('./fixtures/open-meteo.json', import.meta.url), 'utf8');

type Reading = { tempC: number; condition: string; fetchedAt: string; utcOffsetSeconds: number };
type Deps = { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number };

/** The cell of a place. `readCell` is the only function that makes one, so the tests use it too. */
function cellAt(place: { lat: string; lon: string }): Cell {
  const read = readCell(place.lat, place.lon);
  if (read.kind !== 'cell') throw new Error(`test setup: ${place.lat},${place.lon} is not a place`);
  return read.cell;
}
/** The cell of PLACE. Its id is 28.6,77.2. */
const here = () => cellAt(PLACE);

/** A wall-clock time in India on the day of the freeze. */
const ist = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+05:30`);
const NOW = ist('14:00');
/** A fetch time that long before NOW, for the cases that call getWeather with a fixed clock. */
const before = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
/** A fetch time that long before the real clock, for the cases that go through the route. */
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const never = <T>() => new Promise<T>(() => {});

// What the fake weather port answers. WMO code 3 is Cloudy.
const FRESH = { tempC: 21.5, weatherCode: 3, utcOffsetSeconds: IST_OFFSET };

function weatherPort(answer: 'answers' | 'throws' = 'answers') {
  return {
    current: vi.fn(async (_cell: Cell) => {
      if (answer === 'throws') throw new Error('open-meteo is down');
      return FRESH;
    }),
  } satisfies WeatherPort;
}

function cachePort(stored?: Reading) {
  return {
    get: vi.fn(async (_cell: Cell): Promise<Reading | undefined> => stored),
    put: vi.fn(async (_cell: Cell, _value: Reading): Promise<void> => undefined),
  } satisfies CachePort;
}

/** A cache that keeps what is put, one item per cell id, as the table does. */
function memoryCache() {
  const items = new Map<string, Reading>();
  return {
    items,
    get: vi.fn(async (cell: Cell): Promise<Reading | undefined> => items.get(cell.id)),
    put: vi.fn(async (cell: Cell, value: Reading): Promise<void> => void items.set(cell.id, value)),
  } satisfies CachePort & { items: Map<string, Reading> };
}

type FetchImpl = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;
function fetchStub(impl: FetchImpl) {
  const mock = vi.fn(impl);
  return { mock, fetch: mock as unknown as typeof fetch };
}
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** An HTTP API v2 event as API Gateway sends it after the JWT authorizer passes. */
function apiEvent(method: string, path: string, claims: Record<string, string>, query?: Record<string, string>) {
  return {
    version: '2.0',
    routeKey: `${method} /v1/assist/{proxy+}`,
    rawPath: path,
    rawQueryString: query ? new URLSearchParams(query).toString() : '',
    // API Gateway leaves the key out when the request has no query string.
    ...(query ? { queryStringParameters: query } : {}),
    headers: { authorization: `Bearer ${TOKEN}` },
    isBase64Encoded: false,
    requestContext: {
      requestId: 'req-123',
      http: { method, path },
      authorizer: { jwt: { claims, scopes: [] } },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

type Answer = Record<string, unknown> & {
  error?: { code: string; message: string; requestId: string; fields?: Record<string, string> };
};
type From = { query?: Record<string, string>; defaultCell?: Cell };

/**
 * Calls the weather route through the real route table, built with the ports the test passes.
 * The caller sends PLACE and the stack has no default place, unless the test says otherwise.
 */
async function callWeather(deps: Deps, claims: Record<string, string> = ID_CLAIMS, from: From = { query: PLACE }) {
  const handle = createHandler(buildRoutes(deps, from.defaultCell));
  const res = await handle(apiEvent('GET', '/v1/assist/weather', claims, from.query));
  return { status: res.statusCode, body: JSON.parse(res.body ?? 'null') as Answer };
}

let written: string[];
const lines = () => written.map((line) => JSON.parse(line) as Record<string, unknown>);
const fetchLines = () => lines().filter((line) => line.event === 'weather.fetch');
const upstreamErrorLines = () => lines().filter((line) => line.event === 'weather.upstream_error');
const requestLines = () => lines().filter((line) => line.event === 'http.request');

beforeEach(() => {
  written = [];
  vi.stubEnv('STAGE', 'test');
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void written.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('getWeather, the 15-minute cache', () => {
  it('serves a reading 14 minutes 59 seconds old and calls the weather port 0 times', async () => {
    const stored = { tempC: 18, condition: 'Clear', fetchedAt: before(15 * MIN - 1000), utcOffsetSeconds: IST_OFFSET };
    const weather = weatherPort();
    const cache = cachePort(stored);

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, here(), NOW);

    expect(answer).toEqual({ tempC: 18, condition: 'Clear', coldTip: 0, at: stored.fetchedAt });
    expect(weather.current).toHaveBeenCalledTimes(0);
    expect(cache.put).toHaveBeenCalledTimes(0);
    expect(cache.get).toHaveBeenCalledWith(here());
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'hit' });
  });

  it('calls the weather port once and writes the cache once for a reading 15 minutes old', async () => {
    const weather = weatherPort();
    const cache = cachePort({ tempC: 18, condition: 'Clear', fetchedAt: before(15 * MIN), utcOffsetSeconds: IST_OFFSET });

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, here(), NOW);

    expect(weather.current).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledWith(here(), {
      tempC: 21.5,
      condition: 'Cloudy',
      fetchedAt: NOW.toISOString(),
      utcOffsetSeconds: IST_OFFSET,
    });
    expect(answer).toEqual({ tempC: 21.5, condition: 'Cloudy', coldTip: 0, at: NOW.toISOString() });
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss' });
  });

  it('calls the weather port once with no reading, and the answer has now as its at', async () => {
    const weather = weatherPort();
    const cache = cachePort();

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, here(), NOW);

    expect(weather.current).toHaveBeenCalledTimes(1);
    expect(answer.at).toBe(NOW.toISOString());
    expect(answer).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
  });
});

describe('GET /v1/assist/weather when Open-Meteo fails', () => {
  it('answers 200 with the old at and logs stale when the weather port throws and the reading is 2 hours old', async () => {
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(2 * HOUR), utcOffsetSeconds: IST_OFFSET };

    const { status, body } = await callWeather({ weather: weatherPort('throws'), cache: cachePort(stored), cacheTimeoutMs: 1000 });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 17, condition: 'Fog', at: stored.fetchedAt });
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'stale' });
  });

  it('answers 503 UPSTREAM_DOWN when the weather port throws and the reading is 4 hours old', async () => {
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(4 * HOUR), utcOffsetSeconds: IST_OFFSET };

    const { status, body } = await callWeather({ weather: weatherPort('throws'), cache: cachePort(stored), cacheTimeoutMs: 1000 });

    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: 'UPSTREAM_DOWN', requestId: 'req-123' });
    expect(body).not.toHaveProperty('tempC');
  });

  it('answers 503 UPSTREAM_DOWN when the weather port throws and no reading exists', async () => {
    const { status, body } = await callWeather({ weather: weatherPort('throws'), cache: cachePort(), cacheTimeoutMs: 1000 });

    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: 'UPSTREAM_DOWN', requestId: 'req-123' });
  });
});

describe('GET /v1/assist/weather when the cache fails', () => {
  it('answers 200 with the fresh reading and logs cacheError get when cache.get throws and the weather port answers', async () => {
    const cache = { ...cachePort(), get: vi.fn(async (): Promise<Reading | undefined> => Promise.reject(new Error('table is down'))) };

    const { status, body } = await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 1000 });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'get' });
  });

  it('answers 200 with the fresh reading and logs cacheError put when cache.put throws', async () => {
    const cache = { ...cachePort(), put: vi.fn(async (): Promise<void> => Promise.reject(new Error('table is down'))) };

    const { status, body } = await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 1000 });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'put' });
  });

  it('answers 503 UPSTREAM_DOWN when cache.get throws and the weather port throws', async () => {
    const cache = { ...cachePort(), get: vi.fn(async (): Promise<Reading | undefined> => Promise.reject(new Error('table is down'))) };

    const { status, body } = await callWeather({ weather: weatherPort('throws'), cache, cacheTimeoutMs: 1000 });

    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: 'UPSTREAM_DOWN', requestId: 'req-123' });
  });

  it('answers 200 with the fresh reading in under 500 ms and logs cacheError get when cache.get never answers', async () => {
    const cache = { ...cachePort(), get: vi.fn(() => never<Reading | undefined>()) };

    const started = performance.now();
    const { status, body } = await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 50 });
    const elapsed = performance.now() - started;

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
    expect(elapsed).toBeLessThan(500);
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'get' });
  });

  it('answers 200 with the fresh reading in under 500 ms and logs cacheError put when cache.put never answers', async () => {
    const cache = { ...cachePort(), put: vi.fn(() => never<void>()) };

    const started = performance.now();
    const { status, body } = await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 50 });
    const elapsed = performance.now() - started;

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
    expect(elapsed).toBeLessThan(500);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'put' });
  });
});

describe('GET /v1/assist/weather in the real route table', () => {
  it('answers 200 with a number in tempC to an ID token, and then 401 to an access token', async () => {
    const deps = { weather: weatherPort(), cache: cachePort(), cacheTimeoutMs: 1000 };

    const ok = await callWeather(deps);
    expect(ok.status).toBe(200);
    expect(typeof ok.body.tempC).toBe('number');
    expect(Object.keys(ok.body).sort()).toEqual(['at', 'coldTip', 'condition', 'tempC']);

    const refused = await callWeather(deps, { ...ID_CLAIMS, token_use: 'access' });
    expect(refused.status).toBe(401);
    expect(refused.body.error).toMatchObject({ code: 'UNAUTHENTICATED' });
    // The access token never reached the ports: one call each, from the ID token.
    expect(deps.weather.current).toHaveBeenCalledTimes(1);
    expect(deps.cache.get).toHaveBeenCalledTimes(1);
  });
});

describe('openMeteoPort', () => {
  it('treats upstream JSON with no current as a throw', async () => {
    const { fetch } = fetchStub(async () => jsonResponse({ latitude: 28.576448, longitude: 77.18678, utc_offset_seconds: 19800, elevation: 217 }));
    const port = openMeteoPort({ fetch, timeoutMs: 1000 });

    await expect(port.current(here())).rejects.toMatchObject({ name: 'UpstreamError', reason: 'body' });

    // The route handles it as any other throw of the port: no reading to fall back on, so 503.
    const { status, body } = await callWeather({ weather: port, cache: cachePort(), cacheTimeoutMs: 1000 });
    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: 'UPSTREAM_DOWN' });
  });

  it('rejects in under 500 ms when fetch never answers and ignores the abort signal', async () => {
    let signal: AbortSignal | undefined;
    const { fetch } = fetchStub((_input, init) => {
      signal = init?.signal;
      return never<Response>();
    });
    const port = openMeteoPort({ fetch, timeoutMs: 50 });

    const started = performance.now();
    await expect(port.current(here())).rejects.toMatchObject({ name: 'UpstreamError', reason: 'timeout' });
    const elapsed = performance.now() - started;

    // The timer ended the wait, not an early throw.
    expect(elapsed).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(500);
    // The transport was also told to stop, whether or not it listens.
    expect(signal?.aborted).toBe(true);
  });

  it('rejects in under 500 ms when the body never finishes', async () => {
    const { fetch } = fetchStub(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              // The first bytes arrive and the stream is never closed.
              controller.enqueue(new TextEncoder().encode('{"current":'));
            },
          }),
          { status: 200 },
        ),
    );
    const port = openMeteoPort({ fetch, timeoutMs: 50 });

    const started = performance.now();
    await expect(port.current(here())).rejects.toMatchObject({ name: 'UpstreamError', reason: 'timeout' });
    const elapsed = performance.now() - started;

    expect(elapsed).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(500);
  });

  it('rejects when fetch answers status 500', async () => {
    const { fetch } = fetchStub(async () => jsonResponse({ error: true, reason: 'internal' }, 500));
    const port = openMeteoPort({ fetch, timeoutMs: 1000 });

    await expect(port.current(here())).rejects.toMatchObject({ name: 'UpstreamError', reason: 'status', status: 500 });
  });

  it('parses the recorded fixture to a number and a known condition', async () => {
    const { fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));

    const reading = await openMeteoPort({ fetch, timeoutMs: 1000 }).current(here());

    expect(typeof reading.tempC).toBe('number');
    expect(reading).toEqual({ tempC: 11.8, weatherCode: 3, utcOffsetSeconds: 19800 });
    expect(['Clear', 'Cloudy', 'Fog', 'Rain', 'Snow', 'Thunderstorm']).toContain(conditionFromCode(reading.weatherCode));
    expect(conditionFromCode(reading.weatherCode)).toBe('Cloudy');
  });
});

describe('the weather route with the limits of realDeps, which the deployed handler uses', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const recordedAfter = (ms: number) => () =>
    new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(RECORDED, { status: 200 })), ms));
  const emptyTable = () => ({ send: async () => ({}) }) as unknown as DynamoDBClient;
  const silentTable = () => ({ send: () => never() }) as unknown as DynamoDBClient;
  const call = (ports: { fetch: typeof fetch; client: DynamoDBClient }) => callWeather(realDeps({ ...ports, tableName: 'oddjobs-test' }));

  it('answers 200 when Open-Meteo takes 3 s, and logs that time as upstreamMs', async () => {
    const answer = call({ fetch: fetchStub(recordedAfter(3000)).fetch, client: emptyTable() });
    await vi.advanceTimersByTimeAsync(3000);

    const { status, body } = await answer;
    expect(status).toBe(200);
    expect(body.tempC).toBe(11.8);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', upstreamMs: 3000, ms: 3000 });
  });

  it('answers 503 at 3.5 s and not before when Open-Meteo never answers, and logs the timeout with upstreamMs', async () => {
    let settled = false;
    const answer = call({ fetch: fetchStub(() => never<Response>()).fetch, client: emptyTable() }).finally(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(3499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const { status, body } = await answer;
    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: 'UPSTREAM_DOWN' });
    expect(upstreamErrorLines()[0]).toMatchObject({ reason: 'timeout', upstreamMs: 3500, ms: 3500 });
  });

  it('answers 503 at 4.5 s when neither the table nor Open-Meteo answers, and logs 3.5 s as upstreamMs', async () => {
    const answer = call({ fetch: fetchStub(() => never<Response>()).fetch, client: silentTable() });
    // The read of the table gives up at 1 s, and Open-Meteo 3.5 s after that.
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(3500);

    const { status } = await answer;
    expect(status).toBe(503);
    expect(upstreamErrorLines()[0]).toMatchObject({ reason: 'timeout', upstreamMs: 3500, ms: 4500 });
  });

  it('answers at 5.4 s when the table never answers and Open-Meteo takes 3.4 s, inside the 10 s of the function', async () => {
    const answer = call({ fetch: fetchStub(recordedAfter(3400)).fetch, client: silentTable() });
    // The read of the table gives up at 1 s, Open-Meteo answers 3.4 s later, and the write gives up after 1 s more.
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(3400);
    await vi.advanceTimersByTimeAsync(1000);

    const { status } = await answer;
    expect(status).toBe(200);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'get', cacheErrorName: 'CacheTimeout', upstreamMs: 3400, ms: 5400 });
  });
});

describe('conditionFromCode', () => {
  it('maps 85 and 86 to Snow', () => {
    expect(conditionFromCode(85)).toBe('Snow');
    expect(conditionFromCode(86)).toBe('Snow');
  });

  it('maps 4 to Unknown', () => {
    expect(conditionFromCode(4)).toBe('Unknown');
  });
});

describe('coldTip', () => {
  it('is 10 at 9.9 degrees at 14:00 IST', () => {
    expect(coldTip(9.9, ist('14:00'), IST_OFFSET)).toBe(10);
  });

  it('is 0 at 10 degrees at 14:00 IST', () => {
    expect(coldTip(10, ist('14:00'), IST_OFFSET)).toBe(0);
  });

  it('is 10 at 15 degrees at 22:00 IST', () => {
    expect(coldTip(15, ist('22:00'), IST_OFFSET)).toBe(10);
  });

  it('is 10 at 15 degrees at 05:59 IST', () => {
    expect(coldTip(15, ist('05:59'), IST_OFFSET)).toBe(10);
  });

  it('is 0 at 15 degrees at 06:00 IST', () => {
    expect(coldTip(15, ist('06:00'), IST_OFFSET)).toBe(0);
  });
});

// The cases below are not rows of the plan's table. They pin the plan's decisions and the log lines.
describe('weather, beyond the table', () => {
  it('maps every band of the WMO code table as the plan lists it', () => {
    const bands: Array<[string, number[]]> = [
      ['Clear', [0]],
      ['Cloudy', [1, 2, 3]],
      ['Fog', [45, 48]],
      ['Rain', [51, 55, 61, 67, 80, 81, 82]],
      ['Snow', [71, 75, 77, 85, 86]],
      ['Thunderstorm', [95, 96, 99]],
      ['Unknown', [-1, 4, 44, 46, 47, 49, 50, 68, 70, 78, 79, 83, 84, 87, 94, 100, Number.NaN]],
    ];
    for (const [condition, codes] of bands) {
      for (const code of codes) expect([code, conditionFromCode(code)]).toEqual([code, condition]);
    }
  });

  it('keeps coldTip at 10 through the night, at 21:59 off, at 02:00 on', () => {
    expect(coldTip(15, ist('21:59'), IST_OFFSET)).toBe(0);
    expect(coldTip(15, ist('23:59'), IST_OFFSET)).toBe(10);
    expect(coldTip(15, ist('00:00'), IST_OFFSET)).toBe(10);
    expect(coldTip(15, ist('02:00'), IST_OFFSET)).toBe(10);
  });

  it('computes coldTip on every call, also for a cached reading', async () => {
    const stored = { tempC: 15, condition: 'Clear', fetchedAt: before(5 * MIN), utcOffsetSeconds: IST_OFFSET };
    const deps = { weather: weatherPort(), cache: cachePort(stored), cacheTimeoutMs: 1000 };

    expect((await getWeather(deps, here(), NOW)).coldTip).toBe(0);

    const night = ist('22:30');
    const sameReading = { ...stored, fetchedAt: new Date(night.getTime() - 5 * MIN).toISOString() };
    const atNight = await getWeather({ ...deps, cache: cachePort(sameReading) }, here(), night);
    expect(atNight.coldTip).toBe(10);
  });

  it('serves a reading exactly 3 hours old as stale, and not one a second older', async () => {
    const at3h = { tempC: 17, condition: 'Fog', fetchedAt: before(3 * HOUR), utcOffsetSeconds: IST_OFFSET };
    const answer = await getWeather({ weather: weatherPort('throws'), cache: cachePort(at3h), cacheTimeoutMs: 1000 }, here(), NOW);
    expect(answer.at).toBe(at3h.fetchedAt);

    const older = { ...at3h, fetchedAt: before(3 * HOUR + 1000), utcOffsetSeconds: IST_OFFSET };
    await expect(
      getWeather({ weather: weatherPort('throws'), cache: cachePort(older), cacheTimeoutMs: 1000 }, here(), NOW),
    ).rejects.toMatchObject({ name: 'HttpError', status: 503, code: 'UPSTREAM_DOWN' });
  });

  it('writes one weather.fetch line with cache, ms, requestId and stage, and no email, name or token', async () => {
    const { status } = await callWeather({ weather: weatherPort(), cache: cachePort(), cacheTimeoutMs: 1000 });
    expect(status).toBe(200);

    expect(fetchLines()).toHaveLength(1);
    const line = fetchLines()[0] ?? {};
    expect(line).toMatchObject({ event: 'weather.fetch', cache: 'miss', requestId: 'req-123', stage: 'test' });
    expect(typeof line.ms).toBe('number');
    expect(line).not.toHaveProperty('cacheError');

    expect(lines().filter((l) => l.event === 'http.request')).toHaveLength(1);
    for (const text of written) {
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain('Asha');
    }
  });

  it('logs no upstreamMs on a hit, because Open-Meteo was not asked', async () => {
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(MIN), utcOffsetSeconds: IST_OFFSET };

    await callWeather({ weather: weatherPort(), cache: cachePort(stored), cacheTimeoutMs: 1000 });

    expect(fetchLines()[0]).toMatchObject({ cache: 'hit' });
    expect(fetchLines()[0]).not.toHaveProperty('upstreamMs');
  });

  it('logs why the upstream call failed, on a 503 and on a stale answer, without a weather.fetch line on the 503', async () => {
    const down = await callWeather({ weather: weatherPort('throws'), cache: cachePort(), cacheTimeoutMs: 1000 });
    expect(down.status).toBe(503);
    expect(upstreamErrorLines()).toHaveLength(1);
    expect(upstreamErrorLines()[0]).toMatchObject({ reason: 'Error', requestId: 'req-123', stage: 'test' });
    expect(typeof upstreamErrorLines()[0]?.ms).toBe('number');
    expect(fetchLines()).toHaveLength(0);
    // The thrown message can quote the request, so it stays out of the log.
    for (const text of written) expect(text).not.toContain('open-meteo is down');

    written.length = 0;
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(2 * HOUR), utcOffsetSeconds: IST_OFFSET };
    const { fetch } = fetchStub(async () => jsonResponse({ error: true }, 502));
    const port = openMeteoPort({ fetch, timeoutMs: 1000 });
    const stale = await callWeather({ weather: port, cache: cachePort(stored), cacheTimeoutMs: 1000 });
    expect(stale.status).toBe(200);
    expect(upstreamErrorLines()).toHaveLength(1);
    expect(upstreamErrorLines()[0]).toMatchObject({ reason: 'status', upstreamStatus: 502 });
    expect(fetchLines()[0]).toMatchObject({ cache: 'stale' });
  });

  it('names the cache error on the weather.fetch line, and keeps the first one when both calls fail', async () => {
    const failing = async (): Promise<never> => {
      const err = new Error('User is not authorized to perform dynamodb:GetItem');
      err.name = 'AccessDeniedException';
      throw err;
    };
    const cache = { get: vi.fn(failing), put: vi.fn(failing) } satisfies CachePort;

    const { status } = await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 1000 });

    expect(status).toBe(200);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', cacheError: 'get', cacheErrorName: 'AccessDeniedException' });
    for (const text of written) expect(text).not.toContain('not authorized');
  });

  it('asks Open-Meteo for the current temperature, weather code and time zone of the cell, with an abort signal', async () => {
    const { mock, fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));

    await openMeteoPort({ fetch, timeoutMs: 1000 }).current(here());

    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=28.6&longitude=77.2&current=temperature_2m,weather_code&timezone=auto',
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('has no default place when CAMPUS_LAT or CAMPUS_LON is unset, empty or not a number', () => {
    // A missing or broken setting must not become a request for some other place: 0 is a real latitude.
    expect(defaultCell({})).toBeUndefined();
    expect(defaultCell({ CAMPUS_LAT: '', CAMPUS_LON: '' })).toBeUndefined();
    expect(defaultCell({ CAMPUS_LAT: ' ', CAMPUS_LON: '77.21' })).toBeUndefined();
    expect(defaultCell({ CAMPUS_LON: '77.21' })).toBeUndefined();
    expect(defaultCell({ CAMPUS_LAT: 'north', CAMPUS_LON: '77.21' })).toBeUndefined();
    expect(defaultCell({ CAMPUS_LAT: '28.61', CAMPUS_LON: '181' })).toBeUndefined();
  });

  it('reads the default place from CAMPUS_LAT and CAMPUS_LON as a cell', () => {
    expect(defaultCell({ CAMPUS_LAT: '28.61', CAMPUS_LON: '77.21' })).toEqual(here());
    expect(defaultCell({ CAMPUS_LAT: ' 28.61 ', CAMPUS_LON: '77.21' })?.id).toBe('28.6,77.2');
  });

  it('rejects a reading with no utc_offset_seconds, or with one that is not a number', async () => {
    const current = { temperature_2m: 12, weather_code: 3 };

    const none = fetchStub(async () => jsonResponse({ current }));
    await expect(openMeteoPort({ fetch: none.fetch, timeoutMs: 1000 }).current(here())).rejects.toMatchObject({
      name: 'UpstreamError',
      reason: 'body',
    });

    const text = fetchStub(async () => jsonResponse({ utc_offset_seconds: '19800', current }));
    await expect(openMeteoPort({ fetch: text.fetch, timeoutMs: 1000 }).current(here())).rejects.toMatchObject({ reason: 'body' });

    // The control: with the number, the same body is a reading.
    const ok = fetchStub(async () => jsonResponse({ utc_offset_seconds: 19800, current }));
    await expect(openMeteoPort({ fetch: ok.fetch, timeoutMs: 1000 }).current(here())).resolves.toEqual({
      tempC: 12,
      weatherCode: 3,
      utcOffsetSeconds: 19800,
    });
  });

  it('rejects a reading whose temperature is not a number, a body that is not JSON, and a fetch that fails', async () => {
    const noNumber = fetchStub(async () => jsonResponse({ utc_offset_seconds: 19800, current: { temperature_2m: null, weather_code: 3 } }));
    await expect(openMeteoPort({ fetch: noNumber.fetch, timeoutMs: 1000 }).current(here())).rejects.toMatchObject({ reason: 'body' });

    const notJson = fetchStub(async () => new Response('<html>busy</html>', { status: 200 }));
    await expect(openMeteoPort({ fetch: notJson.fetch, timeoutMs: 1000 }).current(here())).rejects.toMatchObject({ reason: 'body' });

    const offline = fetchStub(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(openMeteoPort({ fetch: offline.fetch, timeoutMs: 1000 }).current(here())).rejects.toMatchObject({ reason: 'network' });
  });
});

// Not a row of the plan's table. The role may touch only WEATHER# keys, so the key shape is pinned here.
describe('dynamoCachePort', () => {
  function fakeTable() {
    const items = new Map<string, unknown>();
    const send = vi.fn(async (command: unknown) => {
      if (command instanceof PutItemCommand) {
        const item = command.input.Item;
        items.set(`${command.input.TableName}|${item?.PK?.S}|${item?.SK?.S}`, item);
        return {};
      }
      if (command instanceof GetItemCommand) {
        const key = command.input.Key;
        return { Item: items.get(`${command.input.TableName}|${key?.PK?.S}|${key?.SK?.S}`) };
      }
      throw new Error('the cache may only call GetItem and PutItem');
    });
    return { items, send, client: { send } as unknown as DynamoDBClient };
  }

  const ITEM_KEY = 'oddjobs-test|WEATHER#28.6,77.2|LATEST';
  const READING = { tempC: 12.5, condition: 'Fog', fetchedAt: '2026-12-20T08:30:00.000Z', utcOffsetSeconds: IST_OFFSET };

  it('writes and reads the WEATHER#<cell id> LATEST item with PutItem and GetItem only', async () => {
    const table = fakeTable();
    const cache = dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' });

    expect(await cache.get(here())).toBeUndefined();
    await cache.put(here(), READING);
    expect(await cache.get(here())).toEqual(READING);
    expect(await cache.get(cellAt(ELSEWHERE))).toBeUndefined();

    expect([...table.items.keys()]).toEqual([ITEM_KEY]);
    expect(table.send).toHaveBeenCalledTimes(4);
  });

  it('reads an item that does not hold a reading as no reading', async () => {
    const table = fakeTable();
    table.items.set(ITEM_KEY, {
      PK: { S: 'WEATHER#28.6,77.2' },
      SK: { S: 'LATEST' },
      tempC: { S: 'warm' },
    });

    expect(await dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' }).get(here())).toBeUndefined();
  });

  it('reads a cached item with no utcOffsetSeconds as no reading', async () => {
    const table = fakeTable();
    const cache = dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' });
    const item = {
      PK: { S: 'WEATHER#28.6,77.2' },
      SK: { S: 'LATEST' },
      tempC: { N: '12.5' },
      condition: { S: 'Fog' },
      fetchedAt: { S: '2026-12-20T08:30:00.000Z' },
    };

    // The control: with the offset, the same item is a reading.
    table.items.set(ITEM_KEY, { ...item, utcOffsetSeconds: { N: '19800' } });
    expect(await cache.get(here())).toEqual(READING);

    table.items.set(ITEM_KEY, item);
    expect(await cache.get(here())).toBeUndefined();

    table.items.set(ITEM_KEY, { ...item, utcOffsetSeconds: { S: '19800' } });
    expect(await cache.get(here())).toBeUndefined();
  });

  it('writes ttl as a number, the epoch second 6 hours after fetchedAt', async () => {
    const table = fakeTable();

    await dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' }).put(here(), READING);

    const item = table.items.get(ITEM_KEY) as Record<string, { N?: string; S?: string }>;
    // fetchedAt is 08:30 UTC, and 6 hours later is 14:30 UTC.
    expect(item.ttl).toEqual({ N: String(Date.UTC(2026, 11, 20, 14, 30, 0) / 1000) });
    expect(item.utcOffsetSeconds).toEqual({ N: '19800' });
    expect(item.fetchedAt).toEqual({ S: '2026-12-20T08:30:00.000Z' });
  });
});

// D3c. The route takes the caller's place and rounds it to a cell of one decimal, about 11 km.
describe('readCell', () => {
  it('rounds each value to one decimal and names the cell <lat>,<lon>', () => {
    expect(readCell('28.6139', '77.2090')).toEqual({ kind: 'cell', cell: { id: '28.6,77.2', lat: 28.6, lon: 77.2 } });
    expect(cellAt(FAR_WEST).id).toBe('37.8,-122.5');
    expect(cellAt({ lat: '90', lon: '-180' }).id).toBe('90.0,-180.0');
    expect(cellAt({ lat: '-90', lon: '180' }).id).toBe('-90.0,180.0');
  });

  it('gives lat=-0.04&lon=0.04 the cell id 0.0,0.0, never -0.0', () => {
    const cell = cellAt({ lat: '-0.04', lon: '0.04' });

    expect(cell.id).toBe('0.0,0.0');
    expect(Object.is(cell.lat, 0)).toBe(true);
    expect(Object.is(cell.lon, 0)).toBe(true);
  });

  it('reads no values as absent, which is not the same as two empty values', () => {
    expect(readCell(undefined, undefined)).toEqual({ kind: 'absent' });
    expect(readCell('', '')).toMatchObject({ kind: 'invalid' });
  });
});

describe("GET /v1/assist/weather for the caller's place", () => {
  /** The real adapter over a counted fetch, so a test can show that nothing went out. */
  function realPort() {
    const { mock, fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));
    const cache = cachePort();
    return { outbound: mock, cache, deps: { weather: openMeteoPort({ fetch, timeoutMs: 1000 }), cache, cacheTimeoutMs: 1000 } };
  }

  /** A refusal: 400 VALIDATION_FAILED that names exactly these fields, with no outbound call and no cache call. */
  async function expectRefused(from: From, named: string[]) {
    const { outbound, cache, deps } = realPort();

    const { status, body } = await callWeather(deps, ID_CLAIMS, from);

    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: 'VALIDATION_FAILED', requestId: 'req-123' });
    expect(Object.keys(body.error?.fields ?? {}).sort()).toEqual(named);
    expect(body).not.toHaveProperty('tempC');
    expect(outbound).toHaveBeenCalledTimes(0);
    expect(cache.get).toHaveBeenCalledTimes(0);
    expect(cache.put).toHaveBeenCalledTimes(0);
    // The router logs the refusal as it logs every request, and nothing else is written.
    expect(lines().map((line) => line.event)).toEqual(['http.request']);
    expect(requestLines()[0]).toMatchObject({ route: 'GET /v1/assist/weather', status: 400, requestId: 'req-123' });
  }

  it('asks Open-Meteo for 28.6 and 77.2 when the caller sends lat=28.6139&lon=77.2090, and the exact values reach no fetch URL and no log line', async () => {
    const { mock, fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));
    const cache = memoryCache();
    const deps = { weather: openMeteoPort({ fetch, timeoutMs: 1000 }), cache, cacheTimeoutMs: 1000 };

    const { status, body } = await callWeather(deps, ID_CLAIMS, { query: { lat: '28.6139', lon: '77.2090' } });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 11.8, condition: 'Cloudy' });
    expect(mock).toHaveBeenCalledTimes(1);
    const url = String(mock.mock.calls[0]?.[0]);
    expect(url).toContain('latitude=28.6&longitude=77.2&');
    expect([...cache.items.keys()]).toEqual(['28.6,77.2']);
    expect(written.length).toBeGreaterThan(0);
    for (const text of [url, ...written]) {
      expect(text).not.toContain('28.61');
      expect(text).not.toContain('77.20');
    }
  });

  it('writes no coordinate and no cell id into any log line, on a miss, a hit, a stale answer and a 503', async () => {
    const cache = memoryCache();
    await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 1000 });
    await callWeather({ weather: weatherPort(), cache, cacheTimeoutMs: 1000 });
    const old = { tempC: 17, condition: 'Fog', fetchedAt: ago(2 * HOUR), utcOffsetSeconds: IST_OFFSET };
    await callWeather({ weather: weatherPort('throws'), cache: cachePort(old), cacheTimeoutMs: 1000 });
    await callWeather({ weather: weatherPort('throws'), cache: cachePort(), cacheTimeoutMs: 1000 });

    expect(fetchLines().map((line) => line.cache)).toEqual(['miss', 'hit', 'stale']);
    expect(upstreamErrorLines()).toHaveLength(2);
    expect(requestLines()).toHaveLength(4);
    // Each line holds only these keys, so a place has no field to sit in. `upstreamMs` is a number of milliseconds.
    for (const line of fetchLines()) {
      const onAMiss = line.cache === 'miss' ? ['upstreamMs'] : [];
      expect(Object.keys(line).sort()).toEqual(['cache', 'event', 'ms', 'place', 'requestId', 'stage', ...onAMiss]);
      expect(line.place).toBe('query');
    }
    for (const line of upstreamErrorLines()) {
      expect(Object.keys(line).sort()).toEqual(['event', 'ms', 'reason', 'requestId', 'stage', 'upstreamMs']);
    }
    for (const line of [...fetchLines(), ...upstreamErrorLines()]) {
      if ('upstreamMs' in line) expect(line.upstreamMs).toBeTypeOf('number');
    }
    for (const line of requestLines()) expect(Object.keys(line).sort()).toEqual(['event', 'ms', 'requestId', 'route', 'stage', 'status']);
    for (const text of written) {
      expect(text).not.toContain('28.6');
      expect(text).not.toContain('77.2');
    }
  });

  it('serves callers at 28.61, 77.21 and at 28.64, 77.18 from one cache item, and calls the weather port once', async () => {
    const deps = { weather: weatherPort(), cache: memoryCache(), cacheTimeoutMs: 1000 };

    const first = await callWeather(deps, ID_CLAIMS, { query: { lat: '28.61', lon: '77.21' } });
    const second = await callWeather(deps, ID_CLAIMS, { query: { lat: '28.64', lon: '77.18' } });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(deps.weather.current).toHaveBeenCalledTimes(1);
    expect([...deps.cache.items.keys()]).toEqual(['28.6,77.2']);
    expect(fetchLines().map((line) => line.cache)).toEqual(['miss', 'hit']);
    expect(second.body.at).toBe(first.body.at);
  });

  it('fetches twice and keeps two cache items for callers in two cells', async () => {
    const deps = { weather: weatherPort(), cache: memoryCache(), cacheTimeoutMs: 1000 };

    await callWeather(deps, ID_CLAIMS, { query: PLACE });
    await callWeather(deps, ID_CLAIMS, { query: ELSEWHERE });

    expect(deps.weather.current).toHaveBeenCalledTimes(2);
    expect(deps.weather.current).toHaveBeenNthCalledWith(1, here());
    expect(deps.weather.current).toHaveBeenNthCalledWith(2, cellAt(ELSEWHERE));
    expect([...deps.cache.items.keys()]).toEqual(['28.6,77.2', '18.9,72.8']);
    expect(fetchLines().map((line) => line.cache)).toEqual(['miss', 'miss']);
  });

  it('uses the default cell and logs place default when the request has no query values', async () => {
    const deps = { weather: weatherPort(), cache: memoryCache(), cacheTimeoutMs: 1000 };

    const { status } = await callWeather(deps, ID_CLAIMS, { defaultCell: cellAt(ELSEWHERE) });

    expect(status).toBe(200);
    expect(deps.weather.current).toHaveBeenCalledTimes(1);
    expect(deps.weather.current).toHaveBeenCalledWith(cellAt(ELSEWHERE));
    expect([...deps.cache.items.keys()]).toEqual(['18.9,72.8']);
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', place: 'default' });
  });

  it("uses the caller's place and logs place query, also when the stack has a default", async () => {
    const deps = { weather: weatherPort(), cache: memoryCache(), cacheTimeoutMs: 1000 };

    const { status } = await callWeather(deps, ID_CLAIMS, { query: PLACE, defaultCell: cellAt(ELSEWHERE) });

    expect(status).toBe(200);
    expect(deps.weather.current).toHaveBeenCalledWith(here());
    expect([...deps.cache.items.keys()]).toEqual(['28.6,77.2']);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss', place: 'query' });
  });

  it('answers 400 with fields for lat and lon and makes 0 outbound calls when there are no query values and no default', async () => {
    await expectRefused({}, ['lat', 'lon']);
  });

  it('answers 400 that names lon when only lat is sent', async () => {
    await expectRefused({ query: { lat: '28.61' } }, ['lon']);
  });

  it('answers 400 that names lat when only lon is sent', async () => {
    await expectRefused({ query: { lon: '77.21' } }, ['lat']);
  });

  const bad: Array<[string, Record<string, string>, string[]]> = [
    ['lat=abc', { lat: 'abc', lon: '77.21' }, ['lat']],
    ['lat=', { lat: '', lon: '77.21' }, ['lat']],
    ['lat=0x10', { lat: '0x10', lon: '77.21' }, ['lat']],
    ['lat=91', { lat: '91', lon: '77.21' }, ['lat']],
    ['lon=-181', { lat: '28.61', lon: '-181' }, ['lon']],
    ['lat=90.01', { lat: '90.01', lon: '77.21' }, ['lat']],
    ['lon=180.01', { lat: '28.61', lon: '180.01' }, ['lon']],
    ['lat=1e1', { lat: '1e1', lon: '77.21' }, ['lat']],
    ['lat=NaN', { lat: 'NaN', lon: '77.21' }, ['lat']],
    ['lon=Infinity', { lat: '28.61', lon: 'Infinity' }, ['lon']],
    ['a lat with a space before it', { lat: ' 28.61', lon: '77.21' }, ['lat']],
    ['a lat sent twice, which API Gateway joins with a comma', { lat: '28.61,28.64', lon: '77.21' }, ['lat']],
    ['lat=abc with no lon', { lat: 'abc' }, ['lat', 'lon']],
    ['two bad values', { lat: '', lon: 'east' }, ['lat', 'lon']],
  ];
  for (const [name, query, named] of bad) {
    it(`answers 400 that names ${named.join(' and ')} for ${name}, and makes 0 outbound calls`, async () => {
      await expectRefused({ query }, named);
    });
  }

  it('answers 400 for a bad value and does not fall back to the default place', async () => {
    await expectRefused({ query: { lat: 'abc', lon: '77.21' }, defaultCell: cellAt(ELSEWHERE) }, ['lat']);
  });

  it('answers 401 to an access token before it reads the place, also when the values are bad', async () => {
    const { outbound, cache, deps } = realPort();

    const { status, body } = await callWeather(deps, { ...ID_CLAIMS, token_use: 'access' }, { query: { lat: 'abc', lon: '-181' } });

    expect(status).toBe(401);
    expect(body.error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(body.error).not.toHaveProperty('fields');
    expect(outbound).toHaveBeenCalledTimes(0);
    expect(cache.get).toHaveBeenCalledTimes(0);
  });

  it('answers 200 to an ID token with query values, 401 to an access token and 400 to a bad value, as a client reads them', async () => {
    const deps = { weather: weatherPort(), cache: cachePort(), cacheTimeoutMs: 1000 };
    const query = { lat: '28.6139', lon: '77.2090' };

    const ok = await callWeather(deps, ID_CLAIMS, { query });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ tempC: 21.5, condition: 'Cloudy', coldTip: expect.any(Number), at: expect.any(String) });
    expect(deps.weather.current).toHaveBeenCalledWith(here());

    const refused = await callWeather(deps, { ...ID_CLAIMS, token_use: 'access' }, { query });
    expect(refused.status).toBe(401);
    expect(refused.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String), requestId: 'req-123' } });

    const invalid = await callWeather(deps, ID_CLAIMS, { query: { ...query, lat: '91' } });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: expect.any(String), requestId: 'req-123', fields: { lat: expect.any(String) } },
    });

    // Only the first call reached the ports.
    expect(deps.weather.current).toHaveBeenCalledTimes(1);
    expect(deps.cache.get).toHaveBeenCalledTimes(1);
  });
});

describe('coldTip, by the local hour of the place', () => {
  it('is 10 at 15 degrees at 09:00 UTC where the offset is -28800, which is 01:00 there', () => {
    expect(coldTip(15, new Date('2026-12-20T09:00:00Z'), FAR_WEST_OFFSET)).toBe(10);
  });

  it('is 0 at 15 degrees at 20:00 UTC where the offset is -28800, which is 12:00 there', () => {
    expect(coldTip(15, new Date('2026-12-20T20:00:00Z'), FAR_WEST_OFFSET)).toBe(0);
  });

  it('turns at 22:00 and at 06:00 by the clock of the place', () => {
    // 06:00 UTC is 22:00 at -28800, and 11:30 in India.
    expect(coldTip(15, new Date('2026-12-20T05:59:00Z'), FAR_WEST_OFFSET)).toBe(0);
    expect(coldTip(15, new Date('2026-12-20T06:00:00Z'), FAR_WEST_OFFSET)).toBe(10);
    // 14:00 UTC is 06:00 at -28800, and 19:30 in India.
    expect(coldTip(15, new Date('2026-12-20T13:59:00Z'), FAR_WEST_OFFSET)).toBe(10);
    expect(coldTip(15, new Date('2026-12-20T14:00:00Z'), FAR_WEST_OFFSET)).toBe(0);
    // An offset with a quarter hour: 16:15 UTC is 22:00 at +20700.
    expect(coldTip(15, new Date('2026-12-20T16:14:00Z'), 20700)).toBe(0);
    expect(coldTip(15, new Date('2026-12-20T16:15:00Z'), 20700)).toBe(10);
  });

  it('answers with the hour of the place the reading is for, fresh and then cached', async () => {
    const farWest = {
      current: vi.fn(async (_cell: Cell) => ({ tempC: 15, weatherCode: 0, utcOffsetSeconds: FAR_WEST_OFFSET })),
    } satisfies WeatherPort;
    const deps = { weather: farWest, cache: memoryCache(), cacheTimeoutMs: 1000 };
    // 09:00 UTC is 01:00 there and 14:30 in India.
    const night = new Date('2026-12-20T09:00:00Z');

    expect((await getWeather(deps, cellAt(FAR_WEST), night)).coldTip).toBe(10);

    // Five minutes later the reading comes from the cache, with the offset it was stored with.
    const cached = await getWeather(deps, cellAt(FAR_WEST), new Date(night.getTime() + 5 * MIN));
    expect(cached.coldTip).toBe(10);
    expect(farWest.current).toHaveBeenCalledTimes(1);
  });
});
