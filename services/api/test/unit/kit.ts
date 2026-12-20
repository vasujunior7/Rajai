import { createHandler, type Routes } from '../../src/app';
import type { RouteDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { MemoryStore } from '../../src/store/memory';
import { apiEvent, BOARDS, POSTER, type TestUser } from './event';

/** The poster and two runners are on the board `college.ac.in`. The outsider is on the `open` board. */
export const PEOPLE = {
  poster: POSTER,
  runnerA: { sub: 'runner-a', email: 'bala@college.ac.in', name: 'Bala' },
  runnerB: { sub: 'runner-b', email: 'chitra@college.ac.in', name: 'Chitra' },
  outsider: { sub: 'outsider-1', email: 'dev@elsewhere.example', name: 'Dev' },
} satisfies Record<string, TestUser>;
export type Person = keyof typeof PEOPLE;

/** The clock of a new kit. */
export const NOW = new Date('2026-12-20T06:00:00.000Z');
/** The id that the nth call of `newJobId` gives, counted from 1. */
export const jobIdAt = (n: number) => `01JFZZZZZZ${String(n).padStart(16, '0')}`;
/** The code that the nth call of `newCode` gives, counted from 1. */
export const codeAt = (n: number) => String(4820 + n);

/**
 * The handler with every route group on a fresh store in memory. Seed state through `store`, move
 * the clock by setting `clock.now`, and read the log lines of the requests from `lines`. `routes`
 * replaces the route groups, for a test of the kit itself.
 */
export function buildKit(routes: (deps: RouteDeps) => Routes = buildRoutes) {
  const store = new MemoryStore();
  const clock = { now: NOW };
  const lines: Array<Record<string, unknown>> = [];
  let ids = 0;
  let codes = 0;
  const deps: RouteDeps = {
    store,
    now: () => clock.now,
    newJobId: () => jobIdAt(++ids),
    newCode: () => codeAt(++codes),
  };
  const handler = createHandler(
    { stage: 'test', boards: BOARDS, write: (line) => lines.push(JSON.parse(line)) },
    routes(deps),
  );

  /** Sends a request with the ID token of `who`, or with no token for `null`. */
  async function send(
    who: Person | null,
    method: string,
    path: string,
    opts: { body?: unknown; query?: Record<string, string> } = {},
  ): Promise<{ status: number; body: unknown }> {
    const res = await handler(apiEvent(method, path, { user: who === null ? null : PEOPLE[who], ...opts }));
    return { status: res.statusCode, body: JSON.parse(res.body) as unknown };
  }

  return { store, clock, deps, lines, send };
}
