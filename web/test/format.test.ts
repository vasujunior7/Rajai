import { describe, expect, it } from 'vitest';

import { rupees, timeLeft } from '../src/lib/format';

const now = new Date('2026-12-20T12:00:00.000Z');
const inMinutes = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

describe('timeLeft', () => {
  it.each([
    [0.5, 'Closing now', true],
    [9, '9 min left', true],
    [15, '15 min left', false],
    [59, '59 min left', false],
    [60, '1 h left', false],
    [80, '1 h 20 min left', false],
    [200, '3 h left', false],
  ])('%d minutes ahead reads "%s"', (minutes, text, soon) => {
    expect(timeLeft(inMinutes(minutes), now)).toEqual({ text, soon });
  });
});

describe('rupees', () => {
  it('writes whole rupees, and "Free" for nothing', () => {
    expect(rupees(40)).toBe('₹40');
    expect(rupees(0)).toBe('Free');
  });
});
