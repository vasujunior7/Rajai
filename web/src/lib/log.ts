import type { CreateJobInput, ErrorCode } from '@oddjobs/contracts';

/**
 * The route as the contract writes it, with the name of each id and never its
 * value. A query is never part of it, because a query can carry a place.
 */
export type RoutePattern =
  | '/health'
  | '/v1/jobs'
  | '/v1/jobs/mine'
  | '/v1/board/today'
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
  | '/v1/jobs/{jobId}/rate'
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
  | { event: 'load.stale_result'; readSequence: number; appliedSequence: number }
  | { event: 'weather.read'; outcome: 'cold' | 'mild' | 'failed'; code?: ErrorCode; requestId?: string }
  | { event: 'weather.tip'; outcome: 'added' }
  | { event: 'sentence.parse'; outcome: 'filled' | 'blocked' | 'failed'; fields?: number; chooseDeadline?: boolean; code?: ErrorCode; requestId?: string }
  | { event: 'auth.change'; mode: 'amplify' | 'mock'; signedIn: boolean }
  /** The board, when what it shows changes kind. Not at each poll. `stale` is a refresh that failed. */
  | { event: 'feed.state'; state: 'ready' | 'stale' | 'error'; jobs: number; pages: number; withPlace: boolean }
  /** The answer to the question about the place. It says whether a place is kept, never where. */
  | { event: 'place.answer'; answer: 'yes' | 'no'; lookup?: 'refused' | 'failed' | 'unsupported' }
  | { event: 'place.cleared'; storage: 'available' | 'unavailable' }
  /** One press of the button that posts a job. `fields` names the fields that were wrong, never their text. */
  | {
      event: 'post.submit';
      outcome: 'invalid' | 'posted' | 'refused' | 'failed';
      fields?: (keyof CreateJobInput)[];
      code?: ErrorCode;
      withPlace?: boolean;
    };

export type Log = (line: LogLine) => void;

export const log: Log = (line) => {
  console.info(JSON.stringify({ at: new Date().toISOString(), ...line }));
};
