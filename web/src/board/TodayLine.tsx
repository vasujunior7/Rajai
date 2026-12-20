import type { TodayResponse } from '@oddjobs/contracts';

import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import './today.css';

/** The board's count changes only when a job closes, so a slow read is enough. */
export const TODAY_POLL_MS = 30_000;

/** "Today on campus: 3 errands done · ₹75 to runners", or nothing on a day with none yet. */
export function todayText({ done, paid }: Pick<TodayResponse, 'done' | 'paid'>): string | undefined {
  if (done === 0) return undefined;
  const errands = done === 1 ? '1 errand done' : `${done} errands done`;
  return paid === 0 ? `Today on campus: ${errands}` : `Today on campus: ${errands} · ₹${paid} to runners`;
}

/** One quiet line under the weather. A read that fails shows nothing: the board works without it. */
export function TodayLine() {
  const api = useApi();
  const { state } = useLoad(() => api.getToday(), [api], { pollMs: TODAY_POLL_MS });
  const text = state.status === 'ready' ? todayText(state.data) : undefined;
  if (text === undefined) return null;
  return (
    <p className="rj-today" role="status">
      {text}
    </p>
  );
}
