import { createHandler } from './app';
import { boardsFrom } from './auth';

export const handler = createHandler({
  stage: process.env.STAGE ?? 'unknown',
  boards: boardsFrom(process.env),
  write: (line) => console.log(line),
});
