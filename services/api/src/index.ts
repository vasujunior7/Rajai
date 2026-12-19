import { createHandler } from './app';

export const handler = createHandler({
  stage: process.env.STAGE ?? 'unknown',
  write: (line) => console.log(line),
});
