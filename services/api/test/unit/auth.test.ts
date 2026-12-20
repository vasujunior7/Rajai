import { describe, expect, it } from 'vitest';
import { boardsFrom, readCaller } from '../../src/auth';
import { ApiError } from '../../src/http';
import { ACCESS_CLAIMS, apiEvent, BOARDS } from './event';

const quiet = () => {};
const ID_CLAIMS = { sub: 's-1', email: 'ravi@college.ac.in', email_verified: 'true', name: 'Ravi', token_use: 'id' };

function refusal(claims: Record<string, unknown> | undefined) {
  const lines: Array<Record<string, unknown>> = [];
  const event = apiEvent('GET', '/v1/jobs', claims ? { claims } : { user: null });
  try {
    readCaller(event, BOARDS, (name, fields) => lines.push({ event: name, ...fields }));
  } catch (e) {
    return { code: e instanceof ApiError ? e.code : 'not an ApiError', lines };
  }
  return { code: 'no refusal', lines };
}

describe('readCaller', () => {
  it('reads sub, email and name, and takes the campus from the email domain', () => {
    const event = apiEvent('GET', '/v1/jobs', { user: { sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi' } });
    const caller = readCaller(event, BOARDS, quiet);
    expect(caller).toEqual({ sub: 's-1', email: 'Ravi@College.AC.IN', name: 'Ravi', campus: 'college.ac.in' });
  });

  it('throws UNAUTHENTICATED when there are no claims', () => {
    expect(() => readCaller(apiEvent('GET', '/v1/jobs', { user: null }), BOARDS, quiet)).toThrowError(ApiError);
    expect(refusal(undefined).code).toBe('UNAUTHENTICATED');
  });

  it('throws UNAUTHENTICATED when sub or email is missing or the email has no domain', () => {
    for (const user of [
      { sub: '', email: 'a@college.ac.in', name: 'A' },
      { sub: 's', email: '', name: 'A' },
      { sub: 's', email: 'no-at-sign', name: 'A' },
      { sub: 's', email: 'trailing@', name: 'A' },
    ]) {
      expect(() => readCaller(apiEvent('GET', '/v1/jobs', { user }), BOARDS, quiet)).toThrowError(/sign in/i);
    }
  });

  it('falls back to the part before @ when the token has no name', () => {
    const event = apiEvent('GET', '/v1/jobs', { user: { sub: 's', email: 'meera@college.ac.in', name: '' } });
    expect(readCaller(event, BOARDS, quiet).name).toBe('meera');
  });
});

describe('the token rule', () => {
  it('refuses an access token', () => {
    expect(refusal(ACCESS_CLAIMS).code).toBe('UNAUTHENTICATED');
  });

  it('refuses a token whose token_use is not id, whatever else it carries', () => {
    expect(refusal({ ...ID_CLAIMS, token_use: 'access' }).code).toBe('UNAUTHENTICATED');
    expect(refusal({ ...ID_CLAIMS, token_use: 'ID' }).code).toBe('UNAUTHENTICATED');
  });

  it('refuses a token with no token_use claim', () => {
    const { token_use: _, ...claims } = ID_CLAIMS;
    expect(refusal(claims).code).toBe('UNAUTHENTICATED');
  });

  it('accepts an ID token', () => {
    expect(refusal(ID_CLAIMS).code).toBe('no refusal');
  });

  it('logs why it refused, and no claim of the token', () => {
    expect(refusal({ ...ID_CLAIMS, token_use: 'access' }).lines).toEqual([{ event: 'auth.refused', reason: 'token_use' }]);
    expect(refusal({ ...ID_CLAIMS, sub: '' }).lines).toEqual([{ event: 'auth.refused', reason: 'no_sub' }]);
    expect(refusal({ ...ID_CLAIMS, email: '' }).lines).toEqual([{ event: 'auth.refused', reason: 'no_email' }]);
    expect(refusal(ID_CLAIMS).lines).toEqual([]);
  });
});

describe("the caller's board", () => {
  const campusOf = (claims: Record<string, unknown>) =>
    readCaller(apiEvent('GET', '/v1/jobs', { claims: { ...ID_CLAIMS, ...claims } }), BOARDS, quiet).campus;

  it('is the domain for the smoke domain, verified or not', () => {
    expect(campusOf({ email: 'poster@smoke.oddjobs.test', email_verified: 'false' })).toBe('smoke.oddjobs.test');
  });

  it('is the domain for a listed domain with a verified address', () => {
    expect(campusOf({ email: 'ravi@college.ac.in', email_verified: 'true' })).toBe('college.ac.in');
    expect(campusOf({ email: 'ravi@college.ac.in', email_verified: true })).toBe('college.ac.in');
  });

  it('is open for a listed domain whose address is not verified', () => {
    for (const email_verified of ['false', false, undefined, 'TRUE', 1]) {
      expect(campusOf({ email: 'ravi@college.ac.in', email_verified })).toBe('open');
    }
  });

  it('is open for any other domain', () => {
    expect(campusOf({ email: 'guest@example.com', email_verified: 'true' })).toBe('open');
  });
});

describe('boardsFrom', () => {
  it('reads the list of domains and the smoke domain, lower-cased and trimmed', () => {
    const boards = boardsFrom({ ALLOWED_EMAIL_DOMAINS: ' College.AC.in, other.edu ,', SMOKE_EMAIL_DOMAIN: 'Smoke.Oddjobs.Test' });
    expect(boards).toEqual({ listed: ['college.ac.in', 'other.edu'], smokeDomain: 'smoke.oddjobs.test' });
  });

  it('gives an empty list when the stage lists no domain', () => {
    expect(boardsFrom({}).listed).toEqual([]);
    expect(boardsFrom({ ALLOWED_EMAIL_DOMAINS: '' }).listed).toEqual([]);
  });
});
