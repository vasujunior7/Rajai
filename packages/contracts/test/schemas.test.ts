import { describe, expect, it } from 'vitest';
import {
  CreateJobInput,
  CounterInput,
  ERRORS,
  ErrorBody,
  ErrorCode,
  HandoffInput,
  Job,
  OfferInput,
  ParseResponse,
  Point,
} from '../src/index';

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

describe('a place on CreateJobInput', () => {
  it('accepts a job with no place, and a job with both values', () => {
    const none = CreateJobInput.parse(valid);
    expect(none).not.toHaveProperty('lat');
    expect(none).not.toHaveProperty('lon');
    expect(CreateJobInput.parse({ ...valid, lat: 26.76, lon: 80.95 })).toMatchObject({ lat: 26.76, lon: 80.95 });
  });

  it('refuses one value without the other and names the missing one', () => {
    expect(fieldsOf({ ...valid, lat: 26.76 })).toEqual(['lon']);
    expect(fieldsOf({ ...valid, lon: 80.95 })).toEqual(['lat']);
  });

  it('refuses a value outside its limits and accepts the limits', () => {
    for (const lat of [90.01, -90.01]) expect(fieldsOf({ ...valid, lat, lon: 0 })).toEqual(['lat']);
    for (const lon of [180.01, -180.01]) expect(fieldsOf({ ...valid, lat: 0, lon })).toEqual(['lon']);
    for (const [lat, lon] of [[90, 180], [-90, -180]]) expect(fieldsOf({ ...valid, lat, lon })).toEqual([]);
  });

  it('refuses a value that is not a number', () => {
    for (const lat of ['26.76', null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(fieldsOf({ ...valid, lat, lon: 80.95 })).toEqual(['lat']);
    }
  });
});

describe('Point', () => {
  it('needs both values inside their limits', () => {
    expect(Point.safeParse({ lat: 26.76, lon: 80.95 }).success).toBe(true);
    expect(Point.safeParse({ lat: 26.76 }).success).toBe(false);
    expect(Point.safeParse({ lat: 91, lon: 0 }).success).toBe(false);
  });
});

describe('Job', () => {
  const job = {
    jobId: '01JFG3T9Z5X8Q2R7V4N6M1K0HC',
    campus: 'open',
    kind: 'FETCH',
    title: 'Milk from the parlour',
    details: '',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    listedPrice: 20,
    deadline: '2026-12-20T19:00:00.000Z',
    status: 'OPEN',
    posterId: 'poster-1',
    posterName: 'Asha',
    version: 1,
    createdAt: '2026-12-20T18:00:00.000Z',
    updatedAt: '2026-12-20T18:00:00.000Z',
  };

  it('parses a job, with a distance or without one', () => {
    expect(Job.parse(job)).toEqual(job);
    expect(Job.parse({ ...job, distanceKm: 1.2 }).distanceKm).toBe(1.2);
    expect(Job.safeParse({ ...job, distanceKm: -0.1 }).success).toBe(false);
  });

  it('has no lat and no lon, so a stored place never reaches an answer', () => {
    const parsed = Job.parse({ ...job, lat: 26.76, lon: 80.95 });
    expect(parsed).not.toHaveProperty('lat');
    expect(parsed).not.toHaveProperty('lon');
  });

  it('needs a ULID as the job id', () => {
    expect(Job.safeParse({ ...job, jobId: 'job-1' }).success).toBe(false);
  });
});

describe('ParseResponse', () => {
  it('keeps the category and the matched word of a refused text', () => {
    const body = { draft: { kind: 'FETCH' }, blocked: { category: 'DRUGS', matched: 'ganja' } };
    expect(ParseResponse.parse(body)).toEqual(body);
  });

  it('has no blocked key for a text that passes', () => {
    expect(ParseResponse.parse({ draft: {} })).toEqual({ draft: {} });
  });
});

describe('errors', () => {
  it('gives every code a status and a message', () => {
    for (const code of ErrorCode.options) {
      expect(ERRORS[code].status).toBeGreaterThanOrEqual(400);
      expect(ERRORS[code].message.length).toBeGreaterThan(0);
    }
  });

  it('holds the codes of sections 5.4 and 5.5 and no other', () => {
    const listed = [
      'VALIDATION_FAILED', 'ITEM_BLOCKED', 'NOT_FOUND', 'OWN_JOB', 'JOB_NOT_OPEN', 'OFFER_EXISTS', 'NOT_YOUR_TURN',
      'OFFER_CHANGED', 'OFFER_CLOSED', 'ROUND_LIMIT', 'BAD_STATE', 'BAD_CODE', 'CODE_LOCKED', 'UPSTREAM_DOWN',
      'UNAUTHENTICATED', 'FORBIDDEN', 'RATE_LIMITED', 'INTERNAL',
    ];
    expect([...ErrorCode.options].sort()).toEqual(listed.sort());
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
