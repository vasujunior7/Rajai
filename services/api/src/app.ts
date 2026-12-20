import { readCaller, type Boards, type Caller } from './auth';
import type { ApiEvent } from './event';
import { ApiError, errorResponse, json, type HttpResponse } from './http';
import { createLog, requestLog, type Log, type Write } from './log';
import { matchRoute, type RouteKey } from './router';

export interface Deps {
  stage: string;
  boards: Boards;
  write: Write;
}

export interface RequestContext {
  caller: Caller;
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  /** The parsed JSON body, or undefined when the request has none. */
  body: unknown;
  log: Log;
}

export type RouteHandler = (ctx: RequestContext) => Promise<HttpResponse>;
export type Routes = Partial<Record<Exclude<RouteKey, 'health'>, RouteHandler>>;

// 501 has no code in section 5.5, so the skeleton answers it with INTERNAL.
const notImplemented: RouteHandler = async () => {
  throw new ApiError('INTERNAL', { status: 501, message: 'api: not implemented' });
};

/** Where an error was thrown. The message is left out, because it can quote a request body. */
function thrownAt(err: Error): string {
  const frame = err.stack?.split('\n').find((line) => /^\s+at /.test(line));
  return frame ? frame.trim() : 'unknown';
}

function readBody(event: ApiEvent): unknown {
  if (event.body === undefined || event.body === '') return undefined;
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError('VALIDATION_FAILED', { fields: { body: 'Not valid JSON' } });
  }
}

export function createHandler(deps: Deps, routes: Routes = {}) {
  return async (event: ApiEvent): Promise<HttpResponse> => {
    const started = Date.now();
    const requestId = event.requestContext.requestId;
    const log = createLog({ requestId, stage: deps.stage }, deps.write);
    let route = 'unmatched';
    let res: HttpResponse;

    try {
      const match = matchRoute(event.requestContext.http.method, event.rawPath);
      if (!match) throw new ApiError('NOT_FOUND');
      route = match.key;
      if (match.key === 'health') {
        res = json(200, { ok: true, stage: deps.stage });
      } else {
        const caller = readCaller(event, deps.boards, (name, fields) => log(name, { route, ...fields }));
        const handler = routes[match.key] ?? notImplemented;
        res = await requestLog.run(log, handler, {
          caller,
          params: match.params,
          query: event.queryStringParameters ?? {},
          body: readBody(event),
          log,
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        res = errorResponse(err, requestId);
      } else {
        const e = err instanceof Error ? err : new Error(String(err));
        log('http.error', { route, errorName: e.name, at: thrownAt(e) });
        res = errorResponse(new ApiError('INTERNAL'), requestId);
      }
    }

    log('http.request', { route, status: res.statusCode, ms: Date.now() - started });
    return res;
  };
}
