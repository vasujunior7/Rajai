import type { Action } from '@oddjobs/contracts';
import { useState } from 'react';

import { errorSentence, type ApiError, type ApiResult } from '../../api/client';
import type { JobPanelProps } from '../panel';
import { openLog } from './log';

/** A 409 means the job or the offer on screen is old. */
export const isConflict = (error: ApiError) => error.kind !== 'network' && error.status === 409;

/**
 * Runs the moves of one job page. One move runs at a time: `working` names
 * the button that is down, and every other button waits for it.
 */
export function useMoves({ job, refresh, say }: Pick<JobPanelProps, 'job' | 'refresh' | 'say'>) {
  const [working, setWorking] = useState<string>();

  /** The person starts a new move, so the sentence of the last one goes. */
  const begin = () => say();

  /** Says why a move was refused. After a 409 it also reads the job again. */
  const refuse = (error: ApiError) => {
    say(errorSentence(error));
    if (isConflict(error)) refresh();
  };

  /**
   * Sends one move. A move that worked reads the job again. With `leaves`,
   * the job moves to the other panel, so the button stays down until it does.
   */
  async function run<T>(key: string, move: Action, send: () => Promise<ApiResult<T>>, { leaves = false } = {}): Promise<ApiResult<T>> {
    setWorking(key);
    const result = await send();
    if (result.ok) {
      openLog({ event: 'job.move', jobId: job.jobId, move, outcome: 'ok' });
      if (!leaves) setWorking(undefined);
      refresh();
      return result;
    }
    const { error } = result;
    openLog({
      event: 'job.move',
      jobId: job.jobId,
      move,
      outcome: error.kind === 'api' || error.kind === 'status' ? 'refused' : 'failed',
      ...(error.kind === 'network' ? {} : { status: error.status }),
      ...(error.kind === 'api' ? { code: error.code, requestId: error.requestId } : {}),
    });
    setWorking(undefined);
    return result;
  }

  return { working, begin, refuse, run };
}
