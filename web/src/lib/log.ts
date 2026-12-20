import type { ErrorCode } from '@oddjobs/contracts';

/**
 * The route as the contract writes it, with the name of each id and never its
 * value. A query is never part of it, because a query can carry a place.
 */
export type RoutePattern =
  | '/health'
  | '/v1/jobs'
  | '/v1/jobs/mine'
  | '/v1/jobs/{jobId}'
  | '/v1/jobs/{jobId}/claim'
  | '/v1/jobs/{jobId}/offers'
  | '/v1/jobs/{jobId}/offers/{runnerId}/counter'
  | '/v1/jobs/{jobId}/offers/{runnerId}/accept'
  | '/v1/jobs/{jobId}/offers/{runnerId}/decline'
  | '/v1/jobs/{jobId}/offers/{runnerId}/withdraw'
  | '/v1/jobs/{jobId}/pickup'
  | '/v1/jobs/{jobId}/handoff'
  | '/v1/jobs/{jobId}/release'
  | '/v1/jobs/{jobId}/cancel'
  | '/v1/assist/parse'
  | '/v1/assist/weather';

export type ErrorKind = 'api' | 'status' | 'schema' | 'network';

/**
 * The only shapes a log line can take. No field is free text from a person, so
 * a line cannot hold a token, an email address, a name or a body.
 */
export type LogLine =
  | { event: 'http.request'; method: 'GET' | 'POST'; route: RoutePattern; status: number; ms: number }
  | {
      event: 'http.error';
      method: 'GET' | 'POST';
      route: RoutePattern;
      kind: ErrorKind;
      status?: number;
      code?: ErrorCode;
      requestId?: string;
    }
  | { event: 'auth.change'; mode: 'amplify' | 'mock'; signedIn: boolean };

export type Log = (line: LogLine) => void;

export const log: Log = (line) => {
  console.info(JSON.stringify({ at: new Date().toISOString(), ...line }));
};
