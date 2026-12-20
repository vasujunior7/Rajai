// Runs the real handler in-process against a real table, so every condition expression and
// transaction is evaluated by DynamoDB itself.
//   DynamoDB Local: DDB_ENDPOINT=http://localhost:8000 npm run test:int   (a fresh table per file)
//   A real table:   TABLE_NAME=<dev stack table> npm run test:int        (AWS credentials from the environment)
import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand } from '@aws-sdk/client-dynamodb';
import { ulid } from 'ulid';
import { createHandler } from '../../src/app';
import { createRoutes } from '../../src/routes';
import type { PolicyVerdict } from '../../src/services';
import { createDocClient, Store } from '../../src/store';
import { apiEvent, type TestUser } from '../unit/event';

const ENDPOINT = process.env.DDB_ENDPOINT;

export async function openTable(): Promise<{ store: Store; close: () => Promise<void> }> {
  const doc = createDocClient({ endpoint: ENDPOINT });
  const existing = process.env.TABLE_NAME;
  if (existing) return { store: new Store(doc, existing), close: async () => {} };
  if (!ENDPOINT) throw new Error('Set DDB_ENDPOINT for DynamoDB Local, or TABLE_NAME for a real table');

  const table = `oddjobs-int-${randomUUID().slice(0, 8)}`;
  const attr = (name: string) => ({ AttributeName: name, AttributeType: 'S' as const });
  const gsi = (n: number) => ({
    IndexName: `GSI${n}`,
    KeySchema: [
      { AttributeName: `GSI${n}PK`, KeyType: 'HASH' as const },
      { AttributeName: `GSI${n}SK`, KeyType: 'RANGE' as const },
    ],
    Projection: { ProjectionType: 'ALL' as const },
  });
  await doc.send(
    new CreateTableCommand({
      TableName: table,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK', 'GSI3PK', 'GSI3SK'].map(attr),
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: [gsi(1), gsi(2), gsi(3)],
    }),
  );
  return { store: new Store(doc, table), close: async () => void (await doc.send(new DeleteTableCommand({ TableName: table }))) };
}

/** A campus no other test file uses, so feeds never see each other's jobs. */
export const freshCampus = () => `int-${randomUUID().slice(0, 8)}.test`;

export function user(name: string, campus: string): TestUser {
  return { sub: `${name}-${randomUUID().slice(0, 8)}`, email: `${name}@${campus}`, name };
}

export interface Clock {
  now: Date;
  advance: (ms: number) => void;
}

export interface Reply {
  status: number;
  // The tests read many shapes; the contract schemas check them where it matters.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

export function api(
  store: Store,
  opts: { policy?: (text: string) => PolicyVerdict; code?: () => string } = {},
) {
  const clock: Clock = {
    now: new Date(),
    advance(ms) {
      this.now = new Date(this.now.getTime() + ms);
    },
  };
  const lines: Array<Record<string, unknown>> = [];
  const handler = createHandler(
    { stage: 'int', write: (l) => lines.push(JSON.parse(l)) },
    createRoutes({
      store,
      now: () => clock.now,
      newId: () => ulid(),
      newCode: opts.code ?? (() => '0427'),
      checkPolicy: opts.policy ?? (() => ({ allowed: true })),
    }),
  );
  async function call(who: TestUser, method: string, target: string, body?: unknown): Promise<Reply> {
    const [path = '', search = ''] = target.split('?');
    const query = Object.fromEntries(new URLSearchParams(search));
    const res = await handler(apiEvent(method, path, { user: who, body, ...(search ? { query } : {}) }));
    return { status: res.statusCode, body: JSON.parse(res.body) };
  }
  return { call, clock, lines };
}

/** A valid job body with a deadline one hour after the given time. */
export function jobBody(now: Date, overrides: Record<string, unknown> = {}) {
  return {
    kind: 'FETCH',
    title: 'Milk from the parlour',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: new Date(now.getTime() + 60 * 60_000).toISOString(),
    ...overrides,
  };
}
