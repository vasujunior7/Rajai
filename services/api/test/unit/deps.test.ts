import { HandoffCode, JobId } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { liveDeps } from '../../src/deps';
import { MemoryStore } from '../../src/store/memory';

describe('liveDeps', () => {
  const store = new MemoryStore();
  const deps = liveDeps(store);

  it('hands the store through', () => {
    expect(deps.store).toBe(store);
  });

  it('reads the clock', () => {
    const before = Date.now();
    const now = deps.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });

  it('makes job ids that are ULIDs in capital letters, a new one each time', () => {
    const ids = Array.from({ length: 50 }, () => deps.newJobId());
    for (const id of ids) {
      expect(JobId.parse(id)).toBe(id);
      expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    }
    expect(new Set(ids).size).toBe(50);
  });

  it('makes codes of four digits, with more than one value', () => {
    const codes = Array.from({ length: 200 }, () => deps.newCode());
    for (const code of codes) expect(HandoffCode.parse(code)).toBe(code);
    expect(new Set(codes).size).toBeGreaterThan(100);
  });
});
