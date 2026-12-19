import type { ApiEvent } from './event';
import { ApiError } from './http';

export interface Caller {
  sub: string;
  email: string;
  name: string;
  /** The email's domain, lower-cased. */
  campus: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Reads the caller from claims the API Gateway JWT authorizer has already verified. */
export function readCaller(event: ApiEvent): Caller {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  const sub = text(claims.sub);
  const email = text(claims.email);
  const at = email.lastIndexOf('@');
  const campus = at > 0 ? email.slice(at + 1).toLowerCase() : '';
  if (!sub || !campus) throw new ApiError('UNAUTHENTICATED');
  const name = text(claims.name) || email.slice(0, at);
  return { sub, email, name, campus };
}
