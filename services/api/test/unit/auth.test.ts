import { describe, expect, it } from 'vitest';
import { readCaller } from '../../src/auth';
import { ApiError } from '../../src/http';
import { apiEvent } from './event';

describe('readCaller', () => {
  it('reads sub, email and name, and takes the campus from the email domain', () => {
    const caller = readCaller(apiEvent('GET', '/v1/jobs', { user: { sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi' } }));
    expect(caller).toEqual({ sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi', campus: 'college.ac.in' });
  });

  it('throws UNAUTHENTICATED when there are no claims', () => {
    expect(() => readCaller(apiEvent('GET', '/v1/jobs', { user: null }))).toThrowError(ApiError);
    try {
      readCaller(apiEvent('GET', '/v1/jobs', { user: null }));
    } catch (e) {
      expect((e as ApiError).code).toBe('UNAUTHENTICATED');
    }
  });

  it('throws UNAUTHENTICATED when sub or email is missing or the email has no domain', () => {
    for (const user of [
      { sub: '', email: 'a@college.ac.in', name: 'A' },
      { sub: 's', email: '', name: 'A' },
      { sub: 's', email: 'no-at-sign', name: 'A' },
      { sub: 's', email: 'trailing@', name: 'A' },
    ]) {
      expect(() => readCaller(apiEvent('GET', '/v1/jobs', { user }))).toThrowError(/sign in/i);
    }
  });

  it('falls back to the part before @ when the token has no name', () => {
    const caller = readCaller(apiEvent('GET', '/v1/jobs', { user: { sub: 's', email: 'meera@college.ac.in', name: '' } }));
    expect(caller.name).toBe('meera');
  });
});
