import { describe, expect, it } from 'vitest';
import { readCaller } from '../../src/auth';
import { ApiError } from '../../src/http';
import { apiEvent } from './event';

function refusal(run: () => unknown): ApiError {
  try {
    run();
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
}

describe('readCaller', () => {
  it('reads sub, email and name, and takes the campus from the email domain', () => {
    const caller = readCaller(apiEvent('GET', '/v1/jobs', { user: { sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi' } }));
    expect(caller).toEqual({ sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi', campus: 'college.ac.in' });
  });

  it('throws UNAUTHENTICATED when there are no claims', () => {
    expect(refusal(() => readCaller(apiEvent('GET', '/v1/jobs', { user: null }))).code).toBe('UNAUTHENTICATED');
  });

  it('throws UNAUTHENTICATED for an access token, which passes the authorizer but is not an ID token', () => {
    const user = { sub: 's-1', email: 'ravi@college.ac.in', name: 'Ravi', tokenUse: 'access' };
    expect(refusal(() => readCaller(apiEvent('GET', '/v1/jobs', { user }))).code).toBe('UNAUTHENTICATED');
  });

  it('throws UNAUTHENTICATED when token_use is missing', () => {
    const event = apiEvent('GET', '/v1/jobs');
    delete event.requestContext.authorizer?.jwt?.claims?.token_use;
    expect(refusal(() => readCaller(event)).code).toBe('UNAUTHENTICATED');
  });

  it('throws UNAUTHENTICATED when sub or email is missing or the email has no domain', () => {
    for (const user of [
      { sub: '', email: 'a@college.ac.in', name: 'A' },
      { sub: 's', email: '', name: 'A' },
      { sub: 's', email: 'no-at-sign', name: 'A' },
      { sub: 's', email: 'trailing@', name: 'A' },
    ]) {
      expect(refusal(() => readCaller(apiEvent('GET', '/v1/jobs', { user }))).code).toBe('UNAUTHENTICATED');
    }
  });

  it('logs why it refused, without the email', () => {
    const lines: Array<[string, Record<string, unknown> | undefined]> = [];
    const user = { sub: 's-1', email: 'ravi@college.ac.in', name: 'Ravi', tokenUse: 'access' };
    refusal(() => readCaller(apiEvent('GET', '/v1/jobs', { user }), (event, fields) => lines.push([event, fields])));
    expect(lines).toEqual([['auth.refused', { reason: 'token_use' }]]);
  });

  it('falls back to the part before @ when the token has no name', () => {
    const caller = readCaller(apiEvent('GET', '/v1/jobs', { user: { sub: 's', email: 'meera@college.ac.in', name: '' } }));
    expect(caller.name).toBe('meera');
  });
});
