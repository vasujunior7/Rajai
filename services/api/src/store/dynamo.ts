import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  TransactionCanceledException,
  TransactionConflictException,
} from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  GetCommand,
  paginateQuery,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type BatchGetCommandOutput,
  type QueryCommandInput,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { JobId, PersonRecord, type Job, type Offer, type Thumb } from '@oddjobs/contracts';
import { requestLog } from '../log';
import { jobItem, offerFromItem, offerItem, storedFromItem, type Item } from './items';
import { feedSortKey, feedStartKey, JOB_SK, jobKey, offerKey, openBoardKey, recordKey, userKey, writeCursor, dayKey } from './keys';
import { FEED_PAGE_SIZE, type Mine, type Store, type StoredJob } from './store';

export type StoreLog = (event: string, fields: Record<string, unknown>) => void;

export interface DynamoStoreOptions {
  client?: DynamoDBDocumentClient;
  log?: StoreLog;
}

// One client for the life of the function instance. A job can hold `dropExact: undefined`.
const sharedClient = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const TRIES = 5;
const BATCH_GET_KEYS = 100;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const KEY_IS_NEW = { ConditionExpression: 'attribute_not_exists(PK)' };
const versionIs = (expectVersion: number) => ({
  ConditionExpression: '#version = :expect',
  ExpressionAttributeNames: { '#version': 'version' },
  ExpressionAttributeValues: { ':expect': expectVersion },
});

/**
 * DynamoDB refused the write only because a transaction held one of its items at that moment. The
 * SDK does not send such a write again, and the same write a moment later gets a real answer.
 */
function metATransaction(err: unknown): boolean {
  if (err instanceof TransactionConflictException) return true;
  return (
    err instanceof TransactionCanceledException &&
    (err.CancellationReasons ?? []).some((reason) => reason.Code === 'TransactionConflict')
  );
}

/** The store on the `Table` of `infra/template.yaml`, with the keys of section 5.6. */
export class DynamoStore implements Store {
  private readonly client: DynamoDBDocumentClient;
  private readonly fallbackLog: StoreLog;

  constructor(
    readonly tableName: string,
    options: DynamoStoreOptions = {},
  ) {
    this.client = options.client ?? sharedClient;
    this.fallbackLog = options.log ?? ((event, fields) => console.log(JSON.stringify({ event, ...fields })));
  }

  async createJob(stored: StoredJob): Promise<void> {
    const created = await this.put('createJob', jobItem(stored), KEY_IS_NEW);
    if (!created) throw new Error('dynamo store: the job id exists');
  }

  async getJob(jobId: string): Promise<StoredJob | undefined> {
    const item = await this.get(jobKey(jobId));
    return item && storedFromItem(item);
  }

  async getJobWithOffers(jobId: string): Promise<{ stored: StoredJob; offers: Offer[] } | undefined> {
    const items = await this.query({
      KeyConditionExpression: 'PK = :job',
      ExpressionAttributeValues: { ':job': jobKey(jobId).PK },
      ConsistentRead: true,
    });
    const job = items.find((item) => item.SK === JOB_SK);
    if (!job) return undefined;
    // The sort key of an offer is `OFFER#<runnerId>`, so the query gives them in the order of `runnerId`.
    return { stored: storedFromItem(job), offers: items.filter((item) => item !== job).map(offerFromItem) };
  }

  async getOffer(jobId: string, runnerId: string): Promise<Offer | undefined> {
    const item = await this.get(offerKey(jobId, runnerId));
    return item && offerFromItem(item);
  }

