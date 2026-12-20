import { ulid } from 'ulid';
import { describe, it } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { DynamoStore } from '../../src/store/dynamo';
import { apiEvent, type TestUser } from '../unit/event';
import { acceptRacesClaim, acceptRacesCounter, offerMoveRequiresAnOpenJob, type RaceApp } from '../unit/routes/offers.races';

/** Every route on the table, with three people of this call on a board that is new for the call and ends in `.itest`. */
function tableApp(): RaceApp {
  const board = `${ulid().toLowerCase()}.itest`;
  const person = (role: string): TestUser => ({ sub: `${role}-${ulid().toLowerCase()}`, email: `${role}@${board}`, name: role });
  const people = { poster: person('poster'), runnerA: person('runner-a'), runnerB: person('runner-b') };
  const deps = liveDeps(new DynamoStore(process.env.TABLE_NAME ?? ''));
  const handler = createHandler(
    { stage: 'itest', boards: { listed: [board], smokeDomain: 'smoke.oddjobs.test' }, write: () => undefined },
    buildRoutes(deps),
  );
  return {
    store: deps.store,
    board,
    people,
    now: deps.now,
    newJobId: deps.newJobId,
    send: async (who, method, path, opts = {}) => {
      const res = await handler(apiEvent(method, path, { user: people[who], ...opts }));
      return { status: res.statusCode, body: JSON.parse(res.body) as unknown };
    },
  };
}

describe('the offer races on DynamoDB', () => {
  it.each(['accept', 'counter'] as const)(
    'an accept and a counter on the same offer version, the %s sent first: one wins and the other gets OFFER_CHANGED',
    async (sentFirst) => {
      await acceptRacesCounter(tableApp(), sentFirst);
    },
  );

  it("an accept and another runner's claim of the same job: exactly one runner ends up assigned", async () => {
    const app = tableApp();
    await acceptRacesClaim(app, (jobId) => app.send('runnerB', 'POST', `/v1/jobs/${jobId}/claim`));
  });
});

it.each(['counter', 'accept', 'decline', 'withdraw'] as const)('a delayed %s requires the job to stay OPEN', (move) =>
  offerMoveRequiresAnOpenJob(tableApp(), move));
