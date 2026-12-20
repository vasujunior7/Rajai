import { ErrorBody, HealthResponse } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { createHandler, type Routes } from '../../src/app';
import { ACCESS_CLAIMS, apiEvent, BOARDS, POSTER } from './event';

function setup(routes: Routes = {}) {
  const raw: string[] = [];
  const lines: Array<Record<string, unknown>> = [];
  const write = (line: string) => {
    raw.push(line);
    lines.push(JSON.parse(line));
  };
  const handler = createHandler({ stage: 'test', boards: BOARDS, write }, routes);
  return { handler, lines, raw };
}

const parse = (body: string) => JSON.parse(body) as unknown;

describe('api skeleton', () => {
  it('answers GET /health with 200 and the stage, without a token', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('GET', '/health', { user: null }));
    expect(res.statusCode).toBe(200);
    expect(HealthResponse.parse(parse(res.body))).toEqual({ ok: true, stage: 'test' });
    expect(res.headers['content-type']).toBe('application/json');
  });

  it('answers 401 in the error shape when there are no claims', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('GET', '/v1/jobs', { user: null }));
    expect(res.statusCode).toBe(401);
    expect(ErrorBody.parse(parse(res.body)).error).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'req-123' });
  });

  const routes: Array<[string, string, unknown?]> = [
    ['POST', '/v1/jobs', {}],
    ['GET', '/v1/jobs'],
    ['GET', '/v1/jobs/mine'],
    ['GET', '/v1/jobs/j1'],
    ['POST', '/v1/jobs/j1/claim'],
    ['POST', '/v1/jobs/j1/offers', { price: 30 }],
    ['POST', '/v1/jobs/j1/offers/r1/counter', { price: 25, version: 1 }],
    ['POST', '/v1/jobs/j1/offers/r1/accept', { version: 1 }],
    ['POST', '/v1/jobs/j1/offers/r1/decline'],
    ['POST', '/v1/jobs/j1/offers/r1/withdraw'],
    ['POST', '/v1/jobs/j1/pickup'],
    ['POST', '/v1/jobs/j1/handoff', { code: '1234' }],
    ['POST', '/v1/jobs/j1/release'],
    ['POST', '/v1/jobs/j1/cancel'],
  ];

  for (const [method, path, body] of routes) {
    it(`${method} ${path} answers 501 from api`, async () => {
      const { handler } = setup();
      const res = await handler(apiEvent(method, path, { body }));
      expect(res.statusCode).toBe(501);
      const { error } = ErrorBody.parse(parse(res.body));
      expect(error.code).toBe('INTERNAL');
      expect(error.message).toMatch(/\bapi\b/);
      expect(error.requestId).toBe('req-123');
    });
  }

  for (const [method, path, body] of routes) {
    it(`${method} ${path} answers 401 to an access token`, async () => {
      const { handler } = setup();
      const res = await handler(apiEvent(method, path, { claims: ACCESS_CLAIMS, body }));
      expect(res.statusCode).toBe(401);
      expect(ErrorBody.parse(parse(res.body)).error).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'req-123' });
    });
  }

  it('answers 401 to a token whose token_use is not id, even with an email, and to one with no token_use', async () => {
    const { handler } = setup();
    const id = { sub: POSTER.sub, email: POSTER.email, email_verified: 'true', name: POSTER.name };
    for (const claims of [{ ...id, token_use: 'access' }, id]) {
      const res = await handler(apiEvent('GET', '/v1/jobs', { claims }));
      expect(res.statusCode).toBe(401);
      expect(ErrorBody.parse(parse(res.body)).error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('answers GET /health with 200 to an access token too', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('GET', '/health', { claims: ACCESS_CLAIMS }));
    expect(res.statusCode).toBe(200);
  });

  it('hands a route the caller with the board as campus', async () => {
    let campus = '';
    const { handler } = setup({
      feed: async (ctx) => {
        campus = ctx.caller.campus;
        return { statusCode: 200, headers: {}, body: '{}' };
      },
    });
    const guest = { sub: 'g-1', email: 'guest@example.com', email_verified: 'false', name: 'G', token_use: 'id' };
    await handler(apiEvent('GET', '/v1/jobs', { claims: guest }));
    expect(campus).toBe('open');
    await handler(apiEvent('GET', '/v1/jobs'));
    expect(campus).toBe('college.ac.in');
  });

  it('answers 404 NOT_FOUND for an unknown path', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('GET', '/v1/nope'));
    expect(res.statusCode).toBe(404);
    expect(ErrorBody.parse(parse(res.body)).error.code).toBe('NOT_FOUND');
  });

  it('answers 400 VALIDATION_FAILED for a body that is not JSON', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('POST', '/v1/jobs', { rawBody: '{not json' }));
    expect(res.statusCode).toBe(400);
    const { error } = ErrorBody.parse(parse(res.body));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.fields).toEqual({ body: 'Not valid JSON' });
  });

  it('reads a base64 body', async () => {
    const { handler } = setup();
    const event = apiEvent('POST', '/v1/jobs', { rawBody: Buffer.from('{not json').toString('base64') });
    event.isBase64Encoded = true;
    const res = await handler(event);
    expect(ErrorBody.parse(parse(res.body)).error.code).toBe('VALIDATION_FAILED');
  });

  it('logs one http.request line with route, status, ms, requestId and stage', async () => {
    const { handler, lines } = setup();
    await handler(apiEvent('POST', '/v1/jobs/j1/claim'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'http.request', route: 'claim', status: 501, requestId: 'req-123', stage: 'test' });
    expect(typeof lines[0]?.ms).toBe('number');
  });

  it('never logs the email, the name or the body', async () => {
    const { handler, lines } = setup();
    await handler(apiEvent('POST', '/v1/jobs', { body: { title: 'secret errand text' } }));
    const all = JSON.stringify(lines);
    expect(all).not.toContain(POSTER.email);
    expect(all).not.toContain(POSTER.name);
    expect(all).not.toContain('secret errand text');
  });

  it('writes every line as one JSON line with the event, the request id and the stage', async () => {
    const { handler, raw, lines } = setup({ feed: async () => { throw new TypeError('boom'); } });
    await handler(apiEvent('GET', '/health', { user: null }));
    await handler(apiEvent('GET', '/v1/jobs', { claims: ACCESS_CLAIMS }));
    await handler(apiEvent('GET', '/v1/jobs'));
    await handler(apiEvent('POST', '/v1/jobs', { body: {} }));
    await handler(apiEvent('GET', '/v1/nope'));
    expect(lines.map((l) => l.event)).toEqual([
      'http.request', 'auth.refused', 'http.request', 'http.error', 'http.request', 'http.request', 'http.request',
    ]);
    for (const line of raw) expect(line).not.toMatch(/[\r\n]/);
    for (const line of lines) {
      expect(typeof line.event).toBe('string');
      expect(line.requestId).toBe('req-123');
      expect(line.stage).toBe('test');
    }
  });

  it('never logs a token, an email, a name or a body, also when a route throws one of them', async () => {
    const secret = `not-a-real-token for ${POSTER.email} named ${POSTER.name}: secret errand text`;
    const { handler, raw, lines } = setup({ postJob: async () => { throw new Error(secret); } });
    const event = apiEvent('POST', '/v1/jobs', { body: { title: 'secret errand text' } });
    const withToken = { ...event, headers: { authorization: 'Bearer not-a-real-token' } };
    const res = await handler(withToken);
    expect(res.statusCode).toBe(500);
    expect(lines[0]).toMatchObject({ event: 'http.error', route: 'postJob', errorName: 'Error' });
    expect(lines[0]?.at).toMatch(/^at /);
    expect(lines[0]).not.toHaveProperty('errorMessage');
    await handler(apiEvent('GET', '/v1/jobs', { claims: { ...ACCESS_CLAIMS, email: POSTER.email, name: POSTER.name } }));
    const all = raw.join('\n');
    for (const hidden of [POSTER.email, POSTER.name, 'secret errand text', 'not-a-real-token']) {
      expect(all).not.toContain(hidden);
    }
    expect(res.body).not.toContain('secret errand text');
  });

  it('logs why a token was refused, with the route', async () => {
    const { handler, lines } = setup();
    await handler(apiEvent('POST', '/v1/jobs/j1/claim', { claims: ACCESS_CLAIMS }));
    expect(lines[0]).toEqual({ event: 'auth.refused', route: 'claim', reason: 'token_use', requestId: 'req-123', stage: 'test' });
    expect(lines[1]).toMatchObject({ event: 'http.request', route: 'claim', status: 401 });
  });

  it('answers 500 INTERNAL and logs the error name when a route throws', async () => {
    const { handler, lines } = setup({ feed: async () => { throw new TypeError('boom'); } });
    const res = await handler(apiEvent('GET', '/v1/jobs'));
    expect(res.statusCode).toBe(500);
    expect(ErrorBody.parse(parse(res.body)).error.code).toBe('INTERNAL');
    expect(lines.map((l) => l.event)).toEqual(['http.error', 'http.request']);
    expect(lines[0]).toMatchObject({ route: 'feed', errorName: 'TypeError' });
  });
});
