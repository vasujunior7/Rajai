import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { log } from './log';

export type Claims = { sub: string; email: string; name: string; campus: string };
export type Route = (
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  claims: Claims,
) => Promise<APIGatewayProxyStructuredResultV2>;
export type ErrorExtra = { fields?: Record<string, string>; current?: Record<string, unknown> };

/** An expected refusal. The router turns it into the section 5.5 error body. */
export class HttpError extends Error {
  status: number;
  code: string;
  extra?: ErrorExtra;

  constructor(status: number, code: string, message: string, extra?: ErrorExtra) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    if (extra) this.extra = extra;
  }
}

export function errorBody(
  code: string,
  message: string,
  requestId: string,
  extra?: ErrorExtra,
): { error: { code: string; message: string; requestId: string } & ErrorExtra } {
  return {
    error: {
      code,
      message,
      requestId,
      ...(extra?.fields ? { fields: extra.fields } : {}),
      ...(extra?.current ? { current: extra.current } : {}),
    },
  };
}

export function json(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Reads the caller from claims the API Gateway JWT authorizer has already verified.
 * An access token passes the authorizer and carries no email, so only `token_use: 'id'` gets in.
 */
export function requireIdToken(event: APIGatewayProxyEventV2WithJWTAuthorizer): Claims {
  const claims: Record<string, unknown> = event.requestContext.authorizer?.jwt?.claims ?? {};
  const sub = text(claims.sub);
  const email = text(claims.email);
  const at = email.lastIndexOf('@');
  const campus = at > 0 ? email.slice(at + 1).toLowerCase() : '';
  const reason = claims.token_use !== 'id' ? 'token_use' : !sub ? 'no_sub' : !campus ? 'no_email' : undefined;
  if (reason) {
    log('auth.refused', { reason, requestId: event.requestContext.requestId });
    throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in again.');
  }
  const name = text(claims.name) || email.slice(0, at);
  return { sub, email, name, campus };
}

// 501 has no code in section 5.5, and lane C's client reads the code against the contract's list.
export const notImplemented: Route = async () => {
  throw new HttpError(501, 'INTERNAL', 'assist: not implemented');
};

/** Where an error was thrown. The message is left out, because it can quote the request body. */
function thrownAt(err: Error): string {
  const frame = err.stack?.split('\n').find((line) => /^\s+at /.test(line));
  return frame ? frame.trim() : 'unknown';
}

/** The router. The table is keyed by `<METHOD> <path>` and passed in, so a test can pass its own. */
export function createHandler(
  routes: Record<string, Route>,
): (event: APIGatewayProxyEventV2WithJWTAuthorizer) => Promise<APIGatewayProxyStructuredResultV2> {
  return async (event) => {
    const started = Date.now();
    const requestId = event.requestContext.requestId;
    const key = `${event.requestContext.http.method} ${event.rawPath}`;
    const handle = Object.hasOwn(routes, key) ? routes[key] : undefined;
    // The table key or `other`, never the raw path.
    const route = handle ? key : 'other';
    let res: APIGatewayProxyStructuredResultV2;

    try {
      // Before the route lookup, so a token that is not an ID token gets 401 on every path.
      const claims = requireIdToken(event);
      if (!handle) throw new HttpError(404, 'NOT_FOUND', 'assist: no such route');
      res = await handle(event, claims);
    } catch (err) {
      if (err instanceof HttpError) {
        res = json(err.status, errorBody(err.code, err.message, requestId, err.extra));
      } else {
        const e = err instanceof Error ? err : new Error(String(err));
        log('http.error', { route, errorName: e.name, at: thrownAt(e), requestId });
        res = json(500, errorBody('INTERNAL', 'Something went wrong on our side.', requestId));
      }
    }

    log('http.request', { route, status: res.statusCode ?? 200, ms: Date.now() - started, requestId });
    return res;
  };
}
