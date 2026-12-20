import type { ApiEvent } from './event';
import { ApiError } from './http';
import type { Log } from './log';

export interface Caller {
  sub: string;
  email: string;
  name: string;
  /** The email's domain, lower-cased. */
  campus: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Reads the caller from claims the API Gateway JWT authorizer has already verified.
 * The authorizer also passes a Cognito access token, which has no email, so only `token_use: 'id'` gets in.
 */
export function readCaller(event: ApiEvent, log?: Log): Caller {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  const sub = text(claims.sub);
  const email = text(claims.email);
  const at = email.lastIndexOf('@');
  const campus = at > 0 ? email.slice(at + 1).toLowerCase() : '';
  const reason = claims.token_use !== 'id' ? 'token_use' : !sub ? 'no_sub' : !campus ? 'no_email' : undefined;
  if (reason) {
    log?.('auth.refused', { reason });
    throw new ApiError('UNAUTHENTICATED');
  }
  const name = text(claims.name) || email.slice(0, at);
  return { sub, email, name, campus };
}
