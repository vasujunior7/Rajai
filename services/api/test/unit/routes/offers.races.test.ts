import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { assignJob } from '../../../src/domain/assign';
import { ApiError } from '../../../src/http';
import { buildKit, PEOPLE } from '../kit';
import { acceptRacesClaim, acceptRacesCounter, offerMoveRequiresAnOpenJob, type RaceApp } from './offers.races';

function memoryApp(): RaceApp {
  const kit = buildKit();
  return {
    store: kit.store,
    board: 'college.ac.in',
    people: PEOPLE,
    now: kit.deps.now,
    newJobId: kit.deps.newJobId,
    send: kit.send,
  };
}

/**
 * Runner B's claim without the claim route, which another branch builds: the shared assign
 * function and one conditional write. `beforeWrite` runs between its read and its write.
 */
const claimWithTheStore =
  (app: RaceApp, beforeWrite: () => Promise<unknown> = async () => undefined) =>
  async (jobId: string): Promise<{ status: number }> => {
    const open = await app.store.getJob(jobId);
    if (!open) throw new Error('the race job is not in the store');
    const { runnerB } = app.people;
    await beforeWrite();
    try {
      const next = assignJob(open, { id: runnerB.sub, name: runnerB.name }, open.job.listedPrice, app.now(), '9000');
      return { status: (await app.store.writeJob(next, open.job.version)) === 'ok' ? 200 : 409 };
    } catch (err) {
      if (err instanceof ApiError) return { status: 409 };
      throw err;
    }
  };

describe('an accept and a counter on the same offer version', () => {
  it('lets exactly one win and answers the other with OFFER_CHANGED, whichever is sent first', async () => {
    const winners = [await acceptRacesCounter(memoryApp(), 'accept'), await acceptRacesCounter(memoryApp(), 'counter')];
    // On the store in memory the move that is sent first writes first, so both losers are covered.
    expect(winners).toEqual(['accept', 'counter']);
  });
});

describe("an accept and another runner's claim of the same job", () => {
  it('leaves exactly one runner assigned when the claim writes first', async () => {
    const app = memoryApp();
    expect(await acceptRacesClaim(app, claimWithTheStore(app))).toBe('runnerB');
  });

  it('leaves exactly one runner assigned when the accept writes first', async () => {
    const app = memoryApp();
    expect(await acceptRacesClaim(app, claimWithTheStore(app, nextTurn))).toBe('runnerA');
  });
});

it.each(['counter', 'accept', 'decline', 'withdraw'] as const)('a delayed %s requires the job to stay OPEN', (move) =>
  offerMoveRequiresAnOpenJob(memoryApp(), move));
