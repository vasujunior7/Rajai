import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TodayLine, todayText } from '../src/board/TodayLine';
import { json } from './fixtures';
import { renderScreen } from './render';

describe("the board's count of today", () => {
  it('reads in plain words, in the singular for one errand, and leaves out the pay when all were favours', () => {
    expect(todayText({ done: 0, paid: 0 })).toBeUndefined();
    expect(todayText({ done: 1, paid: 20 })).toBe('Today on campus: 1 errand done · ₹20 to runners');
    expect(todayText({ done: 14, paid: 420 })).toBe('Today on campus: 14 errands done · ₹420 to runners');
    expect(todayText({ done: 2, paid: 0 })).toBe('Today on campus: 2 errands done');
  });

  it('reads GET /v1/board/today and shows the line', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(200, { day: '2026-12-20', done: 3, paid: 75 }));
    renderScreen(<TodayLine />, fetch);
    expect(await screen.findByRole('status')).toHaveTextContent('Today on campus: 3 errands done · ₹75 to runners');
    expect(new URL(String(fetch.mock.calls[0]![0])).pathname).toBe('/v1/board/today');
  });

  it('shows nothing on a day with no errand done yet, and nothing when the read fails', async () => {
    const none = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(200, { day: '2026-12-20', done: 0, paid: 0 }));
    const { unmount } = renderScreen(<TodayLine />, none);
    await vi.waitFor(() => expect(none).toHaveBeenCalled());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    unmount();

    const broken = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(500, {}));
    renderScreen(<TodayLine />, broken);
    await vi.waitFor(() => expect(broken).toHaveBeenCalled());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
