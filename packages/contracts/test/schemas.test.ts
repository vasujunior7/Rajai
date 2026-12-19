import { describe, expect, it } from 'vitest';
import { CreateJobInput, CounterInput, ERRORS, ErrorBody, ErrorCode, HandoffInput, OfferInput } from '../src/index';

const valid = {
  kind: 'FETCH',
  title: 'Milk from the parlour',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 20,
  deadline: '2026-12-20T19:00:00.000Z',
};

const fieldsOf = (input: unknown) => {
  const r = CreateJobInput.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('CreateJobInput', () => {
  it('accepts a valid job and defaults details to empty', () => {
    const r = CreateJobInput.parse(valid);
    expect(r.details).toBe('');
    expect(r.dropExact).toBeUndefined();
  });

  it('refuses a 2 character title and accepts a 3 character one', () => {
    expect(fieldsOf({ ...valid, title: 'ab' })).toEqual(['title']);
    expect(fieldsOf({ ...valid, title: 'abc' })).toEqual([]);
  });

  it('counts the title after trimming spaces', () => {
    expect(fieldsOf({ ...valid, title: '  ab  ' })).toEqual(['title']);
  });

  it('refuses prices that are not whole rupees from 0 to 500', () => {
    for (const listedPrice of [501, -1, 12.5, '20']) {
      expect(fieldsOf({ ...valid, listedPrice })).toEqual(['listedPrice']);
    }
    expect(fieldsOf({ ...valid, listedPrice: 0 })).toEqual([]);
    expect(fieldsOf({ ...valid, listedPrice: 500 })).toEqual([]);
  });

  it('refuses a deadline that is not ISO 8601 UTC', () => {
    expect(fieldsOf({ ...valid, deadline: 'by 9' })).toEqual(['deadline']);
  });

  it('refuses an unknown kind and long text fields', () => {
    expect(fieldsOf({ ...valid, kind: 'DELIVERY' })).toEqual(['kind']);
    expect(fieldsOf({ ...valid, details: 'x'.repeat(281) })).toEqual(['details']);
    expect(fieldsOf({ ...valid, dropExact: 'x'.repeat(61) })).toEqual(['dropExact']);
  });

  it('strips fields the client must not set', () => {
    const r = CreateJobInput.parse({ ...valid, status: 'DONE', posterId: 'someone-else', version: 9 });
    expect(r).not.toHaveProperty('status');
    expect(r).not.toHaveProperty('posterId');
    expect(r).not.toHaveProperty('version');
  });
});

describe('offer bodies', () => {
  it('refuses a note over 140 characters', () => {
    expect(OfferInput.safeParse({ price: 30, note: 'x'.repeat(141) }).success).toBe(false);
    expect(OfferInput.safeParse({ price: 30, note: 'x'.repeat(140) }).success).toBe(true);
  });

  it('needs a version on a counter', () => {
    expect(CounterInput.safeParse({ price: 25 }).success).toBe(false);
    expect(CounterInput.safeParse({ price: 25, version: 1 }).success).toBe(true);
  });

  it('needs exactly four digits for a handoff code', () => {
    expect(HandoffInput.safeParse({ code: '0427' }).success).toBe(true);
    for (const code of ['427', '04270', 'abcd', 427]) {
      expect(HandoffInput.safeParse({ code }).success).toBe(false);
    }
  });
});

describe('errors', () => {
  it('gives every code a status and a message', () => {
    for (const code of ErrorCode.options) {
      expect(ERRORS[code].status).toBeGreaterThanOrEqual(400);
      expect(ERRORS[code].message.length).toBeGreaterThan(0);
    }
  });

  it('matches the statuses in section 5.4', () => {
    expect(ERRORS.VALIDATION_FAILED.status).toBe(400);
    expect(ERRORS.OWN_JOB.status).toBe(403);
    expect(ERRORS.JOB_NOT_OPEN.status).toBe(409);
    expect(ERRORS.ITEM_BLOCKED.status).toBe(422);
    expect(ERRORS.BAD_CODE.status).toBe(422);
    expect(ERRORS.CODE_LOCKED.status).toBe(423);
    expect(ERRORS.UPSTREAM_DOWN.status).toBe(503);
  });

  it('parses the example error body from section 5.5', () => {
    const body = {
      error: {
        code: 'JOB_NOT_OPEN',
        message: 'Someone else took this job.',
        requestId: 'abc',
        current: { status: 'ASSIGNED', version: 2 },
      },
    };
    expect(ErrorBody.parse(body)).toEqual(body);
  });
});
