// The state, the clock and the three /__mock routes that set them. Every other path goes to `handle`.
import { IsoTime } from '@oddjobs/contracts';
import { z } from 'zod';
import { handle } from './handle';
import { errorBody, fieldsOf, type Answer, type MockRequest } from './http';
import { PERSONAS } from './personas';
import { seedState } from './seed';
import type { State } from './state';

/** `fixedNow` is the time that /__mock/clock set. While it is set, the clock stands still. */
export type World = { state: State; fixedNow: Date | undefined };

export const newWorld = (now: Date): World => ({ state: seedState(now), fixedNow: undefined });

const ClockInput = z.object({ now: IsoTime.optional() });

function setClock(world: World, req: MockRequest, realNow: Date, route: string): Answer {
  let body: unknown;
  try {
    body = JSON.parse(req.body ?? '{}');
  } catch {
    body = undefined;
  }
  const input = ClockInput.safeParse(body);
  if (!input.success) {
    const fields = body === undefined ? { body: 'Must be JSON' } : fieldsOf(input.error);
    return { status: 400, body: errorBody('VALIDATION_FAILED', req.requestId, { fields }), route, events: [] };
  }

  world.fixedNow = input.data.now === undefined ? undefined : new Date(input.data.now);
  const fixed = world.fixedNow !== undefined;
  return {
    status: 200,
    body: { now: (world.fixedNow ?? realNow).toISOString(), fixed },
    route,
    events: [{ event: 'mock.clock', fixed }],
  };
}

export function respond(world: World, req: MockRequest, realNow: Date): Answer {
  const now = world.fixedNow ?? realNow;
  if (!req.path.startsWith('/__mock/')) return handle(req, world.state, now);

  const route = `${req.method} ${req.path}`;
  if (route === 'GET /__mock/personas') return { status: 200, body: { personas: PERSONAS }, route, events: [] };
  if (route === 'POST /__mock/clock') return setClock(world, req, realNow, route);
  if (route === 'POST /__mock/reset') {
    // The seed is laid out around the clock of the mock, so a reset under a set clock is the same every time.
    world.state = seedState(now);
    return { status: 200, body: { ok: true, now: now.toISOString() }, route, events: [{ event: 'mock.reset' }] };
  }
  return { status: 404, body: { message: 'Not Found' }, route: 'other', events: [] };
}
