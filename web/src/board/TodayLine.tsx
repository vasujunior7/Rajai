import type { TodayResponse } from '@oddjobs/contracts';

import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { useWords, WORDS, type Words } from '../lib/words';
import './today.css';

/** The board's count changes only when a job closes, so a slow read is enough. */
export const TODAY_POLL_MS = 30_000;

/** "Today on campus: 3 errands done · ₹75 to runners", or nothing on a day with none yet. */
export function todayText({ done, paid }: Pick<TodayResponse, 'done' | 'paid'>, w: Words = WORDS.en): string | undefined {
  return done === 0 ? undefined : w.todayLine(w.errands(done), paid);
}

/** One quiet line under the weather. A read that fails shows nothing: the board works without it. */
export function TodayLine() {
  const api = useApi();
  const w = useWords();
  const { state } = useLoad(() => api.getToday(), [api], { pollMs: TODAY_POLL_MS });
  const text = state.status === 'ready' ? todayText(state.data, w) : undefined;
  if (text === undefined) return null;
  return (
    <p className="rj-today" role="status">
      {text}
    </p>
  );
}
