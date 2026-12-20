// What a route gets and what it gives back. Nothing here reads a socket.
import { ERRORS, type ErrorCode } from '@oddjobs/contracts';
import type { z } from 'zod';
import type { Caller } from './auth';
import type { State } from './state';

export type MockRequest = {
  method: string;
  path: string;
  query: Readonly<Record<string, string>>;
  authorization?: string | undefined;
  /** The raw text of the body, if one came. */
  body?: string | undefined;
  requestId: string;
};
/** A fact for the log. It holds ids, codes and states, and never a token, an address, a name or a body. */
export type LogEvent = { event: string; [field: string]: string | number | boolean };
export type Answer = { status: number; body: unknown; route: string; events: LogEvent[] };

export type ErrorExtra = { fields?: Record<string, string>; current?: Record<string, unknown> };

/** An expected refusal. `handle` turns it into the error body of section 5.5. */
export class Refusal extends Error {
  code: ErrorCode;
  extra: ErrorExtra;

  constructor(code: ErrorCode, extra: ErrorExtra = {}) {
    super(code);
    this.name = 'Refusal';
    this.code = code;
    this.extra = extra;
  }
}

export function errorBody(code: ErrorCode, requestId: string, extra: ErrorExtra = {}) {
  return { error: { code, message: ERRORS[code].message, requestId, ...extra } };
}

export type Ctx = {
  req: MockRequest;
  state: State;
  now: Date;
  caller: Caller;
  params: Readonly<Record<string, string>>;
  events: LogEvent[];
};
export type Result = { status: 200 | 201; body: unknown };
export type Route = (ctx: Ctx) => Result;

export const ok = (body: unknown): Result => ({ status: 200, body });
export const created = (body: unknown): Result => ({ status: 201, body });

/** A path value that the router has already matched. */
export function param(ctx: Ctx, name: string): string {
  const value = ctx.params[name];
  if (value === undefined) throw new Error(`route has no {${name}}`);
  return value;
}

/** The JSON value of the body. A route with no body in the contract never calls this. */
export function jsonBody(ctx: Ctx): unknown {
  try {
    return JSON.parse(ctx.req.body ?? '');
  } catch {
    throw new Refusal('VALIDATION_FAILED', { fields: { body: 'Must be JSON' } });
  }
}

/** One message for each field that a schema refused, under the name of the field. */
export function fieldsOf(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const name = issue.path.join('.') || 'body';
    fields[name] ??= issue.message;
  }
  return fields;
}

/** The body as a schema of the contract reads it, or 400 `VALIDATION_FAILED` with `fields`. */
export function parseBody<S extends z.ZodType>(ctx: Ctx, schema: S): z.infer<S> {
  const read = schema.safeParse(jsonBody(ctx));
  if (!read.success) throw new Refusal('VALIDATION_FAILED', { fields: fieldsOf(read.error) });
  return read.data;
}
