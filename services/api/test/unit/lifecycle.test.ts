import { describe, expect, it } from 'vitest';
import { handoffOutcome } from '../../src/handlers/lifecycle';
import type { Item } from '../../src/store';

const item = (o: Item = {}): Item => ({
  jobId: 'J1',
  campus: 'college.ac.in',
  kind: 'FETCH',
  title: 'Milk from the parlour',
  details: '',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 20,
  deadline: '2026-12-20T19:00:00.000Z',
  status: 'ASSIGNED',
  posterId: 'poster',
  posterName: 'Asha',
  runnerId: 'runner',
  runnerName: 'Ravi',
  agreedPrice: 20,
  handoffCode: '0427',
  version: 2,
  createdAt: '2026-12-20T17:00:00.000Z',
  updatedAt: '2026-12-20T17:00:00.000Z',
  wrongTries: 0,
  ...o,
});

describe('handoffOutcome', () => {
  it('closes the job with the right code while it is active and not locked', () => {
    expect(handoffOutcome(item(), 'runner', '0427')).toBe('CLOSES');
    expect(handoffOutcome(item({ status: 'PICKED_UP', wrongTries: 4 }), 'runner', '0427')).toBe('CLOSES');
  });

  it('is a wrong code while the job is active and not locked', () => {
    expect(handoffOutcome(item(), 'runner', '1111')).toBe('WRONG_CODE');
    expect(handoffOutcome(item({ status: 'PICKED_UP', wrongTries: 4 }), 'runner', '1111')).toBe('WRONG_CODE');
  });

  it('is CODE_LOCKED after 5 wrong tries, even with the right code', () => {
    expect(handoffOutcome(item({ wrongTries: 5 }), 'runner', '0427')).toBe('CODE_LOCKED');
    expect(handoffOutcome(item({ wrongTries: 5 }), 'runner', '1111')).toBe('CODE_LOCKED');
  });

  it('is the same success for a repeat by the runner who closed the job with the right code', () => {
    expect(handoffOutcome(item({ status: 'DONE', version: 3 }), 'runner', '0427')).toBe('CLOSED_BY_YOU');
  });

  it('is BAD_STATE for a wrong code on a closed job, and for any status outside ASSIGNED and PICKED_UP', () => {
    expect(handoffOutcome(item({ status: 'DONE' }), 'runner', '1111')).toBe('BAD_STATE');
    expect(handoffOutcome(item({ status: 'CANCELLED' }), 'runner', '0427')).toBe('BAD_STATE');
  });

  it('is FORBIDDEN for anyone but the runner, the poster included', () => {
    expect(handoffOutcome(item(), 'poster', '0427')).toBe('FORBIDDEN');
    expect(handoffOutcome(item(), 'someone', '0427')).toBe('FORBIDDEN');
  });
});
