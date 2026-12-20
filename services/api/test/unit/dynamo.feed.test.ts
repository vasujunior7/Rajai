import { expect, it } from 'vitest';
import { jobItem } from '../../src/store/items';
import { feedSortKey, feedStartKey, writeCursor } from '../../src/store/keys';
import { FEED_PAGE_SIZE } from '../../src/store/store';
import { aJob } from '../fixtures';
import { storeOn } from './dynamo.harness';
import { jobIdAt } from './kit';

it('keeps a cursor for the lookahead job even when the query ends on it', async () => {
  const items = Array.from({ length: FEED_PAGE_SIZE + 1 }, (_, i) =>
    aJob({ jobId: jobIdAt(FEED_PAGE_SIZE + 1 - i) }),
  );
  const lookahead = aJob({ jobId: jobIdAt(1) });
  const lastShown = aJob({ jobId: jobIdAt(2) });
  const campus = lookahead.job.campus;
  const { store, sent } = storeOn([{ Items: items.map(jobItem) }, { Items: [jobItem(lookahead)] }]);

  const first = await store.feedPage(campus);

  expect(first.jobs).toHaveLength(FEED_PAGE_SIZE);
  expect(first.nextCursor).toBe(writeCursor(feedSortKey(lastShown.job)));
  expect(await store.feedPage(campus, first.nextCursor)).toEqual({ jobs: [lookahead] });
  expect(sent[1]?.input.ExclusiveStartKey).toEqual(feedStartKey(campus, writeCursor(feedSortKey(lastShown.job))));
});

it('uses the query continuation even when the page has no jobs', async () => {
  const { job } = aJob();
  const cursor = writeCursor(feedSortKey(job));
  const { store } = storeOn([{ Items: [], LastEvaluatedKey: feedStartKey(job.campus, cursor) }]);

  expect(await store.feedPage(job.campus)).toEqual({ jobs: [], nextCursor: cursor });
});
