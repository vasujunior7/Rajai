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
 * Runs the moves of one job, one at a time. A move that worked reads the job
 * again, and its button stays busy until the job on screen is the new one. A
 * move that failed puts its sentence above the panel, and a 409 also reads the
 * job again. Once a read shows a newer job, the moves are free again, even if
 * the answer of the sent move never comes, and a late answer changes nothing.
 */
export function useMove({ job, refresh, say }: JobPanelProps) {
  const shown = useRef(job.version);
  shown.current = job.version;
  const inFlight = useRef<number | undefined>(undefined);
  const [sent, setSent] = useState<{ move: Move; version: number }>();
  const busy = sent?.version === job.version ? sent.move : undefined;

  /** Resolves to a refusal with one of the codes in `own`, which the caller shows itself, or to nothing. */
  async function run(move: Move, send: () => Promise<ApiResult<unknown>>, own: readonly ErrorCode[] = []): Promise<Refusal | undefined> {
    if (inFlight.current === job.version || busy !== undefined) {
      screenLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'busy' });
      return undefined;
    }

    const version = job.version;
    inFlight.current = version;
    say();
    setSent({ move, version });
    const result = await send();
    if (inFlight.current === version) inFlight.current = undefined;
    if (shown.current !== version) {
      screenLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'late', ...(result.ok || result.error.kind === 'network' ? {} : { status: result.error.status }) });
      return undefined;
    }
    if (result.ok) {
      screenLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'ok' });
      refresh();
      return undefined;
    }

    setSent((last) => (last?.version === version && last.move === move ? undefined : last));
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
