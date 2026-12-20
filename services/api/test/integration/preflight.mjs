// Stops `npm run test:int` before Vitest starts when there is no table to run on.
if (!process.env.TABLE_NAME) {
  console.error('test:int needs TABLE_NAME, the name of the DynamoDB table of a deployed stage, and AWS credentials that can read and write it.');
  process.exit(1);
}
