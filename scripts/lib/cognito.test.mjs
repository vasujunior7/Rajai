import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ownUsers } from './cognito.mjs';

const named = (name) => Object.assign(new Error('fixture'), { name });

function tracker() {
  const removed = [];
  return { removed, own: ownUsers(async (email) => removed.push(email)) };
}

test('ownUsers removes a user that its own call made, after the work passed and after it threw', async () => {
  const { removed, own } = tracker();
  const outcome = await own.thenRemove('a@example.org', async () => {
    assert.equal(await own.make('a@example.org', async () => 'answer'), 'answer');
    return 'outcome';
  });
  assert.equal(outcome, 'outcome');
  assert.deepEqual(removed, ['a@example.org']);

  await assert.rejects(
    own.thenRemove('b@example.org', async () => {
      await own.make('b@example.org', async () => null);
      throw named('LaterStep');
    }),
    { name: 'LaterStep' },
  );
  assert.deepEqual(removed, ['a@example.org', 'b@example.org']);
});

test('ownUsers leaves a user alone when the call that would make it threw', async () => {
  for (const name of ['UsernameExistsException', 'UserLambdaValidationException', 'AwsCliError']) {
    const { removed, own } = tracker();
    await assert.rejects(
      own.thenRemove('a@example.org', () => own.make('a@example.org', async () => { throw named(name); })),
      { name },
    );
    assert.deepEqual(removed, [], name);
  }
});

test('ownUsers leaves an address alone that no call made, and one that another address made', async () => {
  const { removed, own } = tracker();
  await own.make('made@example.org', async () => null);
  assert.equal(await own.thenRemove('other@example.org', async () => 'outcome'), 'outcome');
  assert.deepEqual(removed, []);
});

test('ownUsers removes a user once', async () => {
  const { removed, own } = tracker();
  await own.thenRemove('a@example.org', () => own.make('a@example.org', async () => null));
  await own.thenRemove('a@example.org', async () => null);
  assert.deepEqual(removed, ['a@example.org']);
});
