import type { ErrorCode } from './schemas';

/** HTTP status and the one plain sentence a person reads for each error code. */
export const ERRORS: Readonly<Record<ErrorCode, { status: number; message: string }>> = Object.freeze({
  VALIDATION_FAILED: { status: 400, message: 'Some fields need fixing.' },
  UNAUTHENTICATED: { status: 401, message: 'Please sign in again.' },
  FORBIDDEN: { status: 403, message: "You can't do that on this job." },
  OWN_JOB: { status: 403, message: 'This is your own job.' },
  NOT_FOUND: { status: 404, message: "We couldn't find that." },
  JOB_NOT_OPEN: { status: 409, message: 'Someone else took this job.' },
  OFFER_EXISTS: { status: 409, message: 'You already made an offer on this job.' },
  NOT_YOUR_TURN: { status: 409, message: "It's the other person's turn." },
  OFFER_CHANGED: { status: 409, message: 'The offer changed. Refresh to see the latest.' },
  OFFER_CLOSED: { status: 409, message: 'This offer is closed.' },
  ROUND_LIMIT: { status: 409, message: 'That was the last round of haggling.' },
  BAD_STATE: { status: 409, message: 'This job has moved on. Refresh to see where it is.' },
  ITEM_BLOCKED: { status: 422, message: "We can't post jobs for that item." },
  BAD_CODE: { status: 422, message: 'That code is wrong.' },
  CODE_LOCKED: { status: 423, message: 'Too many wrong codes. The code is locked.' },
  RATE_LIMITED: { status: 429, message: 'Too many requests. Try again in a moment.' },
  INTERNAL: { status: 500, message: 'Something went wrong on our side.' },
  NOT_IMPLEMENTED: { status: 501, message: 'Not built yet.' },
  UPSTREAM_DOWN: { status: 503, message: 'A service we depend on is down.' },
});
