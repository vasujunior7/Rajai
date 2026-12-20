import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/http';
import {
  decodeCursor,
  encodeCursor,
  feedSk,
  jobPk,
  offeredSk,
  offerSk,
  openPk,
  postedSk,
  runningSk,
  userPk,
} from '../../src/keys';

describe('keys', () => {
  it('builds the exact strings of section 5.6', () => {
    const at = '2026-12-20T18:00:00.000Z';
    expect(jobPk('J1')).toBe('JOB#J1');
    expect(offerSk('R1')).toBe('OFFER#R1');
    expect(userPk('U1')).toBe('USER#U1');
    expect(openPk('college.ac.in')).toBe('OPEN#college.ac.in');
    expect(feedSk(at, 'J1')).toBe(`${at}#J1`);
    expect(postedSk(at, 'J1')).toBe(`${at}#JOB#J1`);
    expect(runningSk(at, 'J1')).toBe(`${at}#JOB#J1`);
    expect(offeredSk(at, 'J1')).toBe(`${at}#OFFER#J1`);
  });
});

describe('feed cursor', () => {
  const key = { PK: 'JOB#J1', SK: 'META', GSI1PK: 'OPEN#college.ac.in', GSI1SK: '2026-12-20T18:00:00.000Z#J1' };
  const code = (run: () => unknown) => {
    try {
      run();
    } catch (e) {
      return e instanceof ApiError ? e.code : 'other';
    }
    return 'none';
  };

  it('survives a round trip', () => {
    expect(decodeCursor(encodeCursor(key), 'college.ac.in')).toEqual(key);
  });

  it('refuses garbage with 400', () => {
    for (const bad of ['%%%', 'bm90IGpzb24', encodeCursor({ PK: 'x' } as never), Buffer.from('[1]').toString('base64url')]) {
      expect(code(() => decodeCursor(bad, 'college.ac.in'))).toBe('VALIDATION_FAILED');
    }
  });

  it("refuses another campus's cursor", () => {
    expect(code(() => decodeCursor(encodeCursor(key), 'other.ac.in'))).toBe('VALIDATION_FAILED');
  });

  it('refuses a cursor with an extra key or a non-string value', () => {
    expect(code(() => decodeCursor(encodeCursor({ ...key, extra: 'x' }), 'college.ac.in'))).toBe('VALIDATION_FAILED');
    expect(code(() => decodeCursor(encodeCursor({ ...key, SK: 1 }), 'college.ac.in'))).toBe('VALIDATION_FAILED');
  });
});
