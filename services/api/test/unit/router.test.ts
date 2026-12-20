import { describe, expect, it } from 'vitest';
import { matchRoute } from '../../src/router';

describe('matchRoute', () => {
  const cases: Array<[string, string, string, Record<string, string>]> = [
    ['GET', '/health', 'health', {}],
    ['POST', '/v1/jobs', 'postJob', {}],
    ['GET', '/v1/jobs', 'feed', {}],
    ['GET', '/v1/jobs/mine', 'mine', {}],
    ['GET', '/v1/jobs/01JF00', 'getJob', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/claim', 'claim', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/offers', 'makeOffer', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/offers/r-9/counter', 'counter', { jobId: '01JF00', runnerId: 'r-9' }],
    ['POST', '/v1/jobs/01JF00/offers/r-9/accept', 'accept', { jobId: '01JF00', runnerId: 'r-9' }],
    ['POST', '/v1/jobs/01JF00/offers/r-9/decline', 'decline', { jobId: '01JF00', runnerId: 'r-9' }],
    ['POST', '/v1/jobs/01JF00/offers/r-9/withdraw', 'withdraw', { jobId: '01JF00', runnerId: 'r-9' }],
    ['POST', '/v1/jobs/01JF00/pickup', 'pickup', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/handoff', 'handoff', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/release', 'release', { jobId: '01JF00' }],
    ['POST', '/v1/jobs/01JF00/cancel', 'cancel', { jobId: '01JF00' }],
  ];

  for (const [method, path, key, params] of cases) {
    it(`${method} ${path} -> ${key}`, () => {
      expect(matchRoute(method, path)).toEqual({ key, params });
    });
  }

  it('matches /v1/jobs/mine as mine, never as a job id', () => {
    expect(matchRoute('GET', '/v1/jobs/mine')?.key).toBe('mine');
  });

  it('decodes path parameters', () => {
    expect(matchRoute('GET', '/v1/jobs/a%20b')?.params).toEqual({ jobId: 'a b' });
  });

  it('returns undefined for an unknown path, a wrong method or an extra segment', () => {
    expect(matchRoute('GET', '/v1/nope')).toBeUndefined();
    expect(matchRoute('DELETE', '/v1/jobs')).toBeUndefined();
    expect(matchRoute('GET', '/v1/jobs/01JF00/claim')).toBeUndefined();
    expect(matchRoute('POST', '/v1/jobs/01JF00/claim/again')).toBeUndefined();
    expect(matchRoute('POST', '/v1/jobs/01JF00/offers/r-9/steal')).toBeUndefined();
  });

  it('leaves assist routes to the assist function', () => {
    expect(matchRoute('POST', '/v1/assist/parse')).toBeUndefined();
    expect(matchRoute('GET', '/v1/assist/weather')).toBeUndefined();
  });

  it('refuses a malformed percent escape instead of throwing', () => {
    expect(matchRoute('GET', '/v1/jobs/%E0%A4%A')).toBeUndefined();
  });
});
