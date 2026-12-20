import type { ErrorCode } from '@oddjobs/contracts';
import { useRef, useState } from 'react';

import { errorSentence, type ApiError, type ApiResult } from '../../api/client';
import type { JobPanelProps } from '../panel';
import { screenLog, type Move } from './screenLog';

type Refusal = Extract<ApiError, { kind: 'api' }>;

/** The tries that a 422 `BAD_CODE` says are left, from `current.triesLeft`. */
export const triesLeftOf = (error: ApiError) => {
  const tries = error.kind === 'api' ? error.current?.triesLeft : undefined;
  return typeof tries === 'number' ? tries : undefined;
};

/**
 * Runs the moves of one job. A move that worked reads the job again, and its
 * button stays busy until the job on screen is the new one. A move that failed
 * puts its sentence above the panel, and a 409 also reads the job again.
 */
export function useMove({ job, refresh, say }: JobPanelProps) {
  const inFlight = useRef(false);
  const [sent, setSent] = useState<{ move: Move; version: number; pending: boolean }>();
  const busy = sent && (sent.pending || sent.version === job.version) ? sent.move : undefined;

  /** Resolves to a refusal with one of the codes in `own`, which the caller shows itself, or to nothing. */
  async function run(move: Move, send: () => Promise<ApiResult<unknown>>, own: readonly ErrorCode[] = []): Promise<Refusal | undefined> {
    if (inFlight.current || busy !== undefined) {
      screenLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'busy' });
      return undefined;
    }

    inFlight.current = true;
    say();
    setSent({ move, version: job.version, pending: true });
    const result = await send();
    inFlight.current = false;
    if (result.ok) {
      setSent({ move, version: job.version, pending: false });
      screenLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'ok' });
      refresh();
      return undefined;
    }

    setSent(undefined);
    const { error } = result;
    const triesLeft = triesLeftOf(error);
    screenLog({
      event: 'job.move',
      jobId: job.jobId,
      move,
      outcome: error.kind === 'api' ? 'refused' : 'failed',
      ...(error.kind === 'network' ? {} : { status: error.status }),
      ...(error.kind === 'api' ? { code: error.code, requestId: error.requestId } : {}),
      ...(triesLeft === undefined ? {} : { triesLeft }),
    });
    if (error.kind === 'api' && own.includes(error.code)) return error;
    say(errorSentence(error));
    if (error.kind !== 'network' && error.status === 409) refresh();
    return undefined;
  }

  return { busy, run };
}
