// Who is calling. The mock decodes the payload of the token and checks no signature.
import { resolveBoard } from '@oddjobs/contracts';
import { z } from 'zod';

/** The one listed domain of the mock stage, and the smoke domain of section 5.8. */
export const LISTED_DOMAINS: readonly string[] = ['campus.example'];
export const SMOKE_DOMAIN = 'smoke.oddjobs.test';

/** `email_verified` is a boolean in a token and the text `true` once API Gateway has handed it on. */
export type Claims = { sub: string; email: string; email_verified: boolean | 'true' | 'false'; name: string; token_use: string };
export type Caller = { sub: string; name: string; board: string };

export type AuthRead =
  | { kind: 'caller'; caller: Caller }
  /** No token, or one that is not a token: API Gateway answers this itself. */
  | { kind: 'gateway' }
  /** A token that the authorizer lets through and the function refuses. `reason` goes to the log. */
  | { kind: 'refused'; reason: 'token_use' | 'no_sub' | 'no_email' };

const base64url = (value: string) => Buffer.from(value, 'utf8').toString('base64url');

/** A token in the form `header.payload.signature`. The signature proves nothing. */
export function encodeToken(claims: Claims): string {
  return [base64url(JSON.stringify({ alg: 'none', typ: 'JWT' })), base64url(JSON.stringify(claims)), base64url('mock')].join('.');
}

const Payload = z.record(z.string(), z.unknown());

function payloadOf(authorization: string | undefined): Record<string, unknown> | undefined {
  const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];
  const parts = token?.split('.');
  if (parts?.length !== 3 || parts[1] === undefined) return undefined;
  try {
    return Payload.parse(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')));
  } catch {
    return undefined;
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function readCaller(authorization: string | undefined): AuthRead {
  const claims = payloadOf(authorization);
  if (claims === undefined) return { kind: 'gateway' };
  if (claims.token_use !== 'id') return { kind: 'refused', reason: 'token_use' };

  const sub = text(claims.sub);
  if (sub === '') return { kind: 'refused', reason: 'no_sub' };
  const email = text(claims.email);
  const at = email.lastIndexOf('@');
  const domain = at > 0 ? email.slice(at + 1).toLowerCase() : '';
  if (domain === '') return { kind: 'refused', reason: 'no_email' };

  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    kind: 'caller',
    caller: {
      sub,
      name: text(claims.name) || email.slice(0, at),
      board: resolveBoard(domain, verified, LISTED_DOMAINS, SMOKE_DOMAIN),
    },
  };
}
