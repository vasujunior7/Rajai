import { ulid } from 'ulid';
import { describe, expect, it } from 'vitest';
import { createHandler } from '../../src/app';
import { liveDeps } from '../../src/deps';
import { buildRoutes } from '../../src/routes';
import { DynamoStore } from '../../src/store/dynamo';
import { aPostedJobIsReadByASecondPerson, type Send } from '../jobs-flow';
import { apiEvent, type TestUser } from '../unit/event';

describe('the job routes on the DynamoDB store', () => {
  it('give a job that one person posts to a second person of the board, by key, through the feed and through "mine"', async () => {
    // A board that is new for this run and that no person is on. Its two people exist only here.
    const board = `${ulid().toLowerCase()}.itest`;
    const person = (name: string): TestUser => ({ sub: `user-${ulid()}`, email: `${name.toLowerCase()}@${board}`, name });
    const store = new DynamoStore(process.env.TABLE_NAME ?? '');
    const lines: string[] = [];
    const handler = createHandler(
      { stage: 'itest', boards: { listed: [], smokeDomain: board }, write: (line) => lines.push(line) },
      buildRoutes(liveDeps(store)),
    );
    const send: Send = async (who, method, path, opts = {}) => {
      const res = await handler(apiEvent(method, path, { user: who, ...opts }));
      return { status: res.statusCode, body: JSON.parse(res.body) as unknown };
    };

    await aPostedJobIsReadByASecondPerson({
      send,
      store,
      poster: person('Asha'),
      reader: person('Bala'),
      board,
      now: new Date(),
    });

    expect(lines.join('\n')).not.toMatch(/"lat"|"lon"|28\.61|77\.2|Room 214|parlour|Asha|Bala/);
  });
});
