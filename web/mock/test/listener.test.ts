// Through the real listener: the loop with two people, the three /__mock routes, CORS and the log.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { AcceptResponse, ErrorBody, FeedResponse, JobDetailResponse, JobResponse, OfferResponse } from '@oddjobs/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockServer, portFrom } from '../src/listener';
import { wrongCode } from './helpers';

type Person = { sub: string; name: string; email: string; board: string; token: string };
type Reply = { status: number; body: unknown; text: string; headers: Headers };

const lines: string[] = [];
const server = createMockServer({ log: (line) => lines.push(line) });
let base = '';
let people: Record<string, Person> = {};

async function call(method: string, path: string, as?: Person, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const res = await fetch(base + path, {
    method,
    headers: { ...(as ? { authorization: `Bearer ${as.token}` } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text), text, headers: res.headers };
}

const person = (name: string): Person => {
  const found = people[name];
  if (found === undefined) throw new Error(`no persona ${name}`);
  return found;
};
const inAnHour = () => new Date(Date.now() + 60 * 60_000).toISOString();
const draft = () => ({
  kind: 'FETCH',
  title: 'Milk from the campus parlour',
  details: '',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  dropExact: 'Room 214',
  listedPrice: 20,
  deadline: inAnHour(),
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { personas } = (await call('GET', '/__mock/personas')).body as { personas: Person[] };
  people = Object.fromEntries(personas.map((p) => [p.name, p]));
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(async () => {
  await call('POST', '/__mock/clock', undefined, {});
  await call('POST', '/__mock/reset');
  lines.length = 0;
});

describe('the loop', () => {
  it('runs from a post to a DONE job with two people', async () => {
    const asha = person('Asha');
    const ravi = person('Ravi');

    const posted = JobResponse.parse((await call('POST', '/v1/jobs', asha, draft())).body).job;
    expect(posted).not.toHaveProperty('handoffCode');
    const feed = FeedResponse.parse((await call('GET', '/v1/jobs', ravi)).body);
    expect(feed.jobs[0]?.jobId).toBe(posted.jobId);

    const offered = await call('POST', `/v1/jobs/${posted.jobId}/offers`, ravi, { price: 30, note: 'It is cold out' });
    expect(offered.status).toBe(201);
    const offer = OfferResponse.parse(offered.body).offer;

    const countered = await call('POST', `/v1/jobs/${posted.jobId}/offers/${ravi.sub}/counter`, asha, { price: 25, note: '', version: offer.version });
    expect(countered.status).toBe(200);
    const second = OfferResponse.parse(countered.body).offer;
    expect(second).toMatchObject({ round: 2, price: 25, lastProposedBy: 'POSTER' });

    const accepted = await call('POST', `/v1/jobs/${posted.jobId}/offers/${ravi.sub}/accept`, ravi, { version: second.version });
    expect(accepted.status).toBe(200);
    expect(AcceptResponse.parse(accepted.body).job).toMatchObject({ status: 'ASSIGNED', runnerId: ravi.sub, agreedPrice: 25, dropExact: 'Room 214' });

    const assigned = await call('GET', `/v1/jobs/${posted.jobId}`, asha);
    const code = JobDetailResponse.parse(assigned.body).job.handoffCode;
    expect(code).toMatch(/^\d{4}$/);
    const picked = await call('POST', `/v1/jobs/${posted.jobId}/pickup`, ravi);
    expect(JobResponse.parse(picked.body).job.status).toBe('PICKED_UP');
    const handed = await call('POST', `/v1/jobs/${posted.jobId}/handoff`, ravi, { code });
    expect(handed.status).toBe(200);

    const forAsha = JobDetailResponse.parse((await call('GET', `/v1/jobs/${posted.jobId}`, asha)).body);
    const forRavi = JobDetailResponse.parse((await call('GET', `/v1/jobs/${posted.jobId}`, ravi)).body);
    expect(forAsha.job).toMatchObject({ status: 'DONE', agreedPrice: 25, handoffCode: code, version: 4 });
    expect(forRavi.job).toMatchObject({ status: 'DONE', agreedPrice: 25, version: 4 });
    expect(forRavi.job).not.toHaveProperty('handoffCode');
    expect(forAsha.offers.map((o) => o.status)).toEqual(['ACCEPTED']);
  });

  it('gives Meera 409 JOB_NOT_OPEN with the current state for the job that Ravi already holds', async () => {
    const posted = JobResponse.parse((await call('POST', '/v1/jobs', person('Asha'), draft())).body).job;
    expect((await call('POST', `/v1/jobs/${posted.jobId}/claim`, person('Ravi'))).status).toBe(200);

    const late = await call('POST', `/v1/jobs/${posted.jobId}/claim`, person('Meera'));
    expect(late.status).toBe(409);
    const { error } = ErrorBody.parse(late.body);
    expect(error.code).toBe('JOB_NOT_OPEN');
    expect(error.current).toEqual({ status: 'ASSIGNED', version: 2 });
    expect(error.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('who is calling', () => {
  it('answers a call with no token with 401 and the body of API Gateway', async () => {
    const reply = await call('GET', '/v1/jobs');
    expect(reply.status).toBe(401);
    expect(reply.text).toBe('{"message":"Unauthorized"}');
  });

  it('answers /health with no token', async () => {
    const reply = await call('GET', '/health');
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ ok: true, stage: 'mock' });
  });
});

describe('GET /__mock/personas', () => {
  it('lists four people with no token: three on campus.example and Sam on open', async () => {
    const boards = Object.fromEntries(Object.values(people).map((p) => [p.name, [p.board, p.email.split('@')[1]]]));
    expect(boards).toEqual({
      Asha: ['campus.example', 'campus.example'],
      Ravi: ['campus.example', 'campus.example'],
      Meera: ['campus.example', 'campus.example'],
      Sam: ['open', 'mail.example'],
    });
  });

  it('gives each a token of three base64url parts that is ready to send', async () => {
    for (const p of Object.values(people)) {
      expect(p.token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
      expect((await call('GET', '/v1/jobs/mine', p)).status, p.board).toBe(200);
    }
  });
});

describe('POST /__mock/reset and /__mock/clock', () => {
  it('puts the state back to the seed', async () => {
    const before = FeedResponse.parse((await call('GET', '/v1/jobs', person('Meera'))).body).jobs.length;
    const posted = JobResponse.parse((await call('POST', '/v1/jobs', person('Asha'), draft())).body).job;
    expect(FeedResponse.parse((await call('GET', '/v1/jobs', person('Meera'))).body).jobs).toHaveLength(before + 1);

    expect((await call('POST', '/__mock/reset')).status).toBe(200);
    expect((await call('GET', `/v1/jobs/${posted.jobId}`, person('Asha'))).status).toBe(404);
    expect(FeedResponse.parse((await call('GET', '/v1/jobs', person('Meera'))).body).jobs).toHaveLength(before);
  });

  it('sets the clock, so a seeded job expires, and returns to the real time with {}', async () => {
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString();
    const set = await call('POST', '/__mock/clock', undefined, { now: nextWeek });
    expect(set.status).toBe(200);
    expect(set.body).toEqual({ now: nextWeek, fixed: true });
    expect(FeedResponse.parse((await call('GET', '/v1/jobs', person('Meera'))).body).jobs).toEqual([]);

    const posted = await call('POST', '/v1/jobs', person('Asha'), { ...draft(), deadline: new Date(Date.parse(nextWeek) + 3_600_000).toISOString() });
    expect(JobResponse.parse(posted.body).job.createdAt).toBe(nextWeek);

    const back = await call('POST', '/__mock/clock', undefined, {});
    expect(back.body).toMatchObject({ fixed: false });
    expect(FeedResponse.parse((await call('GET', '/v1/jobs', person('Meera'))).body).jobs.length).toBeGreaterThanOrEqual(8);
  });

  it('refuses a clock that is not a time with 400 VALIDATION_FAILED', async () => {
    const reply = await call('POST', '/__mock/clock', undefined, { now: 'tomorrow' });
    expect(reply.status).toBe(400);
    expect(ErrorBody.parse(reply.body).error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { now: expect.any(String) } });
  });
});

describe('CORS', () => {
  it.each(['http://localhost:5173', 'http://127.0.0.1:4173', 'http://localhost'])('lets a page on %s call with a token', async (origin) => {
    const reply = await call('GET', '/v1/jobs', person('Asha'), undefined, { origin });
    expect(reply.headers.get('access-control-allow-origin')).toBe(origin);
    expect(reply.headers.get('vary')).toBe('Origin');
  });

  it('carries the headers on an error answer too', async () => {
    const reply = await call('GET', '/v1/jobs', undefined, undefined, { origin: 'http://localhost:5173' });
    expect(reply.status).toBe(401);
    expect(reply.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });

  it('answers the preflight of a call with an Authorization header', async () => {
    const reply = await call('OPTIONS', '/v1/jobs', undefined, undefined, {
      origin: 'http://localhost:5173',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    });
    expect(reply.status).toBe(204);
    expect(reply.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(reply.headers.get('access-control-allow-methods')).toContain('POST');
    expect(reply.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
    expect(reply.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('content-type');
  });

  it('names no origin for a page that is not local', async () => {
    for (const origin of ['https://evil.example', 'http://localhost.evil.example', 'http://127.0.0.1.evil.example:80']) {
      const reply = await call('GET', '/health', undefined, undefined, { origin });
      expect(reply.headers.get('access-control-allow-origin'), origin).toBeNull();
    }
  });
});

describe('the log', () => {
  it('writes one http.request line for each request, with the route pattern, the status, the time and the request id', async () => {
    const asha = person('Asha');
    const posted = JobResponse.parse((await call('POST', '/v1/jobs', asha, draft())).body).job;
    await call('POST', `/v1/jobs/${posted.jobId}/claim`, person('Ravi'));
    await call('POST', `/v1/jobs/${posted.jobId}/claim`, person('Meera'));
    await call('GET', '/v1/nothing', asha);
    await call('GET', '/v1/jobs');

    const requests = lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.event === 'http.request');
    expect(requests.map((line) => [line.route, line.status])).toEqual([
      ['POST /v1/jobs', 201],
      ['POST /v1/jobs/{jobId}/claim', 200],
      ['POST /v1/jobs/{jobId}/claim', 409],
      ['other', 404],
      ['GET /v1/jobs', 401],
    ]);
    for (const line of requests) {
      expect(Object.keys(line).sort()).toEqual(['event', 'ms', 'requestId', 'route', 'stage', 'status']);
      expect(line.ms).toEqual(expect.any(Number));
      expect(line.requestId).toMatch(/^[0-9a-f-]{36}$/);
    }
    expect(new Set(requests.map((line) => line.requestId)).size).toBe(requests.length);
  });

  it('holds no token, no address, no name and no word of a body in any line', async () => {
    const asha = person('Asha');
    const ravi = person('Ravi');
    const posted = JobResponse.parse((await call('POST', '/v1/jobs', asha, draft())).body).job;
    await call('POST', `/v1/jobs/${posted.jobId}/offers`, ravi, { price: 30, note: 'A note about the cold' });
    await call('POST', `/v1/jobs/${posted.jobId}/claim`, ravi);
    const assigned = await call('GET', `/v1/jobs/${posted.jobId}`, asha);
    const code = JobDetailResponse.parse(assigned.body).job.handoffCode;
    await call('POST', `/v1/jobs/${posted.jobId}/handoff`, ravi, { code: wrongCode(code) });
    await call('POST', '/v1/jobs', asha, { ...draft(), title: 'Bring ganja' });
    await call('POST', '/v1/assist/parse', asha, { text: 'bring milk from the parlour to BH-3 for 20' });
    await call('POST', '/__mock/clock', undefined, {});

    expect(lines.length).toBeGreaterThanOrEqual(7);
    const all = lines.join('\n');
    const secrets = [...Object.values(people).flatMap((p) => [p.token, p.email, p.name]), 'parlour', 'Room 214', 'note about', 'ganja', 'BH-3', 'Bearer'];
    for (const secret of secrets) expect(all).not.toContain(secret);

    const allowed = ['event', 'route', 'status', 'ms', 'requestId', 'stage', 'jobId', 'from', 'to', 'round', 'kind', 'hasPlace', 'code', 'triesLeft', 'category', 'reason', 'fixed'];
    for (const line of lines) {
      const fields = JSON.parse(line) as Record<string, unknown>;
      expect(Object.keys(fields).filter((key) => !allowed.includes(key)), line).toEqual([]);
      if (fields.code !== undefined) expect(fields.code).toMatch(/^[A-Z_]+$/);
    }
  });
});

describe('npm start', () => {
  it('reads the port from MOCK_PORT and falls back to 8787', () => {
    expect(portFrom({})).toBe(8787);
    expect(portFrom({ MOCK_PORT: '9001' })).toBe(9001);
  });

  it('runs the source through tsx and listens on 127.0.0.1 at MOCK_PORT', async () => {
    const free = createServer();
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve));
    const port = (free.address() as AddressInfo).port;
    await new Promise((resolve) => free.close(resolve));

    const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, MOCK_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      const first = await new Promise<string>((resolve, reject) => {
        child.stdout.once('data', (chunk: Buffer) => resolve(chunk.toString('utf8')));
        child.once('exit', (code) => reject(new Error(`the mock stopped with code ${code} before it listened`)));
      });
      expect(JSON.parse(first.split('\n')[0] ?? '')).toMatchObject({ event: 'mock.listening', host: '127.0.0.1', port });
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(await health.json()).toEqual({ ok: true, stage: 'mock' });
    } finally {
      child.kill();
    }
  }, 30_000);
});
