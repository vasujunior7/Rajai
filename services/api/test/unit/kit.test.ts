import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { readCaller } from '../../src/auth';
import { json } from '../../src/http';
import { MemoryStore } from '../../src/store/memory';
import { aJob } from '../fixtures';
import { apiEvent, BOARDS } from './event';
import { buildKit, codeAt, jobIdAt, NOW, PEOPLE } from './kit';

// These use only answers that no route changes, so the file stays true when the routes are built.
// `routes/*.test.ts` show the kit against a route.
describe('the kit for route tests', () => {
  it('sends a request as a person and returns the status and the parsed body', async () => {
    const res = await buildKit().send('runnerA', 'GET', '/v1/nowhere');
    expect(res.status).toBe(404);
    expect(ErrorBody.parse(res.body).error).toMatchObject({ code: 'NOT_FOUND', requestId: 'req-123' });
  });

  it('hands the route the person, the body and the query, and the route the dependencies of the kit', async () => {
    const seen: unknown[] = [];
    const kit = buildKit((deps) => ({
      postJob: async (ctx) => {
        seen.push({ sub: ctx.caller.sub, campus: ctx.caller.campus, body: ctx.body, query: ctx.query });
        return json(201, { jobId: deps.newJobId(), at: deps.now().toISOString() });
      },
    }));
    const res = await kit.send('outsider', 'POST', '/v1/jobs', { body: { title: 'x' }, query: { lat: '28.61' } });
    expect(res).toEqual({ status: 201, body: { jobId: jobIdAt(1), at: NOW.toISOString() } });
    expect(seen).toEqual([{ sub: 'outsider-1', campus: 'open', body: { title: 'x' }, query: { lat: '28.61' } }]);
  });

  it('sends no token for null, which /health answers and a route refuses', async () => {
    const kit = buildKit();
    expect(await kit.send(null, 'GET', '/health')).toEqual({ status: 200, body: { ok: true, stage: 'test' } });
    expect((await kit.send(null, 'GET', '/v1/jobs')).status).toBe(401);
  });

  it('puts the poster and two runners on one board and one person on the open board', () => {
    const board = (who: keyof typeof PEOPLE) =>
      readCaller(apiEvent('GET', '/v1/jobs', { user: PEOPLE[who] }), BOARDS, () => {}).campus;
    expect(board('poster')).toBe('college.ac.in');
    expect(board('runnerA')).toBe('college.ac.in');
    expect(board('runnerB')).toBe('college.ac.in');
    expect(board('outsider')).toBe('open');
    expect(new Set(Object.values(PEOPLE).map((p) => p.sub)).size).toBe(4);
  });

  it('has a fixed clock that a test can move, fixed job ids and fixed codes', () => {
    const kit = buildKit();
    expect(kit.deps.now()).toEqual(NOW);
    kit.clock.now = new Date('2026-12-20T09:00:00.000Z');
    expect(kit.deps.now().toISOString()).toBe('2026-12-20T09:00:00.000Z');
    expect([kit.deps.newJobId(), kit.deps.newJobId()]).toEqual([jobIdAt(1), jobIdAt(2)]);
    expect([kit.deps.newCode(), kit.deps.newCode()]).toEqual([codeAt(1), codeAt(2)]);
    expect(buildKit().deps.newJobId()).toBe(jobIdAt(1));
  });

  it('starts every kit on a fresh store in memory and collects the log lines of its own requests', async () => {
    const first = buildKit();
    await first.store.createJob(aJob());
    const second = buildKit();
    expect(second.store).toBeInstanceOf(MemoryStore);
    expect(await second.store.getJob(aJob().job.jobId)).toBeUndefined();
    await second.send('poster', 'GET', '/v1/nowhere');
    expect(second.lines).toEqual([expect.objectContaining({ event: 'http.request', route: 'unmatched', status: 404 })]);
    expect(first.lines).toEqual([]);
  });
});
