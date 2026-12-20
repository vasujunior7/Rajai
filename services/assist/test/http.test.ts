import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler, errorBody, notImplemented } from '../src/http';
import { handler } from '../src/index';

const EMAIL = 'asha@example.org';
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.test-payload.test-signature';
const ID_CLAIMS = { sub: 'user-1', email: EMAIL, name: 'Asha', token_use: 'id' };

/** An HTTP API v2 event as API Gateway sends it after the JWT authorizer passes. */
function apiEvent(method: string, path: string, claims: Record<string, string> = ID_CLAIMS) {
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

type ErrorJson = { error: { code: string; message: string; requestId: string } & Record<string, unknown> };
const errorOf = (res: APIGatewayProxyStructuredResultV2) => (JSON.parse(res.body ?? '') as ErrorJson).error;

let written: string[];

/** The JSON lines the handler wrote, parsed. */
const lines = () => written.map((line) => JSON.parse(line) as Record<string, unknown>);

beforeEach(() => {
  written = [];
  vi.stubEnv('STAGE', 'test');
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void written.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('assist skeleton', () => {
  it('answers 401 UNAUTHENTICATED on a known route to an access token', async () => {
    const res = await handler(apiEvent('POST', '/v1/assist/parse', { ...ID_CLAIMS, token_use: 'access' }));
    expect(res.statusCode).toBe(401);
    expect(errorOf(res)).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'req-123' });
  });

  it('answers 401 UNAUTHENTICATED on a known route to a token with no email claim', async () => {
    const res = await handler(apiEvent('GET', '/v1/assist/weather', { sub: 'user-1', name: 'Asha', token_use: 'id' }));
    expect(res.statusCode).toBe(401);
    expect(errorOf(res)).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'req-123' });
  });

  it('answers 501 with an assist: message from a table the test passes in', async () => {
    const own = createHandler({ 'GET /v1/assist/x': notImplemented });
    const res = await own(apiEvent('GET', '/v1/assist/x'));
    expect(res.statusCode).toBe(501);
    expect(errorOf(res).code).toBe('INTERNAL');
    expect(errorOf(res).message).toMatch(/^assist:/);
    expect(errorOf(res).requestId).toBe('req-123');
  });

  it('answers 404 NOT_FOUND to GET /v1/assist/nope with an ID token', async () => {
    const res = await handler(apiEvent('GET', '/v1/assist/nope'));
    expect(res.statusCode).toBe(404);
    expect(errorOf(res)).toMatchObject({ code: 'NOT_FOUND', message: 'assist: no such route', requestId: 'req-123' });
  });

  it('puts fields and current in an error body only when extra holds them', () => {
    const withFields = errorBody('VALIDATION_FAILED', 'm', 'r', { fields: { text: 'Required' } });
    expect(withFields.error.fields?.text).toBe('Required');
    expect(withFields.error).toMatchObject({ code: 'VALIDATION_FAILED', message: 'm', requestId: 'r' });
    expect('current' in withFields.error).toBe(false);

    const plain = errorBody('VALIDATION_FAILED', 'm', 'r');
    expect(plain).toEqual({ error: { code: 'VALIDATION_FAILED', message: 'm', requestId: 'r' } });
    expect('fields' in plain.error).toBe(false);
    expect('current' in plain.error).toBe(false);
  });

  const requests: Array<[string, () => Promise<APIGatewayProxyStructuredResultV2>, string, number]> = [
    ['a 400 on a known route', () => handler(apiEvent('POST', '/v1/assist/parse')), 'POST /v1/assist/parse', 400],
    ['a 404 on an unknown path', () => handler(apiEvent('GET', '/v1/assist/nope')), 'other', 404],
    [
      'a 401 for an access token',
      () => handler(apiEvent('GET', '/v1/assist/weather', { ...ID_CLAIMS, token_use: 'access' })),
      'GET /v1/assist/weather',
      401,
    ],
  ];

  for (const [name, call, route, status] of requests) {
    it(`writes exactly one http.request line for ${name}, without the email or the token`, async () => {
      const res = await call();
      expect(res.statusCode).toBe(status);

      const requestLines = lines().filter((line) => line.event === 'http.request');
      expect(requestLines).toHaveLength(1);
      expect(requestLines[0]).toMatchObject({ route, status, requestId: 'req-123', stage: 'test' });
      expect(typeof requestLines[0]?.ms).toBe('number');

      expect(written.length).toBeGreaterThan(0);
      for (const line of written) {
        expect(line).not.toContain(EMAIL);
        expect(line).not.toContain(TOKEN);
        expect(line).not.toContain('Asha');
      }
    });
  }
});

// Not one of the plan's six cases. It covers the one branch of the router that they leave out.
describe('assist skeleton, an unexpected throw', () => {
  it('answers 500 INTERNAL and logs http.error without the thrown message', async () => {
    const own = createHandler({
      'POST /v1/assist/x': async () => {
        throw new TypeError(`bad input from ${EMAIL}`);
      },
    });
    const res = await own(apiEvent('POST', '/v1/assist/x'));
    expect(res.statusCode).toBe(500);
    expect(errorOf(res)).toMatchObject({ code: 'INTERNAL', requestId: 'req-123' });
    expect(res.body).not.toContain(EMAIL);

    const errorLines = lines().filter((line) => line.event === 'http.error');
    expect(errorLines).toHaveLength(1);
    expect(errorLines[0]).toMatchObject({ route: 'POST /v1/assist/x', errorName: 'TypeError', requestId: 'req-123', stage: 'test' });
    expect(lines().filter((line) => line.event === 'http.request')).toHaveLength(1);
    for (const line of written) expect(line).not.toContain(EMAIL);
  });
});
