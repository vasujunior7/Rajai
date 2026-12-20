// Every DynamoDB call the API makes. Only this service writes job and offer items.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  type BatchGetCommandOutput,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { Job, Offer } from '@oddjobs/contracts';
import { jobPk, META, offerSk } from './keys';

export type Item = Record<string, unknown>;
export type Index = 'GSI1' | 'GSI2' | 'GSI3';

type Expr = { ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
export type TransactItem =
  | { Put: { Item: Item } & Expr }
  | { Update: { Key: { PK: string; SK: string }; UpdateExpression: string } & Expr }
  | { ConditionCheck: { Key: { PK: string; SK: string }; ConditionExpression: string } & Expr };

export interface UpdateExpr {
  update: string;
  condition: string;
  names?: Record<string, string>;
  values: Record<string, unknown>;
}

export function createDocClient(opts: { endpoint?: string | undefined } = {}): DynamoDBDocumentClient {
  const client = new DynamoDBClient(
    opts.endpoint
      ? { endpoint: opts.endpoint, region: 'local', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {},
  );
  return DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
}

/** The item without its keys and internal fields. Zod drops every key the contract does not name. */
export const toJob = (item: Item): Job => Job.parse(item);
export const toOffer = (item: Item): Offer => Offer.parse(item);

export const isJobItem = (item: Item) => item.SK === META;
export const isOfferItem = (item: Item) => typeof item.SK === 'string' && item.SK.startsWith('OFFER#');

export class Store {
  constructor(
    readonly doc: DynamoDBDocumentClient,
    readonly table: string,
  ) {}

  /**
   * One conditional update. Returns the item as written, or undefined when the condition failed:
   * someone else wrote first, or the rule never held. Any other error is thrown.
   */
  async updateIf(key: { PK: string; SK: string }, expr: UpdateExpr): Promise<Item | undefined> {
    try {
      const res = await this.doc.send(
        new UpdateCommand({
          TableName: this.table,
          Key: key,
          UpdateExpression: expr.update,
          ConditionExpression: expr.condition,
          ExpressionAttributeNames: expr.names,
          ExpressionAttributeValues: expr.values,
          ReturnValues: 'ALL_NEW',
        }),
      );
      return res.Attributes;
    } catch (err) {
      if (err instanceof Error && err.name === 'ConditionalCheckFailedException') return undefined;
      throw err;
    }
  }

  /**
   * One all-or-nothing transaction. Returns undefined when every item was written, or else one
   * cancellation code per item, in order: 'None', 'ConditionalCheckFailed', 'TransactionConflict', ...
   */
  async transact(items: TransactItem[]): Promise<string[] | undefined> {
    const withTable = items.map((item): Record<string, unknown> => {
      const [kind, body] = Object.entries(item)[0] as [string, Record<string, unknown>];
      return { [kind]: { TableName: this.table, ...body } };
    });
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: withTable as never }));
      return undefined;
    } catch (err) {
      if (err instanceof Error && err.name === 'TransactionCanceledException') {
        const reasons = (err as { CancellationReasons?: Array<{ Code?: string }> }).CancellationReasons ?? [];
        return items.map((_, i) => reasons[i]?.Code ?? 'None');
      }
      throw err;
    }
  }

  async getOffer(jobId: string, runnerId: string): Promise<Item | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.table, Key: { PK: jobPk(jobId), SK: offerSk(runnerId) }, ConsistentRead: true }),
    );
    return res.Item;
  }

  /** Writes an item that must not exist yet. */
  async putNew(item: Item): Promise<void> {
    await this.doc.send(
      new PutCommand({ TableName: this.table, Item: item, ConditionExpression: 'attribute_not_exists(PK)' }),
    );
  }

  async getJob(jobId: string): Promise<Item | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.table, Key: { PK: jobPk(jobId), SK: META }, ConsistentRead: true }),
    );
    return res.Item;
  }

  /** The job item and every offer on it, from one partition. */
  async getJobAndOffers(jobId: string): Promise<{ job: Item | undefined; offers: Item[] }> {
    const items: Item[] = [];
    let startKey: Item | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': jobPk(jobId) },
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      items.push(...(res.Items ?? []));
      startKey = res.LastEvaluatedKey;
    } while (startKey);
    return { job: items.find(isJobItem), offers: items.filter(isOfferItem) };
  }

  /** Newest first. `skAbove` keeps only sort keys greater than it. */
  async queryIndex(
    index: Index,
    pk: string,
    opts: { limit: number; skAbove?: string; startKey?: Item },
  ): Promise<{ items: Item[]; lastKey: Item | undefined }> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: index,
        KeyConditionExpression: opts.skAbove ? '#pk = :pk AND #sk > :sk' : '#pk = :pk',
        ExpressionAttributeNames: { '#pk': `${index}PK`, ...(opts.skAbove ? { '#sk': `${index}SK` } : {}) },
        ExpressionAttributeValues: { ':pk': pk, ...(opts.skAbove ? { ':sk': opts.skAbove } : {}) },
        ScanIndexForward: false,
        Limit: opts.limit,
        ExclusiveStartKey: opts.startKey,
      }),
    );
    return { items: res.Items ?? [], lastKey: res.LastEvaluatedKey };
  }

  /** Job items by id. Missing ids are left out. */
  async getJobs(jobIds: string[]): Promise<Item[]> {
    const unique = [...new Set(jobIds)];
    const found: Item[] = [];
    for (let i = 0; i < unique.length; i += 100) {
      let keys: Item[] | undefined = unique.slice(i, i + 100).map((id) => ({ PK: jobPk(id), SK: META }));
      for (let attempt = 0; keys && keys.length > 0 && attempt < 5; attempt++) {
        const res: BatchGetCommandOutput = await this.doc.send(
          new BatchGetCommand({ RequestItems: { [this.table]: { Keys: keys, ConsistentRead: true } } }),
        );
        found.push(...(res.Responses?.[this.table] ?? []));
        keys = res.UnprocessedKeys?.[this.table]?.Keys;
      }
    }
    return found;
  }
}
