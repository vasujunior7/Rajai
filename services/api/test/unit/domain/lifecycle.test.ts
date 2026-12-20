import { canMove, ERRORS, JobStatus, MAX_WRONG_CODES, type Offer } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { decideLifecycle, type LifecycleAction, type LifecycleOutcome } from '../../../src/domain/lifecycle';
import { ApiError } from '../../../src/http';
import type { StoredJob } from '../../../src/store/store';
import { aJob, anOffer } from '../../fixtures';

const POSTER = 'poster-1';
const RUNNER = 'runner-a';
const OTHER = 'runner-b';
const CODE = '4821';
const WRONG = '9317';
const LATER = new Date('2026-12-20T06:05:00.000Z');
const ACTIONS: LifecycleAction[] = ['pickup', 'handoff', 'release', 'cancel'];

/** A job that runner-a holds, in `status`. */
const held = (status: JobStatus, wrongTries = 0): StoredJob =>
  aJob({ status, runnerId: RUNNER, runnerName: 'Bala', agreedPrice: 25, handoffCode: CODE, version: 2 }, { wrongTries });

/** The job in `status` as it can be stored: an OPEN job has no runner. */
const inStatus = (status: JobStatus): StoredJob => (status === 'OPEN' ? aJob() : held(status));

const partyOf = (action: LifecycleAction) => (action === 'cancel' ? POSTER : RUNNER);

function decide(
  action: LifecycleAction,
  stored: StoredJob,
  callerId: string,
  opts: { body?: unknown; offer?: Offer } = {},
): LifecycleOutcome {
  const body = opts.body ?? (action === 'handoff' ? { code: CODE } : undefined);
  return decideLifecycle(stored, opts.offer, { action, callerId, body, now: LATER });
}

function refusalOf(run: () => unknown): ApiError {
  try {
    run();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('expected a refusal, and the move went through');
}

/** The move of an outcome that changes the status, or a failed test. */
function moved(outcome: LifecycleOutcome) {
  if (outcome.kind !== 'moved') throw new Error(`expected a move, got ${outcome.kind}`);
  return outcome;
}

function wrongCode(outcome: LifecycleOutcome) {
  if (outcome.kind !== 'wrong_code') throw new Error(`expected a wrong code, got ${outcome.kind}`);
  return outcome;
}

// The four rows of section 5.2 that this file is about.
const ALLOWED: Record<LifecycleAction, Partial<Record<JobStatus, JobStatus>>> = {
  pickup: { ASSIGNED: 'PICKED_UP' },
  handoff: { ASSIGNED: 'DONE', PICKED_UP: 'DONE' },
  release: { ASSIGNED: 'OPEN' },
  cancel: { OPEN: 'CANCELLED', ASSIGNED: 'CANCELLED' },
};

describe('every pair of a move and a status, sent by the party the move belongs to', () => {
  for (const action of ACTIONS) {
    for (const status of JobStatus.options) {
      const to = ALLOWED[action][status];
      const stored = inStatus(status);

      if (to !== undefined) {
        it(`${action} moves ${status} to ${to}, raises the version by 1 and stamps the time`, () => {
          const { next } = moved(decide(action, stored, partyOf(action)));
          expect(canMove(status, to)).toBe(true);
          expect(next.job.status).toBe(to);
          expect(next.job.version).toBe(stored.job.version + 1);
          expect(next.job.updatedAt).toBe(LATER.toISOString());
          expect(next.job.createdAt).toBe(stored.job.createdAt);
        });
        continue;
      }

      if (status === 'OPEN') {
        it(`${action} on an OPEN job is 403 FORBIDDEN, because an open job has no runner`, () => {
          const err = refusalOf(() => decide(action, stored, RUNNER));
          expect(err.code).toBe('FORBIDDEN');
          expect(err.detail.current).toBeUndefined();
        });
        continue;
      }

      it(`${action} on a ${status} job is 409 BAD_STATE with the current status and version`, () => {
        // The right code on a DONE job is the repeat of section 5.2, so the refused one is a wrong code.
        const body = action === 'handoff' ? { code: WRONG } : undefined;
        const err = refusalOf(() => decide(action, stored, partyOf(action), { body }));
        expect(err.code).toBe('BAD_STATE');
        expect(ERRORS[err.code].status).toBe(409);
        expect(err.detail.current).toEqual({ status, version: 2 });
      });
    }
  }

  it('leaves the job that was read as it was', () => {
    for (const action of ACTIONS) {
      const stored = held('ASSIGNED');
      decide(action, stored, partyOf(action));
      expect(stored).toEqual(held('ASSIGNED'));
    }
  });
});

describe('who may send a move', () => {
  for (const status of JobStatus.options) {
    it(`on a ${status} job, a person who is not the party gets 403 FORBIDDEN before the status is looked at`, () => {
      const stored = inStatus(status);
      for (const action of ACTIONS) {
        const notTheParty = action === 'cancel' ? [RUNNER, OTHER] : [POSTER, OTHER];
        for (const callerId of notTheParty) {
          const err = refusalOf(() => decide(action, stored, callerId));
          expect(err.code, `${action} by ${callerId}`).toBe('FORBIDDEN');
          expect(err.detail.current).toBeUndefined();
        }
      }
    });
  }

  it('answers 403 before it reads the body of a handoff', () => {
    expect(refusalOf(() => decide('handoff', held('ASSIGNED'), POSTER, { body: { code: 'abc' } })).code).toBe('FORBIDDEN');
  });
});

describe('the body of a handoff', () => {
  for (const body of [undefined, {}, { code: '123' }, { code: '12345' }, { code: '12ab' }, { code: 4821 }]) {
    it(`refuses ${JSON.stringify(body)} with 400 and counts no try`, () => {
      const stored = held('ASSIGNED');
      const err = refusalOf(() => decideLifecycle(stored, undefined, { action: 'handoff', callerId: RUNNER, body, now: LATER }));
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(err.detail.fields ?? {})).toEqual([body === undefined ? 'body' : 'code']);
    });
  }

  it('answers 400 before 409 and before 423', () => {
    const body = { code: 'abc' };
    expect(refusalOf(() => decide('handoff', held('CANCELLED'), RUNNER, { body })).code).toBe('VALIDATION_FAILED');
    expect(refusalOf(() => decide('handoff', held('ASSIGNED', MAX_WRONG_CODES), RUNNER, { body })).code).toBe('VALIDATION_FAILED');
  });
});

