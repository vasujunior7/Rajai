// The API of docs/PLAN.md section 5.4 as one function of a request, the state and the clock.
// It reads no socket, no clock and no random number, so a test can call it directly.
import { ERRORS } from '@oddjobs/contracts';
import { parse, weather } from './assist';
import { readCaller } from './auth';
import { errorBody, Refusal, type Answer, type LogEvent, type MockRequest, type Route } from './http';
import { cancel, claim, createJob, detail, feed, handoff, mine, pickup, rate, release, today } from './jobs';
import { accept, counter, decline, makeOffer, withdraw } from './offers';
import type { State } from './state';

export const STAGE = 'mock';

type RouteDef = { method: 'GET' | 'POST'; pattern: string; run: Route };

// `/v1/jobs/mine` stands before `/v1/jobs/{jobId}`: the first pattern that fits wins.
const ROUTES: readonly RouteDef[] = [
  { method: 'POST', pattern: '/v1/jobs', run: createJob },
  { method: 'GET', pattern: '/v1/jobs', run: feed },
  { method: 'GET', pattern: '/v1/jobs/mine', run: mine },
  { method: 'GET', pattern: '/v1/board/today', run: today },
  { method: 'GET', pattern: '/v1/jobs/{jobId}', run: detail },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/claim', run: claim },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/offers', run: makeOffer },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/offers/{runnerId}/counter', run: counter },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/offers/{runnerId}/accept', run: accept },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/offers/{runnerId}/decline', run: decline },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/offers/{runnerId}/withdraw', run: withdraw },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/pickup', run: pickup },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/handoff', run: handoff },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/release', run: release },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/cancel', run: cancel },
  { method: 'POST', pattern: '/v1/jobs/{jobId}/rate', run: rate },
  { method: 'POST', pattern: '/v1/assist/parse', run: parse },
  { method: 'GET', pattern: '/v1/assist/weather', run: weather },
];

/** The values of the `{name}` parts of a pattern, or undefined when the path does not fit it. */
function match(pattern: string, path: string): Record<string, string> | undefined {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return undefined;

  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const value = got[i] ?? '';
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    if (name === undefined) {
      if (part !== value) return undefined;
    } else if (value === '') {
      return undefined;
    } else {
      params[name] = value;
    }
  }
  return params;
}

function findRoute(req: MockRequest): { def: RouteDef; params: Record<string, string> } | undefined {
  for (const def of ROUTES) {
    const params = def.method === req.method ? match(def.pattern, req.path) : undefined;
    if (params !== undefined) return { def, params };
  }
  return undefined;
}

export function handle(req: MockRequest, state: State, now: Date): Answer {
  const events: LogEvent[] = [];
  if (req.method === 'GET' && req.path === '/health') {
    return { status: 200, body: { ok: true, stage: STAGE }, route: 'GET /health', events };
  }

  // API Gateway picks the route before it looks at the token, and answers both of these itself.
  const found = findRoute(req);
  if (found === undefined) return { status: 404, body: { message: 'Not Found' }, route: 'other', events };
  const route = `${found.def.method} ${found.def.pattern}`;
  const auth = readCaller(req.authorization);
  if (auth.kind === 'gateway') return { status: 401, body: { message: 'Unauthorized' }, route, events };

  try {
    if (auth.kind === 'refused') {
      events.push({ event: 'auth.refused', reason: auth.reason });
      throw new Refusal('UNAUTHENTICATED');
    }
    const result = found.def.run({ req, state, now, caller: auth.caller, params: found.params, events });
    return { ...result, route, events };
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    events.push({ event: 'request.refused', code: err.code });
    return { status: ERRORS[err.code].status, body: errorBody(err.code, req.requestId, err.extra), route, events };
  }
}
