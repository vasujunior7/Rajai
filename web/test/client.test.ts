import { ERRORS } from '@oddjobs/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createClient, errorSentence, type ApiResult, type Client } from '../src/api/client';
import type { LogLine } from '../src/lib/log';
import { job, json, offer } from './fixtures';

const BASE = 'https://api.example.test';
const TOKEN = 'header.payload-of-asha.signature';

function setup(answer: () => Response | Promise<Response>, getToken = async (): Promise<string | undefined> => TOKEN) {
  const lines: LogLine[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answer());
  const client = createClient({ baseUrl: BASE, getToken, log: (line) => lines.push(line), fetch });
  const sent = () => {
    const [url, init] = fetch.mock.calls[0]!;
    return {
      url: String(url),
      method: init?.method,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
  };
  return { client, fetch, lines, sent };
}

interface Row {
  name: keyof Client;
  run: (client: Client) => Promise<ApiResult<unknown>>;
  method: 'GET' | 'POST';
  url: string;
  sends?: unknown;
  status: number;
  answer: unknown;
}

const J = job.jobId;
const R = offer.runnerId;
const weather = { tempC: 7.5, condition: 'Fog', coldTip: 10, at: '2026-12-20T12:00:00.000Z' };
const near = { ...job, distanceKm: 1.2 };
const newJob = {
  kind: 'FETCH' as const,
  title: job.title,
  pickup: job.pickup,
  dropArea: job.dropArea,
  listedPrice: 40,
  deadline: job.deadline,
};

// One row for each client function, which is one for each path of section 5.4.
const rows: Row[] = [
  { name: 'health', run: (c) => c.health(), method: 'GET', url: '/health', status: 200, answer: { ok: true, stage: 'dev' } },
  { name: 'createJob', run: (c) => c.createJob(newJob), method: 'POST', url: '/v1/jobs', sends: newJob, status: 201, answer: { job } },
  {
    name: 'listJobs',
    run: (c) => c.listJobs({ cursor: 'next-1', place: { lat: 26.84612, lon: 80.95351 } }),
    method: 'GET',
    url: '/v1/jobs?cursor=next-1&lat=26.85&lon=80.95',
    status: 200,
    answer: { jobs: [near, job], nextCursor: null },
  },
  { name: 'listMine', run: (c) => c.listMine(), method: 'GET', url: '/v1/jobs/mine', status: 200, answer: { posted: [job], running: [], offered: [{ job, offer }] } },
  { name: 'getJob', run: (c) => c.getJob(J), method: 'GET', url: `/v1/jobs/${J}`, status: 200, answer: { job, offers: [offer] } },
  { name: 'claimJob', run: (c) => c.claimJob(J), method: 'POST', url: `/v1/jobs/${J}/claim`, status: 200, answer: { job } },
  {
    name: 'makeOffer',
    run: (c) => c.makeOffer(J, { price: 30, note: 'On my way' }),
    method: 'POST',
    url: `/v1/jobs/${J}/offers`,
    sends: { price: 30, note: 'On my way' },
    status: 201,
    answer: { offer },
  },
  {
    name: 'counterOffer',
    run: (c) => c.counterOffer(J, R, { price: 35, note: '', version: 1 }),
    method: 'POST',
    url: `/v1/jobs/${J}/offers/${R}/counter`,
    sends: { price: 35, note: '', version: 1 },
    status: 200,
    answer: { offer },
  },
  {
    name: 'acceptOffer',
    run: (c) => c.acceptOffer(J, R, { version: 2 }),
    method: 'POST',
    url: `/v1/jobs/${J}/offers/${R}/accept`,
    sends: { version: 2 },
    status: 200,
    answer: { job, offer },
  },
  { name: 'declineOffer', run: (c) => c.declineOffer(J, R), method: 'POST', url: `/v1/jobs/${J}/offers/${R}/decline`, status: 200, answer: { offer } },
  { name: 'withdrawOffer', run: (c) => c.withdrawOffer(J, R), method: 'POST', url: `/v1/jobs/${J}/offers/${R}/withdraw`, status: 200, answer: { offer } },
  { name: 'pickupJob', run: (c) => c.pickupJob(J), method: 'POST', url: `/v1/jobs/${J}/pickup`, status: 200, answer: { job } },
  {
    name: 'handoffJob',
    run: (c) => c.handoffJob(J, { code: '4821' }),
    method: 'POST',
    url: `/v1/jobs/${J}/handoff`,
    sends: { code: '4821' },
    status: 200,
    answer: { job },
  },
  { name: 'releaseJob', run: (c) => c.releaseJob(J), method: 'POST', url: `/v1/jobs/${J}/release`, status: 200, answer: { job } },
  { name: 'cancelJob', run: (c) => c.cancelJob(J), method: 'POST', url: `/v1/jobs/${J}/cancel`, status: 200, answer: { job } },
  { name: 'getToday', run: (c) => c.getToday(), method: 'GET', url: '/v1/board/today', status: 200, answer: { day: '2026-12-20', done: 3, paid: 75 } },
  { name: 'rateJob', run: (c) => c.rateJob(J, 'UP'), method: 'POST', url: `/v1/jobs/${J}/rate`, sends: { thumb: 'UP' }, status: 200, answer: { job } },
  {
    name: 'parseText',
    run: (c) => c.parseText({ text: 'milk from the parlour to BH-3 for 40' }),
    method: 'POST',
    url: '/v1/assist/parse',
    sends: { text: 'milk from the parlour to BH-3 for 40' },
    status: 200,
    answer: { draft: { kind: 'FETCH', listedPrice: 40 } },
  },
  { name: 'getWeather', run: (c) => c.getWeather(), method: 'GET', url: '/v1/assist/weather', status: 200, answer: weather },
];

describe('each client function, on success', () => {
  it('has a row here for every function of the client', () => {
    const { client } = setup(() => json(200, {}));
    expect(rows.map((row) => row.name).sort()).toEqual(Object.keys(client).sort());
  });

  it.each(rows)('$name sends $method $url and returns the parsed answer', async (row) => {
    const { client, sent } = setup(() => json(row.status, row.answer));

    const result = await row.run(client);

    expect(result).toEqual({ ok: true, data: row.answer });
    expect(sent().url).toBe(BASE + row.url);
    expect(sent().method).toBe(row.method);
    expect(sent().headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(sent().body).toEqual(row.sends);
  });

  it('sends a place to the weather route with two decimals', async () => {
    const { client, sent } = setup(() => json(200, weather));
    await client.getWeather({ lat: 26.84612, lon: 80.95351 });
    expect(sent().url).toBe(`${BASE}/v1/assist/weather?lat=26.85&lon=80.95`);
  });

  it('posts a job with a place as two numbers', async () => {
    const { client, sent } = setup(() => json(201, { job }));
    await client.createJob({ ...newJob, lat: 26.76, lon: 80.95 });
    expect(sent().body).toEqual({ ...newJob, lat: 26.76, lon: 80.95 });
  });

  it('asks for the feed with no query when it has no cursor and no place', async () => {
    const { client, sent } = setup(() => json(200, { jobs: [], nextCursor: null }));
    await client.listJobs();
    expect(sent().url).toBe(`${BASE}/v1/jobs`);
  });
});

describe('the four kinds of error', () => {
  it('api: an error body of section 5.5 comes back with its code, fields and current', async () => {
    const conflict = { code: 'JOB_NOT_OPEN', message: ERRORS.JOB_NOT_OPEN.message, requestId: 'req-409', current: { status: 'ASSIGNED', version: 2 } };
    const taken = await setup(() => json(409, { error: conflict })).client.claimJob(J);
    expect(taken).toEqual({ ok: false, error: { kind: 'api', status: 409, ...conflict } });

    const invalid = { code: 'VALIDATION_FAILED', message: ERRORS.VALIDATION_FAILED.message, requestId: 'req-400', fields: { title: 'Too short' } };
    const refused = await setup(() => json(400, { error: invalid })).client.createJob({ ...newJob, title: 'x' });
    expect(refused).toEqual({ ok: false, error: { kind: 'api', status: 400, ...invalid } });
  });

  it('status: an answer with no error key is read by its status alone', async () => {
    const gateway = await setup(() => json(401, { message: 'Unauthorized' })).client.listJobs();
    expect(gateway).toEqual({ ok: false, error: { kind: 'status', status: 401 } });

    const page = await setup(() => new Response('<html>Bad Gateway</html>', { status: 502 })).client.listJobs();
    expect(page).toEqual({ ok: false, error: { kind: 'status', status: 502 } });
  });

  it('schema: a success that breaks the schema becomes a typed error, not a crash', async () => {
    const broken = await setup(() => json(200, { jobs: [{ ...job, listedPrice: 'forty' }], nextCursor: null })).client.listJobs();
    expect(broken).toEqual({ ok: false, error: { kind: 'schema', status: 200 } });

    const notJson = await setup(() => new Response('ok', { status: 200 })).client.health();
    expect(notJson).toEqual({ ok: false, error: { kind: 'schema', status: 200 } });
  });

  it('schema: an error body with a code outside the contract is a schema error too', async () => {
    const result = await setup(() => json(409, { error: { code: 'MADE_UP', message: 'x', requestId: 'r' } })).client.claimJob(J);
    expect(result).toEqual({ ok: false, error: { kind: 'schema', status: 409 } });
  });

  it('network: a request that gets no answer resolves to an error and does not throw', async () => {
    const result = await setup(() => Promise.reject(new TypeError('Failed to fetch'))).client.listMine();
    expect(result).toEqual({ ok: false, error: { kind: 'network' } });
  });

  it('a token that cannot be read sends the request with no token', async () => {
    const { client, sent } = setup(() => json(401, { message: 'Unauthorized' }), () => Promise.reject(new Error('refresh failed')));
    const result = await client.listJobs();
    expect(sent().headers.has('Authorization')).toBe(false);
    expect(result).toEqual({ ok: false, error: { kind: 'status', status: 401 } });
  });
});

describe('the sentence a person reads', () => {
  it('is the message of an api error, and a fixed sentence for the other kinds', () => {
    expect(errorSentence({ kind: 'api', status: 409, code: 'JOB_NOT_OPEN', message: 'Someone else took this job.', requestId: 'r' })).toBe(
      'Someone else took this job.',
    );
    expect(errorSentence({ kind: 'status', status: 401 })).toBe(ERRORS.UNAUTHENTICATED.message);
    expect(errorSentence({ kind: 'status', status: 429 })).toBe(ERRORS.RATE_LIMITED.message);
    expect(errorSentence({ kind: 'status', status: 502 })).toBe(ERRORS.INTERNAL.message);
    expect(errorSentence({ kind: 'schema', status: 200 })).toMatch(/can't read/);
    expect(errorSentence({ kind: 'network' })).toMatch(/Can't reach Rajai/);
  });
});

describe('the log lines of a call', () => {
  it('writes one request line with the route pattern, the status and the time', async () => {
    const { client, lines } = setup(() => json(200, { job, offers: [] }));
    await client.getJob(J);
    expect(lines).toEqual([{ event: 'http.request', method: 'GET', route: '/v1/jobs/{jobId}', status: 200, ms: expect.any(Number) }]);
  });

  it('adds an error line with the request id of the error body', async () => {
    const { client, lines } = setup(() => json(409, { error: { code: 'BAD_STATE', message: ERRORS.BAD_STATE.message, requestId: 'req-77' } }));
    await client.pickupJob(J);
    expect(lines[1]).toEqual({ event: 'http.error', method: 'POST', route: '/v1/jobs/{jobId}/pickup', kind: 'api', status: 409, code: 'BAD_STATE', requestId: 'req-77' });
  });

  it('writes an error line for a failed request, which has no status', async () => {
    const { client, lines } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    await client.health();
    expect(lines).toEqual([{ event: 'http.error', method: 'GET', route: '/health', kind: 'network' }]);
  });

  it('holds no token, name, email address, id, place or body', async () => {
    const secret = { ...job, posterName: 'Asha Verma', details: 'Call me at asha@campus.example' };
    const { client, lines } = setup(() => json(201, { job: secret }));
    await client.createJob({ ...newJob, details: secret.details });
    await client.listJobs({ place: { lat: 26.84612, lon: 80.95351 } });

    const written = JSON.stringify(lines);
    for (const hidden of [TOKEN, 'Asha', 'campus.example', 'Call me', J, '26.8', '80.9']) {
      expect(written).not.toContain(hidden);
    }
  });
});
