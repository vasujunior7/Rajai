import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
  TransactionConflictException,
} from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { DynamoStore } from '../../src/store/dynamo';
import { jobItem, offerFromItem, offerItem, storedFromItem } from '../../src/store/items';
import { feedStartKey, writeCursor } from '../../src/store/keys';
import { BadCursor } from '../../src/store/store';
import { aJob, anOffer, JOB_ID, T0 } from '../fixtures';

const LATER = '2026-12-20T06:30:00.000Z';

describe('a job as an item of the table', () => {
  it('is in GSI1 and GSI2 and not in GSI3 while it is OPEN with no runner', () => {
    const stored = aJob();
    expect(jobItem(stored)).toEqual({
      ...stored.job,
      PK: `JOB#${JOB_ID}`,
      SK: 'META',
      GSI1PK: 'OPEN#college.ac.in',
      GSI1SK: `${T0}#${JOB_ID}`,
      GSI2PK: 'USER#poster-1',
      GSI2SK: `${T0}#JOB#${JOB_ID}`,
      wrongTries: 0,
    });
  });

  it('leaves GSI1 when it leaves OPEN and joins GSI3 when it gets a runner', () => {
    const item = jobItem(aJob({ status: 'ASSIGNED', runnerId: 'runner-a', updatedAt: LATER, version: 2 }));
    expect(item).not.toHaveProperty('GSI1PK');
    expect(item).not.toHaveProperty('GSI1SK');
    expect(item).toMatchObject({
      GSI2PK: 'USER#poster-1',
      GSI3PK: 'USER#runner-a',
      GSI3SK: `${LATER}#JOB#${JOB_ID}`,
    });
  });

  it('holds the place as two plain numbers that are in no key, and the count of wrong tries', () => {
    const item = jobItem(aJob({}, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 3 }));
    expect(item).toMatchObject({ lat: 28.61, lon: 77.21, wrongTries: 3 });
    const keys = Object.entries(item).filter(([name]) => /^(PK|SK|GSI\d[PS]K)$/.test(name));
    expect(keys.map(([name]) => name).sort()).toEqual(['GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK', 'PK', 'SK']);
    expect(JSON.stringify(keys)).not.toMatch(/28\.61|77\.21/);
  });

  it('holds neither lat nor lon when the job has no place', () => {
    const item = jobItem(aJob());
    expect(item).not.toHaveProperty('lat');
    expect(item).not.toHaveProperty('lon');
  });

  it('reads back as what went in, with a place and without one', () => {
    const withPlace = aJob({ handoffCode: '4821', dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 2 });
    expect(storedFromItem(jobItem(withPlace))).toEqual(withPlace);
    const noPlace = aJob();
    const read = storedFromItem(jobItem(noPlace));
    expect(read).toEqual(noPlace);
    expect(read).not.toHaveProperty('place');
    expect(Object.keys(read.job).sort()).toEqual(Object.keys(noPlace.job).sort());
  });

  it('refuses an item that holds one half of a place', () => {
    expect(() => storedFromItem({ ...jobItem(aJob()), lat: 28.61 })).toThrow();
  });
});

describe('an offer as an item of the table', () => {
  it('sits under its job, and under its runner in GSI2', () => {
    const offer = anOffer();
    expect(offerItem(offer)).toEqual({
      ...offer,
      PK: `JOB#${JOB_ID}`,
      SK: 'OFFER#runner-a',
      GSI2PK: 'USER#runner-a',
      GSI2SK: `${T0}#OFFER#${JOB_ID}`,
    });
  });

  it('reads back as what went in', () => {
    const offer = anOffer({ status: 'ACCEPTED', version: 3 });
    expect(offerFromItem(offerItem(offer))).toEqual(offer);
  });
});

describe('the cursor of the feed', () => {
  it('names the key of GSI1 that the next page starts after', () => {
    expect(feedStartKey('college.ac.in', writeCursor(`${T0}#${JOB_ID}`))).toEqual({
      GSI1PK: 'OPEN#college.ac.in',
      GSI1SK: `${T0}#${JOB_ID}`,
      PK: `JOB#${JOB_ID}`,
      SK: 'META',
    });
  });

  for (const cursor of ['not-a-cursor', '', writeCursor('x#y'), writeCursor(`${T0}#${JOB_ID.toLowerCase()}`)]) {
    it(`refuses ${JSON.stringify(cursor)} with BadCursor`, () => {
      expect(() => feedStartKey('college.ac.in', cursor)).toThrow(BadCursor);
    });
  }
});

type Answer = Record<string, unknown> | Error;

/** A store on a client that answers each `send` with the next of `answers` and keeps what was sent. */
function storeOn(answers: Answer[]) {
  const sent: Array<{ command: string; input: Record<string, unknown> }> = [];
  const lines: Array<Record<string, unknown>> = [];
  const client = {
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ command: command.constructor.name, input: command.input });
      const answer = answers.shift() ?? {};
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  const store = new DynamoStore('table-1', {
    client: client as unknown as DynamoDBDocumentClient,
    log: (event, fields) => lines.push({ event, ...fields }),
  });
  return { store, sent, lines };
}

const conditionFailed = () => new ConditionalCheckFailedException({ message: 'The conditional request failed', $metadata: {} });
const busy = () => new TransactionConflictException({ message: 'Transaction is ongoing for the item', $metadata: {} });
const cancelled = (...codes: string[]) =>
  new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

