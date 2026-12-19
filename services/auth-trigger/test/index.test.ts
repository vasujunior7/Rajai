import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { handler, isAllowed } from '../src/index';

const SMOKE = 'smoke.oddjobs.test';
const MESSAGE = 'Use your college email address to sign up';

describe('isAllowed', () => {
  const cases: Array<[email: string, triggerSource: string, domains: string[], expected: boolean]> = [
    ['a@college.ac.in', 'PreSignUp_SignUp', ['college.ac.in'], true],
    ['A@College.AC.IN', 'PreSignUp_SignUp', ['college.ac.in'], true],
    ['a@gmail.com', 'PreSignUp_SignUp', ['college.ac.in'], false],
    ['a@college.ac.in.evil.com', 'PreSignUp_SignUp', ['college.ac.in'], false],
    ['a@students.college.ac.in', 'PreSignUp_SignUp', ['college.ac.in'], false],
    ['a@students.college.ac.in', 'PreSignUp_SignUp', ['college.ac.in', 'students.college.ac.in'], true],
    // The domain is the text after the last "@".
    ['a@b@college.ac.in', 'PreSignUp_SignUp', ['college.ac.in'], true],
    ['', 'PreSignUp_SignUp', ['college.ac.in'], false],
    ['a@college.ac.in', 'PreSignUp_SignUp', [], false],
    ['a@college.ac.in', 'PreSignUp_AdminCreateUser', ['college.ac.in'], true],
    ['r@smoke.oddjobs.test', 'PreSignUp_AdminCreateUser', ['college.ac.in'], true],
    ['r@smoke.oddjobs.test', 'PreSignUp_SignUp', ['college.ac.in'], false],
    // The smoke domain never signs up in public, also when someone lists it.
    ['r@smoke.oddjobs.test', 'PreSignUp_SignUp', ['college.ac.in', 'smoke.oddjobs.test'], false],
    ['r@smoke.oddjobs.test', 'PreSignUp_ExternalProvider', ['college.ac.in'], false],
  ];

  it.each(cases)('%j from %s with domains %j gives %s', (email, triggerSource, domains, expected) => {
    expect(isAllowed(email, triggerSource, { domains, smokeDomain: SMOKE })).toBe(expected);
  });

  it('has a row for each of the 14 cases of the plan', () => {
    expect(cases).toHaveLength(14);
  });

  it('refuses an address with no domain, no local part or no "@"', () => {
    const cfg = { domains: ['college.ac.in'], smokeDomain: SMOKE };
    expect(isAllowed('a@', 'PreSignUp_SignUp', cfg)).toBe(false);
    expect(isAllowed('@college.ac.in', 'PreSignUp_SignUp', cfg)).toBe(false);
    expect(isAllowed('college.ac.in', 'PreSignUp_SignUp', cfg)).toBe(false);
    expect(isAllowed('a@college.ac.in ', 'PreSignUp_SignUp', cfg)).toBe(false);
  });

  it('compares a listed domain without regard to case or outer spaces', () => {
    expect(isAllowed('a@college.ac.in', 'PreSignUp_SignUp', { domains: [' College.AC.in '], smokeDomain: SMOKE })).toBe(true);
  });

  it('keeps the smoke rule when the smoke domain is written in capitals', () => {
    const cfg = { domains: ['college.ac.in', SMOKE], smokeDomain: 'SMOKE.oddjobs.TEST' };
    expect(isAllowed('r@Smoke.Oddjobs.Test', 'PreSignUp_SignUp', cfg)).toBe(false);
    expect(isAllowed('r@Smoke.Oddjobs.Test', 'PreSignUp_AdminCreateUser', cfg)).toBe(true);
  });

  it('never matches an empty entry of the domain list', () => {
    expect(isAllowed('a@college.ac.in', 'PreSignUp_SignUp', { domains: ['', ' '], smokeDomain: '' })).toBe(false);
  });
});

describe('handler', () => {
  const event = (email: string, triggerSource: string) => ({
    version: '1',
    triggerSource,
    userPoolId: 'pool',
    userName: 'user-1',
    request: { userAttributes: { email, name: 'Asha' } },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  });
  const context = { awsRequestId: 'req-123' };

  let lines: string[];

  beforeEach(() => {
    lines = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    });
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', 'college.ac.in, Students.College.ac.in');
    vi.stubEnv('SMOKE_EMAIL_DOMAIN', SMOKE);
    vi.stubEnv('STAGE', 'dev-test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns the event unchanged for an allowed address', async () => {
    const input = event('a@college.ac.in', 'PreSignUp_SignUp');
    const output = await handler(input, context);
    expect(output).toBe(input);
    expect(output.response).toEqual({ autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false });
  });

  it('logs one JSON line with the request id and the stage, and never the address', async () => {
    await handler(event('a.student@students.college.ac.in', 'PreSignUp_SignUp'), context);
    expect(lines).toHaveLength(1);
    expect(lines[0].endsWith('\n')).toBe(true);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'PreSignUp_SignUp',
      domainAllowed: true,
      requestId: 'req-123',
      stage: 'dev-test',
    });
    expect(lines[0]).not.toContain('a.student');
    expect(lines[0]).not.toContain('college.ac.in');
    expect(lines[0]).not.toContain('Asha');
  });

  it('throws the message without a full stop for a refused address, and logs the refusal', async () => {
    await expect(handler(event('someone@gmail.com', 'PreSignUp_SignUp'), context)).rejects.toThrow(
      new Error(MESSAGE),
    );
    expect(MESSAGE.endsWith('.')).toBe(false);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'PreSignUp_SignUp',
      domainAllowed: false,
      requestId: 'req-123',
      stage: 'dev-test',
    });
    expect(lines[0]).not.toContain('someone');
    expect(lines[0]).not.toContain('gmail');
  });

  it('lets the smoke domain in for an admin-created user only', async () => {
    const admin = event('r@smoke.oddjobs.test', 'PreSignUp_AdminCreateUser');
    await expect(handler(admin, context)).resolves.toBe(admin);
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(MESSAGE);
  });

  it('refuses a public smoke sign-up when the smoke domain is also in the allowed list', async () => {
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', `college.ac.in,${SMOKE}`);
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(MESSAGE);
  });

  it('keeps the smoke rule when SMOKE_EMAIL_DOMAIN is not set', async () => {
    vi.stubEnv('SMOKE_EMAIL_DOMAIN', undefined);
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', `college.ac.in,${SMOKE}`);
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(MESSAGE);
  });

  it('refuses everyone but the smoke users when no domain is configured', async () => {
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', undefined);
    await expect(handler(event('a@college.ac.in', 'PreSignUp_SignUp'), context)).rejects.toThrow(MESSAGE);
  });

  it('refuses an event that carries no email', async () => {
    const input = { triggerSource: 'PreSignUp_SignUp', request: { userAttributes: {} } };
    await expect(handler(input, context)).rejects.toThrow(MESSAGE);
    expect(JSON.parse(lines[0]).domainAllowed).toBe(false);
  });

  it('logs "unknown" when the stage, the request id or the trigger source is missing', async () => {
    vi.stubEnv('STAGE', undefined);
    await expect(handler({ request: { userAttributes: { email: 'a@gmail.com' } } }, {})).rejects.toThrow(MESSAGE);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'unknown',
      domainAllowed: false,
      requestId: 'unknown',
      stage: 'unknown',
    });
  });
});
