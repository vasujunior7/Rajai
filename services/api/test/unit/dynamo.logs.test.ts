import { expect, it } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { jobItem, offerItem } from '../../src/store/items';
import { jobKey } from '../../src/store/keys';
import { aJob, anOffer } from '../fixtures';
import { busy, storeOn } from './dynamo.harness';
import { apiEvent, BOARDS } from './event';
import { PEOPLE } from './kit';

it('correlates the write and batch-get retries with their own overlapping requests', async () => {
  const stored = aJob();
  const offer = anOffer();
  const { store, lines: storeLines } = storeOn([
    busy(),
    { Items: [offerItem(offer)] },
    { Items: [] },
    { UnprocessedKeys: { 'table-1': { Keys: [jobKey(stored.job.jobId)] } } },
    {},
    { Responses: { 'table-1': [jobItem(stored)] } },
  ]);
  const lines: Array<Record<string, unknown>> = [];
  const handler = createHandler(
    { stage: 'retry-test', boards: BOARDS, write: (line) => lines.push(JSON.parse(line)) },
    buildRoutes({ ...liveDeps(store), now: () => new Date(stored.job.createdAt), newJobId: () => stored.job.jobId }),
  );
  const post = apiEvent('POST', '/v1/jobs', { body: stored.job });
  post.requestContext.requestId = 'post-1';
  const mine = apiEvent('GET', '/v1/jobs/mine', { user: PEOPLE.runnerA });
  mine.requestContext.requestId = 'mine-1';

  const responses = await Promise.all([handler(post), handler(mine)]);

  expect(responses.map((response) => response.statusCode)).toEqual([201, 200]);
  expect(lines.filter((line) => line.event === 'store.retry')).toEqual([
    { event: 'store.retry', op: 'createJob', attempt: 1, requestId: 'post-1', stage: 'retry-test' },
  ]);
  expect(lines.filter((line) => line.event === 'store.batch_get_unprocessed')).toEqual([
    { event: 'store.batch_get_unprocessed', op: 'jobsById', attempt: 1, keys: 1, requestId: 'mine-1', stage: 'retry-test' },
  ]);
  expect(storeLines).toEqual([]);
});
