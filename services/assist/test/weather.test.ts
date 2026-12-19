import { GetItemCommand, PutItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler } from '../src/http';
import { buildRoutes } from '../src/index';
import {
  coldTip,
  conditionFromCode,
  dynamoCachePort,
  getWeather,
  openMeteoPort,
  type CachePort,
  type WeatherPort,
} from '../src/weather';

const EMAIL = 'asha@example.org';
const CAMPUS = 'example.org';
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.test-payload.test-signature';
const ID_CLAIMS = { sub: 'user-1', email: EMAIL, name: 'Asha', token_use: 'id' };
const MIN = 60_000;
const HOUR = 60 * MIN;

// The public place the fixture was recorded for. Never a campus.
const PLACE = { lat: 28.61, lon: 77.21 };
const RECORDED = readFileSync(new URL('./fixtures/open-meteo.json', import.meta.url), 'utf8');

type Reading = { tempC: number; condition: string; fetchedAt: string };
type Deps = { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number };

/** A wall-clock time in India on the day of the freeze. */
const ist = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+05:30`);
const NOW = ist('14:00');
/** A fetch time that long before NOW, for the cases that call getWeather with a fixed clock. */
const before = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
/** A fetch time that long before the real clock, for the cases that go through the route. */
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const never = <T>() => new Promise<T>(() => {});

// What the fake weather port answers. WMO code 3 is Cloudy.
const FRESH = { tempC: 21.5, weatherCode: 3 };

function weatherPort(answer: 'answers' | 'throws' = 'answers') {
  return {
    current: vi.fn(async () => {
      if (answer === 'throws') throw new Error('open-meteo is down');
      return FRESH;
    }),
  } satisfies WeatherPort;
}

function cachePort(stored?: Reading) {
  return {
    get: vi.fn(async (_campus: string): Promise<Reading | undefined> => stored),
    put: vi.fn(async (_campus: string, _value: Reading): Promise<void> => undefined),
  } satisfies CachePort;
}

type FetchImpl = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;
function fetchStub(impl: FetchImpl) {
  const mock = vi.fn(impl);
  return { mock, fetch: mock as unknown as typeof fetch };
}
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** An HTTP API v2 event as API Gateway sends it after the JWT authorizer passes. */
function apiEvent(method: string, path: string, claims: Record<string, string>) {
  return {
    version: '2.0',
    routeKey: `${method} /v1/assist/{proxy+}`,
    rawPath: path,
    rawQueryString: '',
    headers: { authorization: `Bearer ${TOKEN}` },
    isBase64Encoded: false,
    requestContext: {
      requestId: 'req-123',
      http: { method, path },
      authorizer: { jwt: { claims, scopes: [] } },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

type Answer = Record<string, unknown> & { error?: { code: string; message: string; requestId: string } };

/** Calls the weather route through the real route table, built with the ports the test passes. */
async function callWeather(deps: Deps, claims: Record<string, string> = ID_CLAIMS) {
  const res = await createHandler(buildRoutes(deps))(apiEvent('GET', '/v1/assist/weather', claims));
  return { status: res.statusCode, body: JSON.parse(res.body ?? 'null') as Answer };
}

let written: string[];
const lines = () => written.map((line) => JSON.parse(line) as Record<string, unknown>);
const fetchLines = () => lines().filter((line) => line.event === 'weather.fetch');
const upstreamErrorLines = () => lines().filter((line) => line.event === 'weather.upstream_error');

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
    const stored = { tempC: 18, condition: 'Clear', fetchedAt: before(15 * MIN - 1000) };
    const weather = weatherPort();
    const cache = cachePort(stored);

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, CAMPUS, NOW);

    expect(answer).toEqual({ tempC: 18, condition: 'Clear', coldTip: 0, at: stored.fetchedAt });
    expect(weather.current).toHaveBeenCalledTimes(0);
    expect(cache.put).toHaveBeenCalledTimes(0);
    expect(cache.get).toHaveBeenCalledWith(CAMPUS);
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'hit' });
  });

  it('calls the weather port once and writes the cache once for a reading 15 minutes old', async () => {
    const weather = weatherPort();
    const cache = cachePort({ tempC: 18, condition: 'Clear', fetchedAt: before(15 * MIN) });

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, CAMPUS, NOW);

    expect(weather.current).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledWith(CAMPUS, { tempC: 21.5, condition: 'Cloudy', fetchedAt: NOW.toISOString() });
    expect(answer).toEqual({ tempC: 21.5, condition: 'Cloudy', coldTip: 0, at: NOW.toISOString() });
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'miss' });
  });

  it('calls the weather port once with no reading, and the answer has now as its at', async () => {
    const weather = weatherPort();
    const cache = cachePort();

    const answer = await getWeather({ weather, cache, cacheTimeoutMs: 1000 }, CAMPUS, NOW);

    expect(weather.current).toHaveBeenCalledTimes(1);
    expect(answer.at).toBe(NOW.toISOString());
    expect(answer).toMatchObject({ tempC: 21.5, condition: 'Cloudy' });
  });
});

describe('GET /v1/assist/weather when Open-Meteo fails', () => {
  it('answers 200 with the old at and logs stale when the weather port throws and the reading is 2 hours old', async () => {
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(2 * HOUR) };

    const { status, body } = await callWeather({ weather: weatherPort('throws'), cache: cachePort(stored), cacheTimeoutMs: 1000 });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tempC: 17, condition: 'Fog', at: stored.fetchedAt });
    expect(fetchLines()).toHaveLength(1);
    expect(fetchLines()[0]).toMatchObject({ cache: 'stale' });
  });

  it('answers 503 UPSTREAM_DOWN when the weather port throws and the reading is 4 hours old', async () => {
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(4 * HOUR) };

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
    const { fetch } = fetchStub(async () => jsonResponse({ latitude: 28.576448, longitude: 77.18678, elevation: 217 }));
    const port = openMeteoPort({ fetch, ...PLACE, timeoutMs: 1000 });

    await expect(port.current()).rejects.toMatchObject({ name: 'UpstreamError', reason: 'body' });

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
    const port = openMeteoPort({ fetch, ...PLACE, timeoutMs: 50 });

    const started = performance.now();
    await expect(port.current()).rejects.toMatchObject({ name: 'UpstreamError', reason: 'timeout' });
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
    const port = openMeteoPort({ fetch, ...PLACE, timeoutMs: 50 });

    const started = performance.now();
    await expect(port.current()).rejects.toMatchObject({ name: 'UpstreamError', reason: 'timeout' });
    const elapsed = performance.now() - started;

    expect(elapsed).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(500);
  });

  it('rejects when fetch answers status 500', async () => {
    const { fetch } = fetchStub(async () => jsonResponse({ error: true, reason: 'internal' }, 500));
    const port = openMeteoPort({ fetch, ...PLACE, timeoutMs: 1000 });

    await expect(port.current()).rejects.toMatchObject({ name: 'UpstreamError', reason: 'status', status: 500 });
  });

  it('parses the recorded fixture to a number and a known condition', async () => {
    const { fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));

    const reading = await openMeteoPort({ fetch, ...PLACE, timeoutMs: 1000 }).current();

    expect(typeof reading.tempC).toBe('number');
    expect(reading).toEqual({ tempC: 12, weatherCode: 3 });
    expect(['Clear', 'Cloudy', 'Fog', 'Rain', 'Snow', 'Thunderstorm']).toContain(conditionFromCode(reading.weatherCode));
    expect(conditionFromCode(reading.weatherCode)).toBe('Cloudy');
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
    expect(coldTip(9.9, ist('14:00'))).toBe(10);
  });

  it('is 0 at 10 degrees at 14:00 IST', () => {
    expect(coldTip(10, ist('14:00'))).toBe(0);
  });

  it('is 10 at 15 degrees at 22:00 IST', () => {
    expect(coldTip(15, ist('22:00'))).toBe(10);
  });

  it('is 10 at 15 degrees at 05:59 IST', () => {
    expect(coldTip(15, ist('05:59'))).toBe(10);
  });

  it('is 0 at 15 degrees at 06:00 IST', () => {
    expect(coldTip(15, ist('06:00'))).toBe(0);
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
    expect(coldTip(15, ist('21:59'))).toBe(0);
    expect(coldTip(15, ist('23:59'))).toBe(10);
    expect(coldTip(15, ist('00:00'))).toBe(10);
    expect(coldTip(15, ist('02:00'))).toBe(10);
  });

  it('computes coldTip on every call, also for a cached reading', async () => {
    const stored = { tempC: 15, condition: 'Clear', fetchedAt: before(5 * MIN) };
    const deps = { weather: weatherPort(), cache: cachePort(stored), cacheTimeoutMs: 1000 };

    expect((await getWeather(deps, CAMPUS, NOW)).coldTip).toBe(0);

    const night = ist('22:30');
    const sameReading = { ...stored, fetchedAt: new Date(night.getTime() - 5 * MIN).toISOString() };
    const atNight = await getWeather({ ...deps, cache: cachePort(sameReading) }, CAMPUS, night);
    expect(atNight.coldTip).toBe(10);
  });

  it('serves a reading exactly 3 hours old as stale, and not one a second older', async () => {
    const at3h = { tempC: 17, condition: 'Fog', fetchedAt: before(3 * HOUR) };
    const answer = await getWeather({ weather: weatherPort('throws'), cache: cachePort(at3h), cacheTimeoutMs: 1000 }, CAMPUS, NOW);
    expect(answer.at).toBe(at3h.fetchedAt);

    const older = { ...at3h, fetchedAt: before(3 * HOUR + 1000) };
    await expect(
      getWeather({ weather: weatherPort('throws'), cache: cachePort(older), cacheTimeoutMs: 1000 }, CAMPUS, NOW),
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
    const stored = { tempC: 17, condition: 'Fog', fetchedAt: ago(2 * HOUR) };
    const { fetch } = fetchStub(async () => jsonResponse({ error: true }, 502));
    const port = openMeteoPort({ fetch, ...PLACE, timeoutMs: 1000 });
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

  it('asks Open-Meteo for the current temperature and weather code of the place, with an abort signal', async () => {
    const { mock, fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));

    await openMeteoPort({ fetch, ...PLACE, timeoutMs: 1000 }).current();

    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21&current=temperature_2m,weather_code');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects without an outbound call when the place is not a number', async () => {
    const { mock, fetch } = fetchStub(async () => new Response(RECORDED, { status: 200 }));

    const port = openMeteoPort({ fetch, lat: Number.NaN, lon: 77.21, timeoutMs: 1000 });

    await expect(port.current()).rejects.toMatchObject({ name: 'UpstreamError', reason: 'config' });
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects a reading whose temperature is not a number, a body that is not JSON, and a fetch that fails', async () => {
    const noNumber = fetchStub(async () => jsonResponse({ current: { temperature_2m: null, weather_code: 3 } }));
    await expect(openMeteoPort({ fetch: noNumber.fetch, ...PLACE, timeoutMs: 1000 }).current()).rejects.toMatchObject({ reason: 'body' });

    const notJson = fetchStub(async () => new Response('<html>busy</html>', { status: 200 }));
    await expect(openMeteoPort({ fetch: notJson.fetch, ...PLACE, timeoutMs: 1000 }).current()).rejects.toMatchObject({ reason: 'body' });

    const offline = fetchStub(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(openMeteoPort({ fetch: offline.fetch, ...PLACE, timeoutMs: 1000 }).current()).rejects.toMatchObject({ reason: 'network' });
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

  it('writes and reads the WEATHER#<campus> LATEST item with PutItem and GetItem only', async () => {
    const table = fakeTable();
    const cache = dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' });
    const reading = { tempC: 12.5, condition: 'Fog', fetchedAt: '2026-12-20T08:30:00.000Z' };

    expect(await cache.get(CAMPUS)).toBeUndefined();
    await cache.put(CAMPUS, reading);
    expect(await cache.get(CAMPUS)).toEqual(reading);
    expect(await cache.get('other.example')).toBeUndefined();

    expect([...table.items.keys()]).toEqual(['oddjobs-test|WEATHER#example.org|LATEST']);
    expect(table.send).toHaveBeenCalledTimes(4);
  });

  it('reads an item that does not hold a reading as no reading', async () => {
    const table = fakeTable();
    table.items.set('oddjobs-test|WEATHER#example.org|LATEST', {
      PK: { S: 'WEATHER#example.org' },
      SK: { S: 'LATEST' },
      tempC: { S: 'warm' },
    });

    expect(await dynamoCachePort({ client: table.client, tableName: 'oddjobs-test' }).get(CAMPUS)).toBeUndefined();
  });
});
