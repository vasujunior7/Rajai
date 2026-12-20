import { ErrorBody, HealthResponse } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { createHandler } from '../../src/app';
import { apiEvent, POSTER } from './event';

function setup() {
  const lines: Array<Record<string, unknown>> = [];
  const handler = createHandler({ stage: 'test', write: (line) => lines.push(JSON.parse(line)) });
  return { handler, lines };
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

  it('answers 401 to an access token on a v1 route, and logs auth.refused', async () => {
    const { handler, lines } = setup();
    const res = await handler(apiEvent('POST', '/v1/jobs/j1/claim', { user: { ...POSTER, tokenUse: 'access' } }));
    expect(res.statusCode).toBe(401);
    expect(ErrorBody.parse(parse(res.body)).error.code).toBe('UNAUTHENTICATED');
    expect(lines.map((l) => l.event)).toEqual(['auth.refused', 'http.request']);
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
      expect(error.code).toBe('NOT_IMPLEMENTED');
      expect(error.message).toMatch(/\bapi\b/);
      expect(error.requestId).toBe('req-123');
    });
  }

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

  it('answers 500 INTERNAL and logs the error name when a route throws', async () => {
    const lines: Array<Record<string, unknown>> = [];
    const handler = createHandler(
      { stage: 'test', write: (line) => lines.push(JSON.parse(line)) },
      { feed: async () => { throw new TypeError('boom'); } },
    );
    const res = await handler(apiEvent('GET', '/v1/jobs'));
    expect(res.statusCode).toBe(500);
    expect(ErrorBody.parse(parse(res.body)).error.code).toBe('INTERNAL');
    expect(lines.map((l) => l.event)).toEqual(['http.error', 'http.request']);
    expect(lines[0]).toMatchObject({ route: 'feed', errorName: 'TypeError' });
  });
});
