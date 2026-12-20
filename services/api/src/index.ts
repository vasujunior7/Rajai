import { randomInt } from 'node:crypto';
import { checkPolicy } from '@oddjobs/policy';
import { ulid } from 'ulid';
import { createHandler } from './app';
import { createRoutes } from './routes';
import { createDocClient, Store } from './store';

const store = new Store(createDocClient(), process.env.TABLE_NAME ?? '');

export const handler = createHandler(
  { stage: process.env.STAGE ?? 'unknown', write: (line) => console.log(line) },
  createRoutes({
    store,
    now: () => new Date(),
    newId: () => ulid(),
    newCode: () => String(randomInt(0, 10_000)).padStart(4, '0'),
    checkPolicy,
  }),
);
