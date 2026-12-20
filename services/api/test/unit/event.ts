import type { Boards } from '../../src/auth';
import type { ApiEvent } from '../../src/event';

export interface TestUser {
  sub: string;
  email: string;
  name: string;
}

export const POSTER: TestUser = { sub: 'poster-1', email: 'asha@college.ac.in', name: 'Asha' };

export const BOARDS: Boards = { listed: ['college.ac.in'], smokeDomain: 'smoke.oddjobs.test' };

/** The claims of a Cognito access token: no email and no name. */
export const ACCESS_CLAIMS = { sub: 'poster-1', token_use: 'access', client_id: 'client-1', username: 'poster-1' };

/**
 * An HTTP API v2 event as API Gateway sends it after the JWT authorizer passes. API Gateway hands
 * every claim to the function as text. `claims` replaces the claims of `user`.
 */
export function apiEvent(
  method: string,
  path: string,
  opts: {
    user?: TestUser | null;
    claims?: Record<string, unknown>;
    body?: unknown;
    rawBody?: string;
    query?: Record<string, string>;
  } = {},
): ApiEvent {
  const user = opts.user === undefined ? POSTER : opts.user;
  const claims =
    opts.claims ??
    (user ? { sub: user.sub, email: user.email, email_verified: 'true', name: user.name, token_use: 'id' } : undefined);
  const body = opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  return {
    rawPath: path,
    ...(body === undefined ? {} : { body }),
    isBase64Encoded: false,
    ...(opts.query ? { queryStringParameters: opts.query } : {}),
    requestContext: {
      requestId: 'req-123',
      http: { method },
      ...(claims ? { authorizer: { jwt: { claims } } } : {}),
    },
  };
}
