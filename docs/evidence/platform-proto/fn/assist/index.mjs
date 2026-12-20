// Prototype only. One route tries a weather-cache write and a job write, to show the IAM
// condition lets the first through and refuses the second. Everything else answers 501.
import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';

const ddb = new DynamoDBClient({});

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event) => {
  const route = event.rawPath;
  const requestId = event.requestContext?.requestId;

  if (route === '/v1/assist/proto/keys') {
    const outcome = {};
    for (const pk of ['WEATHER#proto', 'JOB#proto']) {
      try {
        await ddb.send(new PutItemCommand({
          TableName: process.env.TABLE_NAME,
          Item: { PK: { S: pk }, SK: { S: 'LATEST' } },
        }));
        outcome[pk] = 'written';
      } catch (err) {
        outcome[pk] = err.name;
      }
    }
    process.stdout.write(JSON.stringify({ event: 'proto.key_check', requestId, stage: process.env.STAGE, outcome }) + '\n');
    return json(200, outcome);
  }

  process.stdout.write(JSON.stringify({ event: 'http.request', requestId, stage: process.env.STAGE, route, status: 501 }) + '\n');
  return json(501, {
    error: { code: 'NOT_IMPLEMENTED', message: 'assist: not implemented', requestId },
  });
};