describe('the writes of the DynamoDB store', () => {
  it('creates a job with one Put on the condition that the key is new', async () => {
    const { store, sent } = storeOn([{}]);
    const stored = aJob();
    await store.createJob(stored);
    expect(sent).toEqual([
      {
        command: 'PutCommand',
        input: { TableName: 'table-1', Item: jobItem(stored), ConditionExpression: 'attribute_not_exists(PK)' },
      },
    ]);
  });

  it('throws on a job id that exists', async () => {
    const { store } = storeOn([conditionFailed()]);
    await expect(store.createJob(aJob())).rejects.toThrow('dynamo store: the job id exists');
  });

  it('replaces a job whole on the condition that the stored version is the one that was read', async () => {
    const { store, sent } = storeOn([{}, conditionFailed()]);
    const next = aJob({ status: 'ASSIGNED', runnerId: 'runner-a', version: 2 });
    expect(await store.writeJob(next, 1)).toBe('ok');
    expect(sent[0]).toMatchObject({
      command: 'PutCommand',
      input: { TableName: 'table-1', Item: jobItem(next), ExpressionAttributeValues: { ':expect': 1 } },
    });
    expect(await store.writeJob(next, 1)).toBe('conflict');
  });

  it('replaces an offer on the condition of its version', async () => {
    const { store, sent } = storeOn([{}, conditionFailed()]);
    const next = anOffer({ price: 28, round: 2, version: 2 });
    expect(await store.writeOffer(next, 1)).toBe('ok');
    expect(sent[0]).toMatchObject({
      command: 'PutCommand',
      input: { Item: offerItem(next), ExpressionAttributeValues: { ':expect': 1 } },
    });
    expect(await store.writeOffer(next, 1)).toBe('conflict');
  });

  it('creates an offer in one transaction: the job is OPEN, and the runner has no offer', async () => {
    const { store, sent } = storeOn([{}]);
    const offer = anOffer();
    expect(await store.createOffer(offer)).toBe('ok');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      command: 'TransactWriteCommand',
      input: {
        TransactItems: [
          {
            ConditionCheck: {
              TableName: 'table-1',
              Key: { PK: `JOB#${JOB_ID}`, SK: 'META' },
              ExpressionAttributeValues: { ':open': 'OPEN' },
            },
          },
          { Put: { TableName: 'table-1', Item: offerItem(offer), ConditionExpression: 'attribute_not_exists(PK)' } },
        ],
      },
    });
  });

  it.each([
    [['ConditionalCheckFailed', 'None'], 'job_not_open'],
    [['None', 'ConditionalCheckFailed'], 'exists'],
    [['ConditionalCheckFailed', 'ConditionalCheckFailed'], 'job_not_open'],
  ] as const)('says which item stopped a new offer: %j is %s', async (codes, answer) => {
    const { store } = storeOn([cancelled(...codes)]);
    expect(await store.createOffer(anOffer())).toBe(answer);
  });

  it('writes a job and an offer in one transaction, each on the condition of its version', async () => {
    const { store, sent } = storeOn([{}]);
    const nextJob = aJob({ status: 'ASSIGNED', runnerId: 'runner-a', version: 2 });
    const nextOffer = anOffer({ status: 'ACCEPTED', version: 4 });
    expect(await store.writeJobAndOffer(nextJob, 1, nextOffer, 3)).toBe('ok');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      command: 'TransactWriteCommand',
      input: {
        TransactItems: [
          { Put: { Item: jobItem(nextJob), ExpressionAttributeValues: { ':expect': 1 } } },
          { Put: { Item: offerItem(nextOffer), ExpressionAttributeValues: { ':expect': 3 } } },
        ],
      },
    });
  });

  it.each([
    [['ConditionalCheckFailed', 'None'], 'job_conflict'],
    [['None', 'ConditionalCheckFailed'], 'offer_conflict'],
    [['ConditionalCheckFailed', 'ConditionalCheckFailed'], 'job_conflict'],
  ] as const)('says which item stopped the write of a job and an offer: %j is %s', async (codes, answer) => {
    const { store } = storeOn([cancelled(...codes)]);
    expect(await store.writeJobAndOffer(aJob({ version: 2 }), 1, anOffer({ version: 2 }), 1)).toBe(answer);
  });

  it('sends a write again when a transaction on the same item was under way, and then answers', async () => {
    const put = storeOn([busy(), conditionFailed()]);
    expect(await put.store.writeJob(aJob({ version: 2 }), 1)).toBe('conflict');
    expect(put.sent).toHaveLength(2);
    expect(put.lines).toEqual([{ event: 'store.retry', op: 'writeJob', attempt: 1 }]);

    const transaction = storeOn([cancelled('TransactionConflict', 'None'), cancelled('None', 'ConditionalCheckFailed')]);
    expect(await transaction.store.createOffer(anOffer())).toBe('exists');
    expect(transaction.sent).toHaveLength(2);
    expect(transaction.lines).toEqual([{ event: 'store.retry', op: 'createOffer', attempt: 1 }]);
  });

  it('gives up after five tries and throws what DynamoDB said', async () => {
    const { store, sent, lines } = storeOn([busy(), busy(), busy(), busy(), busy(), {}]);
    await expect(store.writeJob(aJob({ version: 2 }), 1)).rejects.toBeInstanceOf(TransactionConflictException);
    expect(sent).toHaveLength(5);
    expect(lines).toHaveLength(4);
  });

  it('throws on a failure that is no condition and no transaction under way', async () => {
    await expect(storeOn([new Error('boom')]).store.writeJob(aJob({ version: 2 }), 1)).rejects.toThrow('boom');
    await expect(storeOn([cancelled('ValidationError', 'None')]).store.createOffer(anOffer())).rejects.toBeInstanceOf(
      TransactionCanceledException,
    );
    await expect(storeOn([new Error('boom')]).store.createJob(aJob())).rejects.toThrow('boom');
  });
});
