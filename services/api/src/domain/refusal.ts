import type { ErrorCode, JobStatus, OfferStatus } from '@oddjobs/contracts';
import { ApiError } from '../http';

/** The status and the version of the job, or of the offer, that a refusal is about. */
export interface Current {
  status: JobStatus | OfferStatus;
  version: number;
}

/**
 * The refusal of section 5.5 with `current`. The status of the answer comes from the code: 409
 * for a conflict, 422 for BAD_CODE and 423 for CODE_LOCKED, which also pass `triesLeft`.
 */
export function refusal(code: ErrorCode, current: Current, triesLeft?: number): ApiError {
  return new ApiError(code, {
    current: { status: current.status, version: current.version, ...(triesLeft === undefined ? {} : { triesLeft }) },
  });
}