describe('handoff', () => {
  it('closes the job with the right code and keeps the runner, the price, the code and the count', () => {
    for (const status of ['ASSIGNED', 'PICKED_UP'] as const) {
      const stored = held(status, 2);
      const { next, offer } = moved(decide('handoff', stored, RUNNER));
      expect(next).toEqual({
        ...stored,
        job: { ...stored.job, status: 'DONE', version: 3, updatedAt: LATER.toISOString() },
      });
      expect(offer).toBeUndefined();
    }
  });

  it('stores one more wrong try for a wrong code and keeps the status', () => {
    const stored = held('ASSIGNED');
    const { next, triesLeft } = wrongCode(decide('handoff', stored, RUNNER, { body: { code: WRONG } }));
    expect(triesLeft).toBe(4);
    expect(next).toEqual({
      ...stored,
      wrongTries: 1,
      job: { ...stored.job, version: 3, updatedAt: LATER.toISOString() },
    });
  });

  it('counts the tries down 4, 3, 2, 1, 0 and then locks every code, the right one too', () => {
    let stored = held('PICKED_UP');
    const left: number[] = [];
    for (let i = 0; i < MAX_WRONG_CODES; i++) {
      const outcome = wrongCode(decide('handoff', stored, RUNNER, { body: { code: WRONG } }));
      left.push(outcome.triesLeft);
      stored = outcome.next;
    }
    expect(left).toEqual([4, 3, 2, 1, 0]);
    expect(stored.wrongTries).toBe(MAX_WRONG_CODES);
    expect(stored.job.status).toBe('PICKED_UP');

    for (const code of [CODE, WRONG]) {
      const err = refusalOf(() => decide('handoff', stored, RUNNER, { body: { code } }));
      expect(err.code).toBe('CODE_LOCKED');
      expect(ERRORS[err.code].status).toBe(423);
      expect(err.detail.current).toEqual({ status: 'PICKED_UP', version: stored.job.version, triesLeft: 0 });
    }
  });

  it('takes the right code after four wrong ones', () => {
    expect(moved(decide('handoff', held('ASSIGNED', MAX_WRONG_CODES - 1), RUNNER)).next.job.status).toBe('DONE');
  });

  it('answers the right code from the runner on a DONE job as a repeat that writes nothing', () => {
    expect(decide('handoff', held('DONE'), RUNNER)).toEqual({ kind: 'repeat' });
  });

  it('puts no code into a refusal', () => {
    const refusals = [
      refusalOf(() => decide('handoff', held('DONE'), RUNNER, { body: { code: WRONG } })),
      refusalOf(() => decide('handoff', held('ASSIGNED', MAX_WRONG_CODES), RUNNER, { body: { code: WRONG } })),
      refusalOf(() => decide('handoff', held('ASSIGNED'), RUNNER, { body: { code: '12ab' } })),
      refusalOf(() => decide('handoff', held('ASSIGNED'), OTHER, { body: { code: WRONG } })),
    ];
    for (const err of refusals) {
      const text = JSON.stringify({ message: err.message, detail: err.detail });
      for (const secret of [CODE, WRONG, '12ab']) expect(text).not.toContain(secret);
    }
  });
});

