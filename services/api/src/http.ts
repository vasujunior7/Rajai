import { ERRORS, type ErrorBody, type ErrorCode } from '@oddjobs/contracts';

export interface HttpResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface ApiErrorDetail {
  /** For an answer whose status has no code of its own in section 5.5, such as 501. */
  status?: number;
  message?: string;
  fields?: Record<string, string>;
  current?: Record<string, unknown>;
}

/** An expected refusal. The app turns it into the section 5.5 error body. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly detail: ApiErrorDetail;

  constructor(code: ErrorCode, detail: ApiErrorDetail = {}) {
    super(detail.message ?? ERRORS[code].message);
    this.name = 'ApiError';
    this.code = code;
    this.detail = detail;
  }
}

export function json(statusCode: number, body: unknown): HttpResponse {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export function errorResponse(err: ApiError, requestId: string): HttpResponse {
  const body: ErrorBody = {
    error: {
      code: err.code,
      message: err.message,
      requestId,
      ...(err.detail.fields ? { fields: err.detail.fields } : {}),
      ...(err.detail.current ? { current: err.detail.current } : {}),
    },
  };
  return json(err.detail.status ?? ERRORS[err.code].status, body);
}
