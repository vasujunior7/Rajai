import { ErrorBody, Job } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { assignJob } from '../../src/domain/assign';
import {
  logOfferMove,
  logOfferMoveRefused,
  logPolicyBlocked,
  logTransition,
  logTransitionRefused,
} from '../../src/domain/events';
import { refusal } from '../../src/domain/refusal';
import { ApiError, errorResponse } from '../../src/http';
import { createLog } from '../../src/log';
import { aJob, JOB_ID } from '../fixtures';

const NOW = new Date('2026-12-20T06:30:00.000Z');
const RUNNER = { id: 'runner-a', name: 'Bala' };

function caught(run: () => unknown): ApiError {
  try {
    run();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('nothing was thrown');
}

describe('assignJob', () => {
  it('gives the assigned job: status, runner, agreed price, code, zero wrong tries, the next version and updatedAt', () => {
    const open = aJob({ version: 4, dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 3 });
    const assigned = assignJob(open, RUNNER, 25, NOW, '4821');
    expect(assigned).toEqual({
      assignmentVersion: 5,
      job: {
        ...open.job,
        status: 'ASSIGNED',
        runnerId: 'runner-a',
        runnerName: 'Bala',
        agreedPrice: 25,
        handoffCode: '4821',
        version: 5,
        updatedAt: '2026-12-20T06:30:00.000Z',
      },
      place: { lat: 28.61, lon: 77.21 },
      wrongTries: 0,
    });
    expect(Job.parse(assigned.job)).toEqual(assigned.job);
  });

  it('leaves the job it was given as it was', () => {
    const open = aJob({}, { wrongTries: 3 });
    const before = structuredClone(open);
    assignJob(open, RUNNER, 25, NOW, '4821');
    expect(open).toEqual(before);
  });

  for (const status of ['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const) {
    it(`refuses a job that is ${status} with JOB_NOT_OPEN and its status and version`, () => {
      const err = caught(() => assignJob(aJob({ status, version: 6 }), RUNNER, 25, NOW, '4821'));
      expect(err.code).toBe('JOB_NOT_OPEN');
      expect(err.detail.current).toEqual({ status, version: 6 });
    });
  }

  it('refuses an OPEN job whose deadline has passed with JOB_NOT_OPEN', () => {
    const expired = aJob({ deadline: '2026-12-20T06:30:00.000Z', version: 2 });
    const err = caught(() => assignJob(expired, RUNNER, 25, NOW, '4821'));
    expect(err.code).toBe('JOB_NOT_OPEN');
    expect(err.detail.current).toEqual({ status: 'OPEN', version: 2 });
  });
});

describe('refusal', () => {
  it('makes a 409 whose current holds the status and the version', () => {
    const err = refusal('BAD_STATE', { status: 'DONE', version: 7 });
    const res = errorResponse(err, 'req-1');
    expect(res.statusCode).toBe(409);
    expect(ErrorBody.parse(JSON.parse(res.body)).error).toEqual({
      code: 'BAD_STATE',
      message: 'This job has moved on. Refresh to see where it is.',
      requestId: 'req-1',
      current: { status: 'DONE', version: 7 },
    });
  });

  it('takes the status and the version only, whatever else the job holds', () => {
    const { job } = aJob({ status: 'ASSIGNED', version: 3, handoffCode: '4821', dropExact: 'Room 12' });
    expect(refusal('JOB_NOT_OPEN', job).detail.current).toEqual({ status: 'ASSIGNED', version: 3 });
  });

  it('adds triesLeft for BAD_CODE, which answers 422', () => {
    const err = refusal('BAD_CODE', { status: 'ASSIGNED', version: 3 }, 2);
    const res = errorResponse(err, 'req-1');
    expect(res.statusCode).toBe(422);
    expect(ErrorBody.parse(JSON.parse(res.body)).error.current).toEqual({ status: 'ASSIGNED', version: 3, triesLeft: 2 });
  });

  it('keeps triesLeft when it is 0', () => {
    expect(refusal('CODE_LOCKED', { status: 'ASSIGNED', version: 3 }, 0).detail.current).toEqual({
      status: 'ASSIGNED',
      version: 3,
      triesLeft: 0,
    });
  });
});

describe('the log events of section 5.9', () => {
  function capture() {
    const lines: Array<Record<string, unknown>> = [];
    const log = createLog({ requestId: 'req-1', stage: 'test' }, (line) => lines.push(JSON.parse(line)));
    return { log, lines };
  }
  const base = { requestId: 'req-1', stage: 'test' };

  it('job.transition holds jobId, action, from, to and actorId', () => {
    const { log, lines } = capture();
    logTransition(log, { jobId: JOB_ID, action: 'claim', from: 'OPEN', to: 'ASSIGNED', actorId: 'runner-a' });
    expect(lines).toEqual([
      { event: 'job.transition', jobId: JOB_ID, action: 'claim', from: 'OPEN', to: 'ASSIGNED', actorId: 'runner-a', ...base },
    ]);
  });

  it('job.transition of a post comes from NONE', () => {
    const { log, lines } = capture();
    logTransition(log, { jobId: JOB_ID, action: 'post', from: 'NONE', to: 'OPEN', actorId: 'poster-1' });
    expect(lines[0]).toMatchObject({ event: 'job.transition', action: 'post', from: 'NONE', to: 'OPEN' });
  });

  it('job.transition_refused holds jobId, action, actorId and the error code as reason', () => {
    const { log, lines } = capture();
    logTransitionRefused(log, { jobId: JOB_ID, action: 'pickup', actorId: 'runner-a', reason: 'BAD_STATE' });
    expect(lines).toEqual([
      { event: 'job.transition_refused', jobId: JOB_ID, action: 'pickup', actorId: 'runner-a', reason: 'BAD_STATE', ...base },
    ]);
  });

  it('offer.move holds jobId, runnerId, move and round', () => {
    const { log, lines } = capture();
    logOfferMove(log, { jobId: JOB_ID, runnerId: 'runner-a', move: 'counter', round: 2 });
    expect(lines).toEqual([{ event: 'offer.move', jobId: JOB_ID, runnerId: 'runner-a', move: 'counter', round: 2, ...base }]);
  });

  it('offer.move_refused holds jobId, runnerId, move, round and the error code as reason', () => {
    const { log, lines } = capture();
    logOfferMoveRefused(log, { jobId: JOB_ID, runnerId: 'runner-a', move: 'accept', round: 3, reason: 'NOT_YOUR_TURN' });
    expect(lines).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'runner-a', move: 'accept', round: 3, reason: 'NOT_YOUR_TURN', ...base },
    ]);
  });

  it('offer.move_refused has no round when there is no offer', () => {
    const { log, lines } = capture();
    logOfferMoveRefused(log, { jobId: JOB_ID, runnerId: 'runner-a', move: 'make', reason: 'JOB_NOT_OPEN' });
    expect(lines).toEqual([
      { event: 'offer.move_refused', jobId: JOB_ID, runnerId: 'runner-a', move: 'make', reason: 'JOB_NOT_OPEN', ...base },
    ]);
  });

  it('policy.blocked holds the category and not the matched text', () => {
    const { log, lines } = capture();
    logPolicyBlocked(log, { category: 'WEAPONS' });
    expect(lines).toEqual([{ event: 'policy.blocked', category: 'WEAPONS', ...base }]);
  });

  it('writes only the fields of the event, whatever else the caller passes in', () => {
    const { log, lines } = capture();
    const { job } = aJob({ status: 'ASSIGNED', runnerId: 'runner-a', runnerName: 'Bala', handoffCode: '4821', dropExact: 'Room 12' });
    const extra = { ...job, lat: 28.61, lon: 77.21, email: 'bala@college.ac.in', token: 'eyJ.secret' };
    logTransition(log, { ...extra, action: 'claim', from: 'OPEN', to: 'ASSIGNED', actorId: 'runner-a' });
    logTransitionRefused(log, { ...extra, action: 'claim', actorId: 'runner-a', reason: 'JOB_NOT_OPEN' });
    logOfferMove(log, { ...extra, runnerId: 'runner-a', move: 'make', round: 1 });
    logOfferMoveRefused(log, { ...extra, runnerId: 'runner-a', move: 'make', reason: 'OFFER_EXISTS' });
    logPolicyBlocked(log, { ...extra, category: 'DRUGS' });
    expect(lines).toHaveLength(5);
    const raw = JSON.stringify(lines);
    for (const secret of ['Maggi', 'Night canteen', 'Hostel 4', 'Room 12', '4821', 'Asha', 'Bala', '28.61', '77.21', '@', 'eyJ']) {
      expect(raw).not.toContain(secret);
    }
  });
});
