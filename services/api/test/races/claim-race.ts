import { ErrorBody, JobResponse, viewJob } from '@oddjobs/contracts';
import { expect } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps, type RouteDeps } from '../../src/deps';
import type { ApiEvent } from '../../src/event';
import type { HttpResponse } from '../../src/http';
import { buildRoutes } from '../../src/routes';
import type { Store } from '../../src/store/store';
import { aJob } from '../fixtures';
import { apiEvent, type TestUser } from '../unit/event';

export const RACERS = 20;

/** The real routes on one store, with the real clock, real ids and real codes. */
export interface RaceApp {
  store: Store;
  deps: RouteDeps;
  /** A board that is new for this app. Its name ends in `.itest`, and every job of a race is on it. */
  board: string;
  /** Every log line of the app's requests, parsed. */
  lines: Array<Record<string, unknown>>;
  handler(event: ApiEvent): Promise<HttpResponse>;
}

export function raceApp(store: Store): RaceApp {
  const deps = liveDeps(store);
  const board = `race-${deps.newJobId().toLowerCase()}.itest`;
  const lines: Array<Record<string, unknown>> = [];
  const handler = createHandler(
    { stage: 'test', boards: { listed: [board], smokeDomain: '' }, write: (line) => lines.push(JSON.parse(line)) },
    buildRoutes(deps),
  );
  return { store, deps, board, lines, handler };
}

/**
 * 20 people claim one job at the same moment. Exactly one gets it, 19 are told that it is taken
 * with the status and the version of the job, and the job read back belongs to the winner.
 */
export async function claimRace(app: RaceApp): Promise<void> {
  const jobId = app.deps.newJobId();
  const posted = app.deps.now();
  const seed = aJob({
    jobId,
    campus: app.board,
    listedPrice: 35,
    dropExact: 'Room 12',
    deadline: new Date(posted.getTime() + 60 * 60_000).toISOString(),
    createdAt: posted.toISOString(),
    updatedAt: posted.toISOString(),
  });
  await app.store.createJob(seed);
  const racers: TestUser[] = Array.from({ length: RACERS }, (_, i) => ({
    sub: `racer-${i + 1}-${jobId}`,
    email: `racer${i + 1}@${app.board}`,
    name: `Racer ${i + 1}`,
  }));

  const answers = await Promise.all(
    racers.map(async (racer) => {
      const res = await app.handler(apiEvent('POST', `/v1/jobs/${jobId}/claim`, { user: racer }));
      return { racer, status: res.statusCode, body: JSON.parse(res.body) as unknown };
    }),
  );

  const statuses = answers.map((answer) => answer.status).sort();
  expect(statuses).toEqual([200, ...Array.from({ length: RACERS - 1 }, () => 409)]);
  const winner = answers.find((answer) => answer.status === 200);
  if (!winner) throw new Error('claim race: no winner');
  const losers = answers.filter((answer) => answer !== winner);

  const answered = JobResponse.parse(winner.body).job;
  const assigned = {
    ...seed.job,
    status: 'ASSIGNED',
    runnerId: winner.racer.sub,
    runnerName: winner.racer.name,
    agreedPrice: seed.job.listedPrice,
    version: 2,
    updatedAt: answered.updatedAt,
  };
  expect(winner.body).toEqual({ job: assigned });
  expect(Date.parse(answered.updatedAt)).toBeGreaterThanOrEqual(posted.getTime());
  for (const loser of losers) {
    expect(ErrorBody.parse(loser.body).error).toEqual({
      code: 'JOB_NOT_OPEN',
      message: 'Someone else took this job.',
      requestId: 'req-123',
      current: { status: 'ASSIGNED', version: 2 },
    });
  }

  const stored = await app.store.getJob(jobId);
  expect(stored).toEqual({
    assignmentVersion: 2,
    job: { ...assigned, handoffCode: expect.stringMatching(/^\d{4}$/) },
    wrongTries: 0,
  });
  if (!stored) throw new Error('claim race: the job is gone');
  expect(viewJob(stored.job, seed.job.posterId)).toEqual(stored.job);
  const { dropExact, ...forOthers } = assigned;
  for (const loser of losers) expect(viewJob(stored.job, loser.racer.sub)).toEqual(forOthers);

  const outcomes = app.lines.filter((line) => line.jobId === jobId);
  expect(outcomes.filter((line) => line.event === 'job.transition')).toEqual([
    { event: 'job.transition', jobId, action: 'claim', from: 'OPEN', to: 'ASSIGNED', actorId: winner.racer.sub, requestId: 'req-123', stage: 'test' },
  ]);
  const refusals = outcomes.filter((line) => line.event === 'job.transition_refused');
  expect(refusals.map((line) => line.actorId).sort()).toEqual(losers.map((loser) => loser.racer.sub).sort());
  expect(refusals.map((line) => line.reason)).toEqual(losers.map(() => 'JOB_NOT_OPEN'));
}
