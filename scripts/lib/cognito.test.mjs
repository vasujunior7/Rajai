import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ownUsers } from './cognito.mjs';

const named = (name) => Object.assign(new Error('fixture'), { name });
// What the pool answers: sign-up gives UserSub, admin-create-user gives User.Username.
const signedUp = (id) => async () => ({ UserConfirmed: true, UserSub: id });
const adminCreated = (id) => async () => ({ User: { Username: id } });

function tracker() {
  const removed = [];
  const reported = [];
  const own = ownUsers(async (id) => removed.push(id), (error) => reported.push(error.name));
  return { removed, reported, own };
}

test('ownUsers removes a user that its own call made, after the work passed and after it threw', async () => {
  const { removed, own } = tracker();
  const outcome = await own.thenRemove('a@example.org', async () => {
    assert.deepEqual(await own.make('a@example.org', signedUp('id-a')), { UserConfirmed: true, UserSub: 'id-a' });
    return 'outcome';
  });
  assert.equal(outcome, 'outcome');
  assert.deepEqual(removed, ['id-a']);

  await assert.rejects(
    own.thenRemove('b@example.org', async () => {
      await own.make('b@example.org', adminCreated('id-b'));
      throw named('LaterStep');
    }),
    { name: 'LaterStep' },
  );
  assert.deepEqual(removed, ['id-a', 'id-b']);
});

test('ownUsers removes by the id that the pool gave, and never by the address', async () => {
  const { removed, own } = tracker();
  await own.thenRemove('a@example.org', () => own.make('a@example.org', signedUp('id-a')));
  await own.thenRemove('b@example.org', () => own.make('b@example.org', adminCreated('id-b')));
  assert.deepEqual(removed, ['id-a', 'id-b']);
  assert.equal(removed.some((id) => id.includes('@')), false);
});

test('ownUsers removes nothing when the pool gave no id, and the call fails with UserIdMissing', async () => {
  for (const answer of [{ UserConfirmed: true }, { User: {} }, { UserSub: '' }, { UserSub: 7 }, null, 'answer']) {
    const { removed, own } = tracker();
    await assert.rejects(
      own.thenRemove('a@example.org', async () => {
        await own.make('a@example.org', async () => answer);
        return 'outcome';
      }),
      { name: 'UserIdMissing' },
      JSON.stringify(answer),
    );
    assert.deepEqual(removed, [], JSON.stringify(answer));
  }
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
  await own.make('made@example.org', signedUp('id-made'));
  assert.equal(await own.thenRemove('other@example.org', async () => 'outcome'), 'outcome');
  assert.deepEqual(removed, []);
});

test('ownUsers removes a user once', async () => {
  const { removed, own } = tracker();
  await own.thenRemove('a@example.org', () => own.make('a@example.org', signedUp('id-a')));
  await own.thenRemove('a@example.org', async () => null);
  await own.removeRest();
  assert.deepEqual(removed, ['id-a']);
});

test('ownUsers shows the error of the work when the removal fails too, and reports the removal', async () => {
  const reported = [];
  const own = ownUsers(async () => { throw named('RemovalError'); }, (error) => reported.push(error.name));
  await assert.rejects(
    own.thenRemove('a@example.org', async () => {
      await own.make('a@example.org', signedUp('id-a'));
      throw named('FirstReadError');
    }),
    { name: 'FirstReadError' },
  );
  assert.deepEqual(reported, ['RemovalError']);
});

test('ownUsers throws the error of a removal that fails after the work passed', async () => {
  const reported = [];
  const own = ownUsers(async () => { throw named('RemovalError'); }, (error) => reported.push(error.name));
  await assert.rejects(
    own.thenRemove('a@example.org', () => own.make('a@example.org', signedUp('id-a'))),
    { name: 'RemovalError' },
  );
  assert.deepEqual(reported, []);
});

test('removeRest removes every user that is left, and goes on after one removal failed', async () => {
  const removed = [];
  const own = ownUsers(async (id) => {
    if (id === 'id-a') throw named('RemovalError');
    removed.push(id);
  }, () => {});
  await own.make('a@example.org', signedUp('id-a'));
  await own.make('b@example.org', adminCreated('id-b'));
  await own.thenRemove('c@example.org', () => own.make('c@example.org', signedUp('id-c')));
  await assert.rejects(own.removeRest(), { name: 'RemovalError' });
  assert.deepEqual(removed, ['id-c', 'id-b']);
  await own.removeRest();
  assert.deepEqual(removed, ['id-c', 'id-b']);
});

test('two runs on one pool remove only their own users', async () => {
  const pool = new Map();
  const run = () => ownUsers(async (id) => { pool.delete(id); }, () => {});
  const create = (id) => async () => {
    pool.set(id, true);
    return { User: { Username: id } };
  };
  const a = run();
  const b = run();
  await a.make('probe-user-1@example.org', create('id-a'));
  await b.make('probe-user-2@example.org', create('id-b'));
  await b.removeRest();
  assert.deepEqual([...pool.keys()], ['id-a']);
  await a.removeRest();
  assert.deepEqual([...pool.keys()], []);
});
