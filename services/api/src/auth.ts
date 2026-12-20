import { resolveBoard } from '@oddjobs/contracts';
import type { ApiEvent } from './event';
import { ApiError } from './http';
import type { Log } from './log';

export interface Caller {
  sub: string;
  email: string;
  name: string;
  /** The caller's board: an email domain or `open` (section 5.1). */
  campus: string;
}

/** What `resolveBoard` needs from the stage: its list of domains and the smoke domain. */
export interface Boards {
  listed: readonly string[];
  smokeDomain: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const domain = (v: string) => v.trim().toLowerCase();

export function boardsFrom(env: Record<string, string | undefined>): Boards {
  return {
    listed: (env.ALLOWED_EMAIL_DOMAINS ?? '').split(',').map(domain).filter((d) => d !== ''),
    smokeDomain: domain(env.SMOKE_EMAIL_DOMAIN ?? ''),
  };
}

/**
 * Reads the caller from claims the API Gateway JWT authorizer has already verified.
 * An access token passes the authorizer and carries no email, so only `token_use: 'id'` gets in.
 */
export function readCaller(event: ApiEvent, boards: Boards, log: Log): Caller {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  const sub = text(claims.sub);
  const email = text(claims.email);
  const at = email.lastIndexOf('@');
  const emailDomain = at > 0 ? email.slice(at + 1).toLowerCase() : '';
  const reason = claims.token_use !== 'id' ? 'token_use' : !sub ? 'no_sub' : !emailDomain ? 'no_email' : undefined;
  if (reason) {
    log('auth.refused', { reason });
    throw new ApiError('UNAUTHENTICATED');
  }
  // API Gateway hands the claims to a function as text.
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  const name = text(claims.name) || email.slice(0, at);
  return { sub, email, name, campus: resolveBoard(emailDomain, emailVerified, boards.listed, boards.smokeDomain) };
}
