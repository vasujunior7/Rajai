// The races of the offer routes, each as a function of the app. `npm test` runs them on the
// store in memory, and `test/integration/offers-races.int.test.ts` runs them on DynamoDB.
import { ErrorBody } from '@oddjobs/contracts';
import { expect, vi } from 'vitest';
import type { Store } from '../../../src/store/store';
import { aJob, anOffer } from '../../fixtures';
import type { TestUser } from '../event';

type Racer = 'poster' | 'runnerA' | 'runnerB';

/** The handler over a store, with three people on one board. */
export interface RaceApp {
  store: Store;
  board: string;
  people: Record<Racer, TestUser>;
  now(): Date;
  newJobId(): string;
  send(who: Racer, method: string, path: string, opts?: { body?: unknown }): Promise<{ status: number; body: unknown }>;
}

const LISTED = 20;
const OFFERED = 25;
const COUNTERED = 22;

/** An open job of the poster with runner A's first offer of 25 on it: the poster's turn, at version 1. */
async function seedHaggle(app: RaceApp): Promise<{ jobId: string; thread: string }> {
  const { poster, runnerA } = app.people;
  const jobId = app.newJobId();
  const at = app.now().toISOString();
  await app.store.createJob(
    aJob({
      jobId,
      campus: app.board,
      posterId: poster.sub,
      posterName: poster.name,
      listedPrice: LISTED,
      deadline: new Date(app.now().getTime() + 3_600_000).toISOString(),
      createdAt: at,
      updatedAt: at,
    }),
  );
  const offer = anOffer({
    jobId,
    runnerId: runnerA.sub,
    runnerName: runnerA.name,
    price: OFFERED,
    history: [{ by: 'RUNNER', price: OFFERED, note: '', at }],
    createdAt: at,
    updatedAt: at,
  });
  expect(await app.store.createOffer(offer)).toBe('ok');
  return { jobId, thread: `/v1/jobs/${jobId}/offers/${runnerA.sub}` };
}

/**
 * The poster accepts and counters the same offer version at the same moment. Exactly one move
 * lands, the other is refused with OFFER_CHANGED, and the store holds the winner's state alone.
 * Returns the move that won.
 */
export async function acceptRacesCounter(app: RaceApp, sentFirst: 'accept' | 'counter'): Promise<'accept' | 'counter'> {
  const { jobId, thread } = await seedHaggle(app);
  const sendAccept = () => app.send('poster', 'POST', `${thread}/accept`, { body: { version: 1 } });
  const sendCounter = () => app.send('poster', 'POST', `${thread}/counter`, { body: { price: COUNTERED, note: '', version: 1 } });
  const [first, second] =
    sentFirst === 'accept' ? await Promise.all([sendAccept(), sendCounter()]) : await Promise.all([sendCounter(), sendAccept()]);
  const [accept, counter] = sentFirst === 'accept' ? [first, second] : [second, first];

  expect([accept.status, counter.status].sort()).toEqual([200, 409]);
  const winner = accept.status === 200 ? 'accept' : 'counter';
  const loser = winner === 'accept' ? counter : accept;
  const after = await app.store.getJobWithOffers(jobId);

  if (winner === 'accept') {
    expect(ErrorBody.parse(loser.body).error).toMatchObject({ code: 'OFFER_CHANGED', current: { status: 'ACCEPTED', version: 2 } });
    expect(after?.stored.job).toMatchObject({ status: 'ASSIGNED', runnerId: app.people.runnerA.sub, agreedPrice: OFFERED, version: 2 });
    expect(after?.offers).toMatchObject([{ status: 'ACCEPTED', price: OFFERED, round: 1, version: 2 }]);
  } else {
    expect(ErrorBody.parse(loser.body).error).toMatchObject({ code: 'OFFER_CHANGED', current: { status: 'PENDING', version: 2 } });
    expect(after?.stored.job).toMatchObject({ status: 'OPEN', version: 1 });
    expect(after?.stored.job.runnerId).toBeUndefined();
    expect(after?.offers).toMatchObject([{ status: 'PENDING', price: COUNTERED, round: 2, lastProposedBy: 'POSTER', version: 2 }]);
  }
  return winner;
}

