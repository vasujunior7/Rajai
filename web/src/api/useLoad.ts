import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';

import { log } from '../lib/log';
import type { ApiError, ApiResult } from './client';

export type Load<T> = { status: 'loading' } | { status: 'error'; error: ApiError } | { status: 'ready'; data: T };

interface Options {
  /** Asks again this often while the screen is open. A refresh never shows the loading state. */
  pollMs?: number;
}

/**
 * Runs one read of the API for a screen and holds its three states. `reload`
 * is what the retry of an error banner calls. `refresh` reads again at once
 * with the data still on screen, as a poll does. A refresh that fails keeps
 * the data on screen and puts its error in `refreshError`.
 */
export function useLoad<T>(read: () => Promise<ApiResult<T>>, deps: DependencyList, { pollMs }: Options = {}) {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [refreshError, setRefreshError] = useState<ApiError>();
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(read);
  latest.current = read;
  const refreshNow = useRef(() => {});

  useEffect(() => {
    let live = true;
    let started = 0;
    let applied = 0;
    const run = async (quiet: boolean) => {
      const sequence = ++started;
      const result = await latest.current();
      if (!live) return;
      if (sequence < applied) {
        log({ event: 'load.stale_result', readSequence: sequence, appliedSequence: applied });
        return;
      }
      applied = sequence;
      if (result.ok) {
        setState({ status: 'ready', data: result.data });
        setRefreshError(undefined);
        return;
      }
      if (quiet) setRefreshError(result.error);
      setState((before) => (quiet && before.status === 'ready' ? before : { status: 'error', error: result.error }));
    };

    setState({ status: 'loading' });
    void run(false);
    refreshNow.current = () => void run(true);
    const timer = pollMs === undefined ? undefined : setInterval(() => void run(true), pollMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // The caller names what the read depends on, as with useEffect.
  }, [...deps, attempt, pollMs]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => refreshNow.current(), []);
  return { state, reload, refresh, refreshError };
}
