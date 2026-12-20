import { MineResponse } from '@oddjobs/contracts';
import { expect, it } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { jobItem, offerItem } from '../../src/store/items';
import { jobKey } from '../../src/store/keys';
import { aJob, anOffer } from '../fixtures';
import { storeOn } from './dynamo.harness';
import { apiEvent, BOARDS } from './event';
import { PEOPLE } from './kit';

it('My Jobs uses current membership even when the running index still names the previous runner', async () => {
  const runner = PEOPLE.runnerA;
  const former = aJob({
    status: 'ASSIGNED',
    runnerId: runner.sub,
    runnerName: runner.name,
    version: 2,
    dropExact: 'Room 214',
  });
  const current = aJob({ status: 'OPEN', version: 3, dropExact: former.job.dropExact });
  const offer = anOffer({ runnerId: runner.sub });
  const { store, sent } = storeOn([
    { Items: [offerItem(offer)] },
    { Items: [jobItem(former)] },
    { Responses: { 'table-1': [jobItem(current)] } },
  ]);
  const handler = createHandler({ stage: 'test', boards: BOARDS, write: () => {} }, buildRoutes(liveDeps(store)));

  const response = await handler(apiEvent('GET', '/v1/jobs/mine', { user: runner }));

  expect(response.statusCode).toBe(200);
  const mine = MineResponse.parse(JSON.parse(response.body));
  expect(mine.running).toEqual([]);
  expect(mine.offered).toHaveLength(1);
  expect(mine.offered[0]?.job).toMatchObject({ status: 'OPEN', version: 3 });
  expect(mine.offered[0]?.job).not.toHaveProperty('dropExact');
  expect(sent[2]).toMatchObject({
    command: 'BatchGetCommand',
    input: { RequestItems: { 'table-1': { Keys: [jobKey(former.job.jobId)], ConsistentRead: true } } },
  });
});

it('My Jobs still includes the exact address for the runner of the current assignment', async () => {
  const runner = PEOPLE.runnerA;
  const stored = aJob({
    status: 'ASSIGNED',
    runnerId: runner.sub,
    runnerName: runner.name,
    version: 2,
    dropExact: 'Room 214',
  });
  const { store } = storeOn([
    { Items: [] },
    { Items: [jobItem(stored)] },
    { Responses: { 'table-1': [jobItem(stored)] } },
  ]);
  const handler = createHandler({ stage: 'test', boards: BOARDS, write: () => {} }, buildRoutes(liveDeps(store)));

  const response = await handler(apiEvent('GET', '/v1/jobs/mine', { user: runner }));

  expect(response.statusCode).toBe(200);
  expect(MineResponse.parse(JSON.parse(response.body)).running).toMatchObject([{ jobId: stored.job.jobId, dropExact: 'Room 214' }]);
});
