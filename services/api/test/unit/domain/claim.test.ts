import { describe, expect, it, vi } from 'vitest';
import { afterLostWrite, claimJob } from '../../../src/domain/claim';
import { aJob } from '../../fixtures';

const NOW = new Date('2026-12-20T06:30:00.000Z');
const RUNNER = { sub: 'runner-a', name: 'Bala' };
const POSTER = { sub: 'poster-1', name: 'Asha' };
const STATUSES = ['OPEN', 'ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const;

const refused = (code: string, current?: { status: string; version: number }) => ({
  outcome: 'refused',
  error: expect.objectContaining({ code, detail: current ? { current } : {} }),
});

describe('claimJob', () => {
  it('assigns an open job to the caller at the listed price, with a new code and the next version', () => {
    const open = aJob({ listedPrice: 40, version: 3 }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 2 });
    const before = structuredClone(open);
    expect(claimJob(open, RUNNER, NOW, () => '4821')).toEqual({
      outcome: 'assign',
      next: {
        assignmentVersion: 4,
        job: {
          ...open.job,
          status: 'ASSIGNED',
          runnerId: 'runner-a',
          runnerName: 'Bala',
          agreedPrice: 40,
          handoffCode: '4821',
          version: 4,
          updatedAt: '2026-12-20T06:30:00.000Z',
        },
        place: { lat: 28.61, lon: 77.21 },
        wrongTries: 0,
      },
    });
    expect(open).toEqual(before);
  });

  it('assigns a job one millisecond before its deadline and refuses it at the deadline, as OPEN', () => {
    const open = aJob({ deadline: '2026-12-20T06:30:00.000Z' });
    expect(claimJob(open, RUNNER, new Date('2026-12-20T06:29:59.999Z'), () => '4821').outcome).toBe('assign');
    const newCode = vi.fn(() => '4821');
    expect(claimJob(open, RUNNER, NOW, newCode)).toEqual(refused('JOB_NOT_OPEN', { status: 'OPEN', version: 1 }));
    expect(newCode).not.toHaveBeenCalled();
  });

  for (const status of STATUSES) {
    it(`refuses the poster of a job that is ${status} with OWN_JOB and draws no code`, () => {
      const newCode = vi.fn(() => '4821');
      expect(claimJob(aJob({ status }), POSTER, NOW, newCode)).toEqual(refused('OWN_JOB'));
      expect(newCode).not.toHaveBeenCalled();
    });
  }

  for (const status of ['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const) {
    it(`refuses a job that another runner holds and that is ${status} with JOB_NOT_OPEN, its status and its version`, () => {
      const taken = aJob({ status, runnerId: 'runner-b', runnerName: 'Chitra', version: 6 });
      const newCode = vi.fn(() => '4821');
      expect(claimJob(taken, RUNNER, NOW, newCode)).toEqual(refused('JOB_NOT_OPEN', { status, version: 6 }));
      expect(newCode).not.toHaveBeenCalled();
    });
  }

  for (const status of ['ASSIGNED', 'PICKED_UP'] as const) {
    it(`answers a claim from the runner who holds a job that is ${status} as held, with no next state and no code`, () => {
      const mine = aJob({ status, runnerId: 'runner-a', runnerName: 'Bala', version: 2 });
      const newCode = vi.fn(() => '4821');
      expect(claimJob(mine, RUNNER, NOW, newCode)).toEqual({ outcome: 'held' });
      expect(newCode).not.toHaveBeenCalled();
    });
  }

  for (const status of ['DONE', 'CANCELLED'] as const) {
    it(`refuses the runner of a job that is ${status} with JOB_NOT_OPEN`, () => {
      const closed = aJob({ status, runnerId: 'runner-a', runnerName: 'Bala', version: 4 });
      expect(claimJob(closed, RUNNER, NOW, () => '4821')).toEqual(refused('JOB_NOT_OPEN', { status, version: 4 }));
    });
  }
});

describe('afterLostWrite', () => {
  it('answers held when the caller holds the job by then', () => {
    const mine = aJob({ status: 'ASSIGNED', runnerId: 'runner-a', runnerName: 'Bala', version: 2 });
    expect(afterLostWrite(mine, 'runner-a')).toEqual({ outcome: 'held' });
  });

  for (const status of STATUSES) {
    it(`refuses with JOB_NOT_OPEN and what is there now when another runner's job is ${status}`, () => {
      const theirs = aJob({ status, runnerId: 'runner-b', runnerName: 'Chitra', version: 3 });
      expect(afterLostWrite(theirs, 'runner-a')).toEqual(refused('JOB_NOT_OPEN', { status, version: 3 }));
    });
  }

  it('refuses with JOB_NOT_OPEN when the job is open again at a later version', () => {
    expect(afterLostWrite(aJob({ version: 3 }), 'runner-a')).toEqual(refused('JOB_NOT_OPEN', { status: 'OPEN', version: 3 }));
  });
});
