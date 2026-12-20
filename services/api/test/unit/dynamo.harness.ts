import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  TransactionCanceledException,
  TransactionConflictException,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { DynamoStore } from '../../src/store/dynamo';

type Answer = Record<string, unknown> | Error;

/** A store on a client that answers each `send` with the next of `answers` and keeps what was sent. */
export function storeOn(answers: Answer[]) {
  const sent: Array<{ command: string; input: Record<string, unknown> }> = [];
  const lines: Array<Record<string, unknown>> = [];
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  Object.assign(client, {
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ command: command.constructor.name, input: command.input });
      const answer = answers.shift() ?? {};
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  const store = new DynamoStore('table-1', {
    client,
    log: (event, fields) => lines.push({ event, ...fields }),
  });
  return { store, sent, lines };
}

export const conditionFailed = () => new ConditionalCheckFailedException({ message: 'The conditional request failed', $metadata: {} });
export const busy = () => new TransactionConflictException({ message: 'Transaction is ongoing for the item', $metadata: {} });
export const cancelled = (...codes: string[]) =>
  new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });
