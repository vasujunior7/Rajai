import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decide, handler, isAllowed } from '../src/index';

const SMOKE = 'smoke.oddjobs.test';
const COLLEGE_ONLY = 'Use your college email address to sign up';
const CANNOT = 'This email address cannot sign up here';

// Built from code points, so that no tool can write a plain letter in their place.
const KELVIN_SIGN = String.fromCodePoint(0x212a);
const FULL_WIDTH_K = String.fromCodePoint(0xff4b);
const CYRILLIC_O = String.fromCodePoint(0x043e);
const IDEOGRAPHIC_STOP = String.fromCodePoint(0x3002);

const PLAN_ROWS: Array<[email: string, triggerSource: string, domains: string[], expected: boolean]> = [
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

describe('isAllowed', () => {
  it.each(PLAN_ROWS)('%j from %s with domains %j gives %s', (email, triggerSource, domains, expected) => {
    expect(isAllowed(email, triggerSource, { domains, smokeDomain: SMOKE })).toBe(expected);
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

  it('lets an unlisted domain in on an open stage only', () => {
    const cfg = { domains: ['college.ac.in'], smokeDomain: SMOKE };
    expect(isAllowed('a@gmail.com', 'PreSignUp_SignUp', cfg)).toBe(false);
    expect(isAllowed('a@gmail.com', 'PreSignUp_SignUp', { ...cfg, signUpMode: 'closed' })).toBe(false);
    expect(isAllowed('a@gmail.com', 'PreSignUp_SignUp', { ...cfg, signUpMode: 'open' })).toBe(true);
  });
});

describe('decide', () => {
  const closed = { domains: ['college.ac.in', 'k.example'], smokeDomain: SMOKE, signUpMode: 'closed' as const };
  const open = { ...closed, signUpMode: 'open' as const };
  const modes = [closed, open];

  it('refuses every trigger source but public sign-up and admin create, before it reads the address', () => {
    for (const cfg of modes) {
      for (const source of ['PreSignUp_ExternalProvider', 'PostConfirmation_ConfirmSignUp', 'presignup_signup', 'unknown', '']) {
        expect(decide('a@college.ac.in', source, cfg)).toEqual({ verdict: 'refused', message: CANNOT });
        expect(decide(`r@${SMOKE}`, source, cfg)).toEqual({ verdict: 'refused', message: CANNOT });
        expect(decide('a@gmail.com', source, cfg)).toEqual({ verdict: 'refused', message: CANNOT });
      }
    }
  });

  it('refuses a malformed address in both modes', () => {
    const malformed = [
      '', 'college.ac.in', '@college.ac.in', 'a@', '@', 'a@college.ac.in ', 'a@college ac.in', 'a@college_ac.in',
      'a@college.ac.in\n', 'a@col!ege.ac.in', 'a@college.ac.in/x', `a@c${CYRILLIC_O}llege.ac.in`,
      `a@college${IDEOGRAPHIC_STOP}ac.in`, `a@${FULL_WIDTH_K}.example`,
    ];
    for (const cfg of modes) {
      for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
        for (const email of malformed) {
          expect(decide(email, source, cfg), JSON.stringify(email)).toEqual({ verdict: 'refused', message: CANNOT });
        }
      }
    }
  });

  it('refuses a domain with an empty label, a hyphen at the end of a label or no dot, in both modes', () => {
    const malformed = [
      `r@${SMOKE}.`, 'a@college.ac.in.', 'a@gmail.com.', 'a@...', 'a@.', 'a@.college.ac.in', 'a@college..ac.in', 'a@a..b',
      'a@-a.b', 'a@a-.b', 'a@a.-b', 'a@a.b-', 'a@-', 'a@localhost', 'a@college',
    ];
    for (const cfg of modes) {
      for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
        for (const email of malformed) {
          expect(decide(email, source, cfg), `${email} from ${source} on ${cfg.signUpMode}`).toEqual({
            verdict: 'refused',
            message: CANNOT,
          });
        }
      }
    }
  });

  it('still takes a hyphen inside a label, a label of one character and a label of digits', () => {
    for (const email of ['a@my-college.example', 'a@a.b', 'a@1.2', 'a@a--b.example']) {
      expect(decide(email, 'PreSignUp_SignUp', open), email).toEqual({ verdict: 'guest' });
      expect(decide(email, 'PreSignUp_SignUp', closed), email).toEqual({ verdict: 'refused', message: COLLEGE_ONLY });
    }
  });

  it('decides a domain of 400,000 characters in well under a second', () => {
    const long = [`a@${'a-'.repeat(200_000)}.b`, `a@${'a.'.repeat(200_000)}`, `a@${'-'.repeat(400_000)}`, `a@${'a'.repeat(400_000)}!`];
    const started = performance.now();
    for (const email of long) {
      expect(decide(email, 'PreSignUp_SignUp', open), email.slice(0, 12)).toEqual({ verdict: 'refused', message: CANNOT });
    }
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses a look-alike that lower-cases to a listed domain or to the smoke domain', () => {
    expect(`${KELVIN_SIGN}.example`.toLowerCase()).toBe('k.example');
    for (const cfg of modes) {
      expect(decide(`a@${KELVIN_SIGN}.example`, 'PreSignUp_SignUp', cfg)).toEqual({ verdict: 'refused', message: CANNOT });
      expect(decide(`a@smo${KELVIN_SIGN}e.oddjobs.test`, 'PreSignUp_AdminCreateUser', cfg)).toEqual({
        verdict: 'refused',
        message: CANNOT,
      });
    }
    expect(decide('a@K.example', 'PreSignUp_SignUp', closed)).toEqual({ verdict: 'listed' });
  });

  it('lets the smoke domain in for admin create only, in both modes, also when it is listed', () => {
    for (const cfg of [...modes, { ...open, domains: [SMOKE] }, { ...closed, domains: [SMOKE] }]) {
      expect(decide(`r@${SMOKE}`, 'PreSignUp_AdminCreateUser', cfg)).toEqual({ verdict: 'smoke' });
      expect(decide('r@SMOKE.oddjobs.TEST', 'PreSignUp_AdminCreateUser', cfg)).toEqual({ verdict: 'smoke' });
      expect(decide(`r@${SMOKE}`, 'PreSignUp_SignUp', cfg)).toEqual({ verdict: 'refused', message: CANNOT });
    }
  });

  it('gives a listed domain the verdict listed in both modes and for both sources', () => {
    for (const cfg of modes) {
      for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
        expect(decide('a@college.ac.in', source, cfg)).toEqual({ verdict: 'listed' });
        expect(decide('A@College.AC.IN', source, cfg)).toEqual({ verdict: 'listed' });
      }
    }
  });

  it('refuses any other domain on a closed stage and lets it in as a guest on an open one', () => {
    for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
      for (const email of ['a@gmail.com', 'a@college.ac.in.evil.com', 'a@students.college.ac.in', 'a@xn--80ak6aa92e.com']) {
        expect(decide(email, source, closed)).toEqual({ verdict: 'refused', message: COLLEGE_ONLY });
        expect(decide(email, source, { ...closed, signUpMode: undefined })).toEqual({ verdict: 'refused', message: COLLEGE_ONLY });
        expect(decide(email, source, open)).toEqual({ verdict: 'guest' });
      }
    }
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
  const thrownBy = (input: Parameters<typeof handler>[0]): Promise<unknown> =>
    handler(input, context).then(
      () => undefined,
      (error: unknown) => error,
    );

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
    vi.stubEnv('SIGN_UP_MODE', 'closed');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(PLAN_ROWS)('for %j from %s with domains %j: returns the event (%s) or throws', async (email, triggerSource, domains, expected) => {
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', domains.join(','));
    const input = event(email, triggerSource);
    const before = structuredClone(input);
    if (expected) {
      await expect(handler(input, context)).resolves.toEqual(before);
    } else {
      const error = await thrownBy(input);
      expect(error).toBeInstanceOf(Error);
      expect([COLLEGE_ONLY, CANNOT]).toContain((error as Error).message);
    }
    expect(input).toEqual(before);
  });

  it('returns the event of a listed address with nothing changed, in both modes', async () => {
    for (const mode of ['closed', 'open']) {
      vi.stubEnv('SIGN_UP_MODE', mode);
      for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
        const input = event('a@college.ac.in', source);
        const before = structuredClone(input);
        expect(await handler(input, context)).toEqual(before);
      }
    }
  });

  it('logs one JSON line with the verdict, the mode, the request id and the stage, and never the address', async () => {
    await handler(event('a.student@students.college.ac.in', 'PreSignUp_SignUp'), context);
    expect(lines).toHaveLength(1);
    expect(lines[0].endsWith('\n')).toBe(true);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'PreSignUp_SignUp',
      domainAllowed: true,
      verdict: 'listed',
      signUpMode: 'closed',
      requestId: 'req-123',
      stage: 'dev-test',
    });
    expect(lines[0]).not.toContain('a.student');
    expect(lines[0]).not.toContain('college.ac.in');
    expect(lines[0]).not.toContain('Asha');
  });

  it('throws the college text for an unlisted domain on a closed stage, and logs the refusal', async () => {
    const error = await thrownBy(event('someone@gmail.com', 'PreSignUp_SignUp'));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Use your college email address to sign up');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'PreSignUp_SignUp',
      domainAllowed: false,
      verdict: 'refused',
      signUpMode: 'closed',
      requestId: 'req-123',
      stage: 'dev-test',
    });
    expect(lines[0]).not.toContain('someone');
    expect(lines[0]).not.toContain('gmail');
  });

  it('ends no refusal with a full stop, because Cognito appends one', async () => {
    const refused = [
      event('someone@gmail.com', 'PreSignUp_SignUp'),
      event('not-an-address', 'PreSignUp_SignUp'),
      event(`r@${SMOKE}`, 'PreSignUp_SignUp'),
      event('a@college.ac.in', 'PreSignUp_ExternalProvider'),
    ];
    const messages = new Set<string>();
    for (const input of refused) {
      const error = await thrownBy(input);
      expect(error).toBeInstanceOf(Error);
      const { message } = error as Error;
      expect(message).toMatch(/[a-z]$/);
      messages.add(message);
    }
    expect([...messages].sort()).toEqual([CANNOT, COLLEGE_ONLY]);
  });

  it('lets the smoke domain in for an admin-created user only, with the verdict smoke', async () => {
    const admin = event('r@smoke.oddjobs.test', 'PreSignUp_AdminCreateUser');
    const before = structuredClone(admin);
    await expect(handler(admin, context)).resolves.toEqual(before);
    expect(JSON.parse(lines[0]).verdict).toBe('smoke');
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(new Error(CANNOT));
    expect(JSON.parse(lines[1]).verdict).toBe('refused');
  });

  it('refuses a public smoke sign-up when the smoke domain is also in the allowed list', async () => {
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', `college.ac.in,${SMOKE}`);
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(new Error(CANNOT));
  });

  it('keeps the smoke rule when SMOKE_EMAIL_DOMAIN is not set', async () => {
    vi.stubEnv('SMOKE_EMAIL_DOMAIN', undefined);
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', `college.ac.in,${SMOKE}`);
    await expect(handler(event('r@smoke.oddjobs.test', 'PreSignUp_SignUp'), context)).rejects.toThrow(new Error(CANNOT));
  });

  it('refuses everyone but the smoke users when no domain is configured on a closed stage', async () => {
    vi.stubEnv('ALLOWED_EMAIL_DOMAINS', undefined);
    await expect(handler(event('a@college.ac.in', 'PreSignUp_SignUp'), context)).rejects.toThrow(new Error(COLLEGE_ONLY));
    const admin = event('r@smoke.oddjobs.test', 'PreSignUp_AdminCreateUser');
    await expect(handler(admin, context)).resolves.toEqual(structuredClone(admin));
  });

  it('refuses an event that carries no email, in both modes', async () => {
    for (const mode of ['closed', 'open']) {
      vi.stubEnv('SIGN_UP_MODE', mode);
      const input = { triggerSource: 'PreSignUp_SignUp', request: { userAttributes: {} } };
      await expect(handler(input, context)).rejects.toThrow(new Error(CANNOT));
      expect(JSON.parse(lines.at(-1) ?? '{}').domainAllowed).toBe(false);
    }
  });

  it('logs "unknown" when the stage, the request id or the trigger source is missing, and refuses', async () => {
    vi.stubEnv('STAGE', undefined);
    await expect(handler({ request: { userAttributes: { email: 'a@gmail.com' } } }, {})).rejects.toThrow(new Error(CANNOT));
    expect(JSON.parse(lines[0])).toEqual({
      event: 'auth.presignup',
      triggerSource: 'unknown',
      domainAllowed: false,
      verdict: 'refused',
      signUpMode: 'closed',
      requestId: 'unknown',
      stage: 'unknown',
    });
  });

  describe('on an open stage', () => {
    beforeEach(() => {
      vi.stubEnv('SIGN_UP_MODE', 'open');
    });

    it('confirms a guest who signs up in public, and never marks the address verified', async () => {
      const input = event('someone@gmail.com', 'PreSignUp_SignUp');
      const before = structuredClone(input);
      const output = await handler(input, context);
      expect(output).toEqual({
        ...before,
        response: { autoConfirmUser: true, autoVerifyEmail: false, autoVerifyPhone: false },
      });
      expect(JSON.parse(lines[0])).toEqual({
        event: 'auth.presignup',
        triggerSource: 'PreSignUp_SignUp',
        domainAllowed: true,
        verdict: 'guest',
        signUpMode: 'open',
        requestId: 'req-123',
        stage: 'dev-test',
      });
      expect(lines[0]).not.toContain('someone');
      expect(lines[0]).not.toContain('gmail');
    });

    it('changes nothing for a guest whom an admin creates, because Cognito ignores the flags there', async () => {
      const input = event('someone@gmail.com', 'PreSignUp_AdminCreateUser');
      const before = structuredClone(input);
      expect(await handler(input, context)).toEqual(before);
      expect(JSON.parse(lines[0]).verdict).toBe('guest');
    });

    it('still sends a listed address through the code email, with no flag set', async () => {
      const input = event('a@college.ac.in', 'PreSignUp_SignUp');
      const before = structuredClone(input);
      expect(await handler(input, context)).toEqual(before);
      expect(JSON.parse(lines[0])).toMatchObject({ verdict: 'listed', signUpMode: 'open' });
    });

    it('still refuses a malformed address, a look-alike, a public smoke sign-up and another trigger source', async () => {
      vi.stubEnv('ALLOWED_EMAIL_DOMAINS', 'college.ac.in,k.example');
      const refused = [
        event('not-an-address', 'PreSignUp_SignUp'),
        event(`a@${KELVIN_SIGN}.example`, 'PreSignUp_SignUp'),
        event(`r@${SMOKE}`, 'PreSignUp_SignUp'),
        event('someone@gmail.com', 'PreSignUp_ExternalProvider'),
      ];
      for (const input of refused) {
        const before = structuredClone(input);
        await expect(handler(input, context)).rejects.toThrow(new Error(CANNOT));
        expect(input).toEqual(before);
      }
      expect(lines.map((line) => JSON.parse(line).verdict)).toEqual(['refused', 'refused', 'refused', 'refused']);
    });

    it('refuses a domain with an empty label or a hyphen at the end of a label, and confirms nobody', async () => {
      const malformed = [`r@${SMOKE}.`, 'a@college.ac.in.', 'someone@gmail.com.', 'a@...', 'a@-a.b', 'a@a-.b', 'a@a..b', 'a@localhost'];
      for (const source of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser']) {
        for (const email of malformed) {
          const input = event(email, source);
          const before = structuredClone(input);
          await expect(handler(input, context), `${email} from ${source}`).rejects.toThrow(new Error(CANNOT));
          expect(input).toEqual(before);
        }
      }
      expect(lines.map((line) => JSON.parse(line).verdict)).toEqual(Array.from({ length: 16 }, () => 'refused'));
    });
  });

  it('counts every SIGN_UP_MODE value but "open" as closed', async () => {
    for (const value of ['OPEN', 'Open', ' open', 'open ', 'true', 'yes', '1', '', undefined]) {
      vi.stubEnv('SIGN_UP_MODE', value);
      await expect(handler(event('someone@gmail.com', 'PreSignUp_SignUp'), context), String(value)).rejects.toThrow(
        new Error(COLLEGE_ONLY),
      );
      expect(JSON.parse(lines.at(-1) ?? '{}').signUpMode).toBe('closed');
    }
  });
});
