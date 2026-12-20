import { checkPolicy } from '@oddjobs/policy';
import { describe, expect, it, vi } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { MemoryStore } from '../../src/store/memory';
import { apiEvent, BOARDS } from './event';

// Each group is replaced by one that answers with its own name, so this file tests the join alone
// and stays true when the real routes are built.
const group = vi.hoisted(() => {
  const given: unknown[] = [];
  const named = (name: string, keys: string[]) => (deps: unknown) => {
    given.push(deps);
    const answer = async () => ({ statusCode: 200, headers: {}, body: JSON.stringify(name) });
    return Object.fromEntries(keys.map((key) => [key, answer]));
  };
  return { given, named };
});

vi.mock('../../src/routes/jobs', () => ({ jobRoutes: group.named('jobs', ['postJob', 'feed', 'mine', 'getJob']) }));
vi.mock('../../src/routes/claim', () => ({ claimRoutes: group.named('claim', ['claim']) }));
vi.mock('../../src/routes/offers', () => ({
  offerRoutes: group.named('offers', ['makeOffer', 'counter', 'accept', 'decline', 'withdraw']),
}));
vi.mock('../../src/routes/lifecycle', () => ({
  lifecycleRoutes: group.named('lifecycle', ['pickup', 'handoff', 'release', 'cancel']),
}));

describe('buildRoutes', () => {
  const deps = liveDeps(new MemoryStore());
  const handler = createHandler({ stage: 'test', boards: BOARDS, write: () => {} }, buildRoutes(deps));

  it('hands the same dependencies to each of the four groups', () => {
    expect(group.given).toHaveLength(4);
    for (const given of group.given) expect(given).toBe(deps);
  });

  const served: Array<[string, string, string]> = [
    ['POST', '/v1/jobs', 'jobs'],
    ['GET', '/v1/jobs', 'jobs'],
    ['GET', '/v1/jobs/mine', 'jobs'],
    ['GET', '/v1/jobs/j1', 'jobs'],
    ['POST', '/v1/jobs/j1/claim', 'claim'],
    ['POST', '/v1/jobs/j1/offers', 'offers'],
    ['POST', '/v1/jobs/j1/offers/r1/counter', 'offers'],
    ['POST', '/v1/jobs/j1/offers/r1/accept', 'offers'],
    ['POST', '/v1/jobs/j1/offers/r1/decline', 'offers'],
    ['POST', '/v1/jobs/j1/offers/r1/withdraw', 'offers'],
    ['POST', '/v1/jobs/j1/pickup', 'lifecycle'],
    ['POST', '/v1/jobs/j1/handoff', 'lifecycle'],
    ['POST', '/v1/jobs/j1/release', 'lifecycle'],
    ['POST', '/v1/jobs/j1/cancel', 'lifecycle'],
  ];

  for (const [method, path, name] of served) {
    it(`${method} ${path} is served by the ${name} group`, async () => {
      const res = await handler(apiEvent(method, path));
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toBe(name);
    });
  }
});

describe('the policy package', () => {
  it('is importable from this service, for the post route', () => {
    expect(checkPolicy('Maggi from the night canteen')).toEqual({ allowed: true });
    expect(checkPolicy('a gun')).toMatchObject({ allowed: false, category: 'WEAPONS' });
  });
});
