import { createHandler } from './app';
import { boardsFrom } from './auth';
import { liveDeps } from './deps';
import { buildRoutes } from './routes';
import { DynamoStore } from './store/dynamo';

export const handler = createHandler(
  {
    stage: process.env.STAGE ?? 'unknown',
    boards: boardsFrom(process.env),
    write: (line) => console.log(line),
  },
  buildRoutes(liveDeps(new DynamoStore(process.env.TABLE_NAME ?? ''))),
);
