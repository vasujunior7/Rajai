import type { ApiEvent } from '../../src/event';

export interface TestUser {
  sub: string;
  email: string;
  name: string;
  /** Cognito sets 'id' on an ID token and 'access' on an access token. Defaults to 'id'. */
  tokenUse?: string;
}

export const POSTER: TestUser = { sub: 'poster-1', email: 'asha@college.ac.in', name: 'Asha' };

/** An HTTP API v2 event as API Gateway sends it after the JWT authorizer passes. */
export function apiEvent(
  method: string,
  path: string,
  opts: { user?: TestUser | null; body?: unknown; rawBody?: string; query?: Record<string, string> } = {},
): ApiEvent {
  const user = opts.user === undefined ? POSTER : opts.user;
  const body = opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  return {
    rawPath: path,
    ...(body === undefined ? {} : { body }),
    isBase64Encoded: false,
    ...(opts.query ? { queryStringParameters: opts.query } : {}),
    requestContext: {
      requestId: 'req-123',
      http: { method },
      ...(user
        ? {
            authorizer: {
              jwt: { claims: { sub: user.sub, email: user.email, name: user.name, token_use: user.tokenUse ?? 'id' } },
            },
          }
        : {}),
    },
  };
}