/**
 * The poster accepts runner A's offer while runner B claims the job. `claim` makes runner B's
 * claim and answers 200 or 409. Exactly one runner ends up assigned, at that runner's price, and
 * the offer is ACCEPTED only when runner A holds the job. Returns the runner who holds it.
 */
export async function acceptRacesClaim(
  app: RaceApp,
  claim: (jobId: string) => Promise<{ status: number }>,
): Promise<'runnerA' | 'runnerB'> {
  const { jobId, thread } = await seedHaggle(app);
  const [accept, claimed] = await Promise.all([app.send('poster', 'POST', `${thread}/accept`, { body: { version: 1 } }), claim(jobId)]);

  expect([accept.status, claimed.status].sort()).toEqual([200, 409]);
  const after = await app.store.getJobWithOffers(jobId);
  expect(after?.stored.job).toMatchObject({ status: 'ASSIGNED', version: 2 });

  if (accept.status === 200) {
    expect(after?.stored.job).toMatchObject({ runnerId: app.people.runnerA.sub, agreedPrice: OFFERED });
    expect(after?.offers).toMatchObject([{ status: 'ACCEPTED', version: 2 }]);
    return 'runnerA';
  }
  expect(ErrorBody.parse(accept.body).error).toMatchObject({ code: 'JOB_NOT_OPEN', current: { status: 'ASSIGNED', version: 2 } });
  expect(after?.stored.job).toMatchObject({ runnerId: app.people.runnerB.sub, agreedPrice: LISTED });
  expect(after?.offers).toMatchObject([{ status: 'PENDING', version: 1 }]);
  return 'runnerB';
}

export async function offerMoveRequiresAnOpenJob(
  app: RaceApp,
  move: 'counter' | 'accept' | 'decline' | 'withdraw',
): Promise<void> {
  const { jobId, thread } = await seedHaggle(app);
  const claim = async () => {
    expect((await app.send('runnerB', 'POST', `/v1/jobs/${jobId}/claim`)).status).toBe(200);
  };
  const writeOffer = app.store.writeOffer.bind(app.store);
  const writeJobAndOffer = app.store.writeJobAndOffer.bind(app.store);
  const write =
    move === 'accept'
      ? vi.spyOn(app.store, 'writeJobAndOffer').mockImplementationOnce(async (...args) => {
          await claim();
          return writeJobAndOffer(...args);
        })
      : vi.spyOn(app.store, 'writeOffer').mockImplementationOnce(async (...args) => {
          await claim();
          return writeOffer(...args);
        });

  try {
    const actor = move === 'withdraw' ? 'runnerA' : 'poster';
    const body = move === 'counter' ? { price: LISTED, note: '', version: 1 } : move === 'accept' ? { version: 1 } : undefined;
    const result = await app.send(actor, 'POST', `${thread}/${move}`, { body });

    expect(result.status).toBe(409);
    expect(ErrorBody.parse(result.body).error).toMatchObject(
      move === 'accept'
        ? { code: 'JOB_NOT_OPEN', current: { status: 'ASSIGNED', version: 2 } }
        : { code: 'OFFER_CLOSED', current: { status: 'PENDING', version: 1 } },
    );
    const stored = await app.store.getJobWithOffers(jobId);
    expect(stored?.stored.job).toMatchObject({ status: 'ASSIGNED', runnerId: app.people.runnerB.sub, version: 2 });
    expect(stored?.offers).toMatchObject([{ status: 'PENDING', price: OFFERED, round: 1, version: 1 }]);
  } finally {
    write.mockRestore();
  }
}
