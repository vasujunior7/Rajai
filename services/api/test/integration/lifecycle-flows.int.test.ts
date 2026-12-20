// The end of a job on the DynamoDB table, through the routes: post, claim, read, feed and the four
// lifecycle routes. It needs the DynamoDB store and the routes of the other groups, so it runs
// after the branches are merged.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { FeedResponse, JobDetailResponse, JobResponse } from '@oddjobs/contracts';
import { describe, it } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { DynamoStore } from '../../src/store/dynamo';
import {
  aHandoffAndACancelHaveOneWinner,
  aReleasePutsTheJobBackInTheFeed,
  fiveWrongCodesLockTheJob,
  runnerActionStaysWithItsAssignment,
  theRightCodeClosesAFreshJob,
  wrongCodesAtTheSameMomentAreAllCounted,
  type Answer,
  type LifecycleApp,
  type Who,
} from '../flows/lifecycle';
import { apiEvent, type TestUser } from '../unit/event';

// A board of this run alone, so no job of the test reaches the feed of a real person.
const run = randomUUID().slice(0, 8);
const board = `lifecycle-${run}.itest`;
const person = (who: Who): TestUser => ({ sub: `${who}-${run}`, email: `${who}@${board}`, name: who });

// The feed reads an index, which can trail a write by a moment.
const FEED_WAIT_MS = 4000;
const FEED_GAP_MS = 250;

function tableApp(): LifecycleApp {
  const store = new DynamoStore(process.env.TABLE_NAME ?? '');
  const handler = createHandler(
    { stage: 'itest', boards: { listed: [board], smokeDomain: 'smoke.oddjobs.test' }, write: () => {} },
    buildRoutes(liveDeps(store)),
  );

  async function send(who: Who, method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<Answer> {
    const res = await handler(apiEvent(method, path, { user: person(who), body, query }));
    return { status: res.statusCode, body: JSON.parse(res.body) as unknown };
  }

  /** The answer when it has the status, or an error that names the step and the status it got. */
  function expectStatus(step: string, res: Answer, status: number): unknown {
    if (res.status !== status) throw new Error(`${step} answered ${res.status}, not ${status}`);
    return res.body;
  }

  async function feedIds(): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await send('runnerB', 'GET', '/v1/jobs', undefined, cursor === null ? undefined : { cursor });
      const page = FeedResponse.parse(expectStatus('the feed', res, 200));
      ids.push(...page.jobs.map((job) => job.jobId));
      cursor = page.nextCursor;
    } while (cursor !== null);
    return ids;
  }

  return {
    store,
    send,
    async assigned() {
      const posted = await send('poster', 'POST', '/v1/jobs', {
        kind: 'FETCH',
        title: `Lifecycle test ${run}`,
        details: '',
        pickup: 'Campus parlour',
        dropArea: 'BH-3',
        dropExact: 'Room 214',
        listedPrice: 20,
        deadline: new Date(Date.now() + 60 * 60_000).toISOString(),
      });
      const { jobId } = JobResponse.parse(expectStatus('the post', posted, 201)).job;
      expectStatus('the claim', await send('runnerA', 'POST', `/v1/jobs/${jobId}/claim`), 200);
      const read = await send('poster', 'GET', `/v1/jobs/${jobId}`);
      const code = JobDetailResponse.parse(expectStatus("the poster's read", read, 200)).job.handoffCode;
      if (code === undefined) throw new Error("the poster's read of the assigned job holds no handoffCode");
      return { jobId, code };
    },
    async read(jobId) {
      const res = await send('poster', 'GET', `/v1/jobs/${jobId}`);
      return JobDetailResponse.parse(expectStatus("the poster's read", res, 200)).job;
    },
    async feedHolds(jobId, expected) {
      const until = Date.now() + FEED_WAIT_MS;
      for (;;) {
        const holds = (await feedIds()).includes(jobId);
        if (holds === expected || Date.now() >= until) return holds;
        await sleep(FEED_GAP_MS);
      }
    },
  };
}

describe('the end of a job, on DynamoDB', () => {
  it.each(['pickup', 'handoff', 'release'] as const)('a delayed %s cannot move a new assignment', (action) =>
    runnerActionStaysWithItsAssignment(tableApp(), action));

  it('five wrong codes lock the job', () => fiveWrongCodesLockTheJob(tableApp()));
  it('five wrong codes at the same moment are all counted', () => wrongCodesAtTheSameMomentAreAllCounted(tableApp()));
  it('a release puts the job back in the feed', () => aReleasePutsTheJobBackInTheFeed(tableApp()));
  it('a right code closes a fresh job', () => theRightCodeClosesAFreshJob(tableApp()));
  it('a handoff and a cancel at the same moment have one winner', () =>
    aHandoffAndACancelHaveOneWinner(tableApp(), 'handoff'));
  it('a cancel and a handoff at the same moment have one winner', () =>
    aHandoffAndACancelHaveOneWinner(tableApp(), 'cancel'));
});
