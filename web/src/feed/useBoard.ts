import type { FeedResponse, Job, Point } from '@oddjobs/contracts';
import { useEffect, useRef, useState } from 'react';

import type { ApiResult } from '../api/client';
import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { log } from '../lib/log';

const POLL_MS = 4000;

/**
 * The open jobs of the board, read again every four seconds with the cards
 * still on screen. Every read covers the pages that the person has opened, and
 * carries the place when there is one.
 */
export function useBoard(place: Point | undefined) {
  const api = useApi();
  const pages = useRef(1);
  const [loadingMore, setLoadingMore] = useState(false);

  const read = async (): Promise<ApiResult<FeedResponse>> => {
    // A job that moves from one page to the next between two calls is listed once.
    const jobs = new Map<string, Job>();
    let cursor: string | undefined;
    for (let page = 0; page < pages.current; page += 1) {
      const result = await api.listJobs({ cursor, place });
      if (!result.ok) return result;
      for (const job of result.data.jobs) jobs.set(job.jobId, job);
      cursor = result.data.nextCursor ?? undefined;
      if (cursor === undefined) break;
    }
    return { ok: true, data: { jobs: [...jobs.values()], nextCursor: cursor ?? null } };
  };
  const { state, reload, refresh, refreshError } = useLoad(read, [api], { pollMs: POLL_MS });

  // A new answer about the place reads again at once, and no card leaves the screen for it.
  const spot = place === undefined ? '' : `${place.lat},${place.lon}`;
  const spotRead = useRef(spot);
  useEffect(() => {
    if (spotRead.current === spot) return;
    spotRead.current = spot;
    refresh();
  }, [spot, refresh]);

  useEffect(() => setLoadingMore(false), [state, refreshError]);
  const more = () => {
    pages.current += 1;
    setLoadingMore(true);
    refresh();
  };

  const stale = state.status === 'ready' && refreshError !== undefined;
  const shown = stale ? 'stale' : state.status;
  const withPlace = place !== undefined;
  useEffect(() => {
    if (shown === 'loading') return;
    log({ event: 'feed.state', state: shown, jobs: state.status === 'ready' ? state.data.jobs.length : 0, pages: pages.current, withPlace });
    // One line when the board changes kind, and none for a poll that changes nothing.
  }, [shown, withPlace]);

  return { state, stale, reload, more, loadingMore };
}
