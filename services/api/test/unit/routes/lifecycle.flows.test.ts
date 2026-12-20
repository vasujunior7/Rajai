import { Job, viewJob } from '@oddjobs/contracts';
import { describe, it } from 'vitest';
import { assignJob } from '../../../src/domain/assign';
import { aJob } from '../../fixtures';
import {
  aHandoffAndACancelHaveOneWinner,
  aReleasePutsTheJobBackInTheFeed,
  fiveWrongCodesLockTheJob,
  runnerActionStaysWithItsAssignment,
  theRightCodeClosesAFreshJob,
  wrongCodesAtTheSameMomentAreAllCounted,
  type LifecycleApp,
} from '../../flows/lifecycle';
import { buildKit, PEOPLE } from '../kit';

/**
 * The app on the store in memory. The post, the claim and the feed are built in other files, so a
 * flow gets its job through the store and the shared `assignJob`, and reads through the store.
 */
function memoryApp(): LifecycleApp {
  const kit = buildKit();
  const { store, deps } = kit;
  const runner = PEOPLE.runnerA;

  return {
    store,
    send: (who, method, path, body) => kit.send(who, method, path, { body }),
    async assigned() {
      const open = aJob({ jobId: deps.newJobId() });
      const code = deps.newCode();
      await store.createJob(open);
      const held = assignJob(open, { id: runner.sub, name: runner.name }, open.job.listedPrice, deps.now(), code);
      await store.writeJob(held, open.job.version);
      return { jobId: open.job.jobId, code };
    },
    async read(jobId) {
      const stored = await store.getJob(jobId);
      if (stored === undefined) throw new Error(`no job ${jobId} in the store`);
      return viewJob(Job.parse(stored.job), PEOPLE.poster.sub);
    },
    async feedHolds(jobId) {
      let cursor: string | undefined;
      do {
        const page = await store.feedPage(aJob().job.campus, cursor);
        if (page.jobs.some((stored) => stored.job.jobId === jobId)) return true;
        cursor = page.nextCursor;
      } while (cursor !== undefined);
      return false;
    },
  };
}

describe('the end of a job, on the store in memory', () => {
  it.each(['pickup', 'handoff', 'release'] as const)('a delayed %s cannot move a new assignment', (action) =>
    runnerActionStaysWithItsAssignment(memoryApp(), action));

  it('five wrong codes lock the job', () => fiveWrongCodesLockTheJob(memoryApp()));
  it('five wrong codes at the same moment are all counted', () => wrongCodesAtTheSameMomentAreAllCounted(memoryApp()));
  it('a release puts the job back in the feed', () => aReleasePutsTheJobBackInTheFeed(memoryApp()));
  it('a right code closes a fresh job', () => theRightCodeClosesAFreshJob(memoryApp()));
  it('a handoff that starts before a cancel wins, and the cancel sees DONE', () =>
    aHandoffAndACancelHaveOneWinner(memoryApp(), 'handoff'));
  it('a cancel that starts before a handoff wins, and the handoff sees CANCELLED', () =>
    aHandoffAndACancelHaveOneWinner(memoryApp(), 'cancel'));
});
