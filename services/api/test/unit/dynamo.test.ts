import { describe, expect, it } from 'vitest';
import { DynamoStore } from '../../src/store/dynamo';
import type { Store } from '../../src/store/store';
import { aJob, anOffer } from '../fixtures';

// Stands until the store is built. Whoever builds `src/store/dynamo.ts` replaces this file.
describe('the DynamoDB store before it is built', () => {
  const store: Store = new DynamoStore('table-1');
  const calls: Array<[string, () => Promise<unknown>]> = [
    ['createJob', () => store.createJob(aJob())],
    ['getJob', () => store.getJob('j1')],
    ['getJobWithOffers', () => store.getJobWithOffers('j1')],
    ['getOffer', () => store.getOffer('j1', 'r1')],
    ['feedPage', () => store.feedPage('open')],
    ['mine', () => store.mine('u1')],
    ['writeJob', () => store.writeJob(aJob(), 1)],
    ['createOffer', () => store.createOffer(anOffer())],
    ['writeOffer', () => store.writeOffer(anOffer(), 1)],
    ['writeJobAndOffer', () => store.writeJobAndOffer(aJob(), 1, anOffer(), 1)],
  ];

  for (const [name, call] of calls) {
    it(`${name} throws "dynamo store: not built"`, async () => {
      await expect(call()).rejects.toThrow('dynamo store: not built');
    });
  }
});