  async feedPage(campus: string, cursor?: string): Promise<{ jobs: StoredJob[]; nextCursor?: string }> {
    const page = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :board',
        ExpressionAttributeValues: { ':board': openBoardKey(campus) },
        ScanIndexForward: false,
        // One more than a page, so that a last page of exactly FEED_PAGE_SIZE jobs gets no cursor.
        Limit: FEED_PAGE_SIZE + 1,
        ...(cursor === undefined ? {} : { ExclusiveStartKey: feedStartKey(campus, cursor) }),
      }),
    );
    const items = page.Items ?? [];
    const jobs = items.slice(0, FEED_PAGE_SIZE).map(storedFromItem);
    const last = jobs.at(-1);
    const after = items.length > FEED_PAGE_SIZE && last ? feedSortKey(last.job) : page.LastEvaluatedKey?.GSI1SK;
    return typeof after === 'string' ? { jobs, nextCursor: writeCursor(after) } : { jobs };
  }

  async mine(userId: string): Promise<Mine> {
    const ofUser = (index: 'GSI2' | 'GSI3') =>
      this.query({
        IndexName: index,
        KeyConditionExpression: `${index}PK = :user`,
        ExpressionAttributeValues: { ':user': userKey(userId) },
        ScanIndexForward: false,
      });
    // GSI2 holds the jobs that a person posted and the offers that the person made, newest first.
    const [postedOrOffered, ran] = await Promise.all([ofUser('GSI2'), ofUser('GSI3')]);
    const offers = postedOrOffered.filter((item) => item.SK !== JOB_SK).map(offerFromItem);
    const postedIds = postedOrOffered.filter((item) => item.SK === JOB_SK).map((item) => JobId.parse(item.jobId));
    const runningIds = ran.map((item) => JobId.parse(item.jobId));
    const jobIds = new Set([...postedIds, ...runningIds, ...offers.map((offer) => offer.jobId)]);
    const jobs = await this.jobsById([...jobIds]);

    const currentJobs = (ids: string[], belongsToUser: (job: Job) => boolean) =>
      [...new Set(ids)].flatMap((id) => {
        const job = jobs.get(id);
        return job && belongsToUser(job) ? [job] : [];
      });
    return {
      posted: currentJobs(postedIds, (job) => job.posterId === userId),
      running: currentJobs(runningIds, (job) => job.runnerId === userId).sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.jobId.localeCompare(a.jobId),
      ),
      offered: offers.flatMap((offer) => {
        const job = jobs.get(offer.jobId);
        return job ? [{ job, offer }] : [];
      }),
    };
  }

  async writeJob(next: StoredJob, expectVersion: number): Promise<'ok' | 'conflict'> {
    return (await this.put('writeJob', jobItem(next), versionIs(expectVersion))) ? 'ok' : 'conflict';
  }

  async createOffer(offer: Offer): Promise<'ok' | 'exists' | 'job_not_open'> {
    const stopped = await this.transact('createOffer', [
      this.requireOpenJob(offer.jobId),
      { Put: { TableName: this.tableName, Item: offerItem(offer), ...KEY_IS_NEW } },
    ]);
    if (!stopped) return 'ok';
    return stopped[0] ? 'job_not_open' : 'exists';
  }

  async writeOffer(next: Offer, expectVersion: number): Promise<'ok' | 'conflict' | 'job_not_open'> {
    const stopped = await this.transact('writeOffer', [
      this.requireOpenJob(next.jobId),
      { Put: { TableName: this.tableName, Item: offerItem(next), ...versionIs(expectVersion) } },
    ]);
    if (!stopped) return 'ok';
    return stopped[0] ? 'job_not_open' : 'conflict';
  }

  async writeJobAndOffer(
    nextJob: StoredJob,
    expectJobVersion: number,
    nextOffer: Offer,
    expectOfferVersion: number,
  ): Promise<'ok' | 'job_conflict' | 'offer_conflict'> {
    const stopped = await this.transact('writeJobAndOffer', [
      { Put: { TableName: this.tableName, Item: jobItem(nextJob), ...versionIs(expectJobVersion) } },
      { Put: { TableName: this.tableName, Item: offerItem(nextOffer), ...versionIs(expectOfferVersion) } },
    ]);
    if (!stopped) return 'ok';
    return stopped[0] ? 'job_conflict' : 'offer_conflict';
  }

  async rate(next: StoredJob, expectVersion: number, subjectId: string, thumb: Thumb): Promise<'ok' | 'conflict'> {
    const stopped = await this.transact('rate', [
      { Put: { TableName: this.tableName, Item: jobItem(next), ...versionIs(expectVersion) } },
      {
        Update: {
          TableName: this.tableName,
          Key: recordKey(subjectId),
          UpdateExpression: 'ADD #thumb :one',
          ExpressionAttributeNames: { '#thumb': thumb === 'UP' ? 'up' : 'down' },
          ExpressionAttributeValues: { ':one': 1 },
        },
      },
    ]);
    return stopped ? 'conflict' : 'ok';
  }

  async records(userIds: string[]): Promise<Record<string, PersonRecord>> {
    const found: Record<string, PersonRecord> = {};
    const ids = [...new Set(userIds)];
    for (let from = 0; from < ids.length; from += BATCH_GET_KEYS) {
      let keys: Item[] | undefined = ids.slice(from, from + BATCH_GET_KEYS).map(recordKey);
      for (let attempt = 1; keys?.length; attempt++) {
        const batch: BatchGetCommandOutput = await this.client.send(
          new BatchGetCommand({ RequestItems: { [this.tableName]: { Keys: keys } } }),
        );
        for (const item of batch.Responses?.[this.tableName] ?? []) {
          const userId = String(item.PK).slice('USER#'.length);
          found[userId] = PersonRecord.parse({ up: item.up ?? 0, down: item.down ?? 0 });
        }
        keys = batch.UnprocessedKeys?.[this.tableName]?.Keys;
        if (keys?.length) {
          this.log('store.batch_get_unprocessed', { op: 'records', attempt, keys: keys.length });
          await pause(50);
        }
      }
    }
    return found;
  }

  async countDone(campus: string, day: string, price: number): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: dayKey(campus, day),
        UpdateExpression: 'ADD done :one, paid :price',
        ExpressionAttributeValues: { ':one': 1, ':price': price },
      }),
    );
  }

  async today(campus: string, day: string): Promise<{ done: number; paid: number }> {
    const item = await this.get(dayKey(campus, day));
    return { done: Number(item?.done ?? 0), paid: Number(item?.paid ?? 0) };
  }

  private requireOpenJob(jobId: string) {
    return {
      ConditionCheck: {
        TableName: this.tableName,
        Key: jobKey(jobId),
        ConditionExpression: '#status = :open',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':open': 'OPEN' },
      },
    };
  }

  /** A strongly consistent read of one item. */
  private async get(key: Item): Promise<Item | undefined> {
    const { Item: item } = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: key, ConsistentRead: true }),
    );
    return item;
  }

  /** Every item of a query, over all of its pages. */
  private async query(input: Omit<QueryCommandInput, 'TableName'>): Promise<Item[]> {
    const items: Item[] = [];
    const pages = paginateQuery({ client: this.client }, { TableName: this.tableName, ...input });
    for await (const page of pages) items.push(...(page.Items ?? []));
    return items;
  }

  /** The jobs with these ids, read strongly consistently from the table. */
  private async jobsById(jobIds: string[]): Promise<Map<string, Job>> {
    const jobs = new Map<string, Job>();
    for (let from = 0; from < jobIds.length; from += BATCH_GET_KEYS) {
      let keys: Item[] | undefined = jobIds.slice(from, from + BATCH_GET_KEYS).map(jobKey);
      for (let attempt = 1; keys?.length; attempt++) {
        const batch: BatchGetCommandOutput = await this.client.send(
          new BatchGetCommand({ RequestItems: { [this.tableName]: { Keys: keys, ConsistentRead: true } } }),
        );
        for (const item of batch.Responses?.[this.tableName] ?? []) {
          const { job } = storedFromItem(item);
          jobs.set(job.jobId, job);
        }
        keys = batch.UnprocessedKeys?.[this.tableName]?.Keys;
        if (keys?.length) {
          this.log('store.batch_get_unprocessed', { op: 'jobsById', attempt, keys: keys.length });
          await pause(50);
        }
      }
    }
    return jobs;
  }

  private log(event: string, fields: Record<string, unknown>): void {
    (requestLog.getStore() ?? this.fallbackLog)(event, fields);
  }

  /** One conditional Put of a whole item. False when the condition did not hold. */
  private async put(op: string, item: Item, condition: { ConditionExpression: string }): Promise<boolean> {
    try {
      await this.settled(op, () =>
        this.client.send(new PutCommand({ TableName: this.tableName, Item: item, ...condition })),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }

  /**
   * One transaction: every write or none. Nothing when it went through. When a condition stopped
   * it, one entry for each item in the order of `items`, true for an item whose condition failed.
   */
  private async transact(
    op: string,
    items: NonNullable<TransactWriteCommandInput['TransactItems']>,
  ): Promise<boolean[] | undefined> {
    try {
      await this.settled(op, () => this.client.send(new TransactWriteCommand({ TransactItems: items })));
      return undefined;
    } catch (err) {
      if (!(err instanceof TransactionCanceledException)) throw err;
      const stopped = (err.CancellationReasons ?? []).map((reason) => reason.Code === 'ConditionalCheckFailed');
      if (!stopped.includes(true)) throw err;
      return stopped;
    }
  }

  /** Sends a write again, up to `TRIES` times, while it only meets a transaction on the same item. */
  private async settled<T>(op: string, write: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await write();
      } catch (err) {
        if (attempt === TRIES || !metATransaction(err)) throw err;
        this.log('store.retry', { op, attempt });
        await pause(25 * attempt + Math.random() * 25);
      }
    }
  }
}