describe('release', () => {
  it('opens the job again and clears the runner, the agreed price, the code and the wrong tries', () => {
    const stored = aJob(
      { status: 'ASSIGNED', runnerId: RUNNER, runnerName: 'Bala', agreedPrice: 25, handoffCode: CODE, version: 2, dropExact: 'Room 214' },
      { wrongTries: 3, place: { lat: 28.61, lon: 77.21 } },
    );
    const { next, offer } = moved(decide('release', stored, RUNNER));
    const { runnerId, runnerName, agreedPrice, handoffCode, ...open } = stored.job;
    expect(next).toEqual({
      place: { lat: 28.61, lon: 77.21 },
      wrongTries: 0,
      job: { ...open, status: 'OPEN', version: 3, updatedAt: LATER.toISOString() },
    });
    for (const key of ['runnerId', 'runnerName', 'agreedPrice', 'handoffCode']) expect(next.job).not.toHaveProperty(key);
    expect(offer).toBeUndefined();
  });

  it('takes a locked job back from its runner', () => {
    const { next } = moved(decide('release', held('ASSIGNED', MAX_WRONG_CODES), RUNNER));
    expect(next.job.status).toBe('OPEN');
    expect(next.wrongTries).toBe(0);
  });

  it('withdraws the offer that the job was assigned by, for the same write', () => {
    const accepted = anOffer({ status: 'ACCEPTED', version: 4 });
    const { offer } = moved(decide('release', held('ASSIGNED'), RUNNER, { offer: accepted }));
    expect(offer).toEqual({
      next: { ...accepted, status: 'WITHDRAWN', version: 5, updatedAt: LATER.toISOString() },
      expectVersion: 4,
    });
    expect(accepted.status).toBe('ACCEPTED');
  });

  for (const status of ['PENDING', 'DECLINED', 'WITHDRAWN'] as const) {
    it(`leaves a ${status} offer of the runner alone, because a claim assigned the job`, () => {
      expect(moved(decide('release', held('ASSIGNED'), RUNNER, { offer: anOffer({ status }) })).offer).toBeUndefined();
    });
  }
});

describe('cancel', () => {
  it('cancels an ASSIGNED job and keeps its runner', () => {
    const stored = held('ASSIGNED', 1);
    expect(moved(decide('cancel', stored, POSTER)).next).toEqual({
      ...stored,
      job: { ...stored.job, status: 'CANCELLED', version: 3, updatedAt: LATER.toISOString() },
    });
  });

  it('cancels an OPEN job whose deadline has passed', () => {
    const expired = aJob({ deadline: '2026-12-20T06:01:00.000Z' });
    expect(moved(decide('cancel', expired, POSTER)).next.job.status).toBe('CANCELLED');
  });

  it('cancels a locked job', () => {
    expect(moved(decide('cancel', held('ASSIGNED', MAX_WRONG_CODES), POSTER)).next.job.status).toBe('CANCELLED');
  });
});

describe('pickup', () => {
  it('changes the status and nothing else of the job', () => {
    const stored = held('ASSIGNED', 2);
    expect(moved(decide('pickup', stored, RUNNER)).next).toEqual({
      ...stored,
      job: { ...stored.job, status: 'PICKED_UP', version: 3, updatedAt: LATER.toISOString() },
    });
  });
});
