import assert from 'node:assert/strict';
import { test } from 'node:test';

import { commitHash, decodeJwtPayload, errorName, mask, percentile, withCleanup, wrongCode } from './util.mjs';

const oneToTwenty = Array.from({ length: 20 }, (_, i) => i + 1);
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

test('percentile uses the nearest rank', () => {
  assert.equal(percentile(oneToTwenty, 95), 19);
  assert.equal(percentile(oneToTwenty, 50), 10);
  assert.equal(percentile(oneToTwenty, 100), 20);
  assert.equal(percentile(oneToTwenty, 0), 1);
  assert.equal(percentile([7], 95), 7);
  // 34 percent of three values is rank 1.02, which the nearest rank rounds up to 2.
  assert.equal(percentile([10, 20, 30], 34), 20);
  assert.equal(percentile([10, 20, 30], 33), 10);
});

test('percentile sorts a copy and leaves the input alone', () => {
  const values = [300, 100, 200];
  assert.equal(percentile(values, 50), 200);
  assert.deepEqual(values, [300, 100, 200]);
});

test('percentile refuses an empty list and a p outside 0 to 100', () => {
  assert.throws(() => percentile([], 95), /no values/);
  assert.throws(() => percentile([1], 101), /0 to 100/);
  assert.throws(() => percentile([1], Number.NaN), /0 to 100/);
});

test('decodeJwtPayload reads the claims of a token', () => {
  const claims = { sub: 'abc', token_use: 'id', email: 'r@smoke.oddjobs.test' };
  const token = `${b64url({ alg: 'RS256' })}.${b64url(claims)}.c2ln`;
  assert.deepEqual(decodeJwtPayload(token), claims);
});

test('decodeJwtPayload reads a payload whose base64url form has - and _', () => {
  // "???>>>" encodes to "Pz8_Pj4-", so the payload uses both url-safe characters.
  const claims = { note: '???>>>' };
  const payload = b64url(claims);
  assert.match(payload, /[-_]/);
  assert.deepEqual(decodeJwtPayload(`h.${payload}.s`), claims);
});

test('decodeJwtPayload refuses text that is not a token', () => {
  assert.throws(() => decodeJwtPayload('not-a-token'), /three parts/);
  assert.throws(() => decodeJwtPayload('a.b'), /three parts/);
  assert.throws(() => decodeJwtPayload(`h.${Buffer.from('not json').toString('base64url')}.s`), /payload/);
  assert.throws(() => decodeJwtPayload(`h.${b64url('a string')}.s`), /payload/);
  assert.throws(() => decodeJwtPayload(undefined), /three parts/);
});

test('mask turns an account id into <acct>', () => {
  assert.equal(mask('arn:aws:iam::123456789012:role/x'), 'arn:aws:iam::<acct>:role/x');
  assert.equal(mask('123456789012'), '<acct>');
  // A longer run of digits is masked whole, so no part of an id can show.
  assert.equal(mask('id 1234567890123 end'), 'id <acct> end');
  assert.equal(mask('eleven 12345678901 digits'), 'eleven 12345678901 digits');
});

test('mask turns a JWT into <token>', () => {
  const jwt = `${b64url({ alg: 'RS256' })}.${b64url({ sub: 'abc' })}.c2lnbmF0dXJl`;
  assert.equal(mask(`Bearer ${jwt} was refused`), 'Bearer <token> was refused');
  // A refresh token has five parts.
  assert.equal(mask(`${jwt}.aaaa.bbbb`), '<token>');
});

test('mask turns an email address into <email>', () => {
  assert.equal(mask('user a.student@college.ac.in exists'), 'user <email> exists');
  assert.equal(mask('probe@smoke.oddjobs.test'), '<email>');
});

test('mask removes the query string of a URL', () => {
  assert.equal(
    mask('PUT https://bucket.s3.amazonaws.com/key.zip?X-Amz-Signature=abc&X-Amz-Credential=def failed'),
    'PUT https://bucket.s3.amazonaws.com/key.zip failed',
  );
  assert.equal(mask('see https://example.org/path'), 'see https://example.org/path');
});

test('mask applies every rule in one text', () => {
  const jwt = `${b64url({ alg: 'RS256' })}.${b64url({ sub: 'abc' })}.c2ln`;
  assert.equal(
    mask(`role arn:aws:iam::123456789012:role/r, user x@example.org, token ${jwt}, url https://a.example/b?c=d`),
    'role arn:aws:iam::<acct>:role/r, user <email>, token <token>, url https://a.example/b',
  );
});

test('mask leaves ordinary text alone and reads a non-string as text', () => {
  assert.equal(mask('deploy step=guard changes=3 protected=0'), 'deploy step=guard changes=3 protected=0');
  assert.equal(mask(undefined), '');
  assert.equal(mask(42), '42');
});

const named = (name) => Object.assign(new Error('fixture'), { name });

test('withCleanup returns what the work returned, after the cleanup ran', async () => {
  const order = [];
  const value = await withCleanup(async () => order.push('work'), async () => order.push('cleanup'), () => order.push('report'));
  assert.equal(value, 1);
  assert.deepEqual(order, ['work', 'cleanup']);
});

test('withCleanup throws the error of the work, also when the cleanup throws after it', async () => {
  const reported = [];
  const failing = () => withCleanup(async () => { throw named('First'); }, async () => { throw named('Cleanup'); }, (error) => reported.push(error.name));
  await assert.rejects(failing(), { name: 'First' });
  assert.deepEqual(reported, ['Cleanup']);

  let cleaned = false;
  await assert.rejects(withCleanup(async () => { throw named('First'); }, async () => { cleaned = true; }, () => reported.push('never')), { name: 'First' });
  assert.equal(cleaned, true);
  assert.deepEqual(reported, ['Cleanup']);
});

test('withCleanup throws the error of the cleanup when the work passed', async () => {
  const reported = [];
  await assert.rejects(withCleanup(async () => 0, async () => { throw named('Cleanup'); }, (error) => reported.push(error.name)), { name: 'Cleanup' });
  assert.deepEqual(reported, []);
});

test('wrongCode gives the next code, and 0000 after 9999', () => {
  assert.equal(wrongCode('0000'), '0001');
  assert.equal(wrongCode('0041'), '0042');
  assert.equal(wrongCode('9999'), '0000');
});

test('wrongCode never gives the code that it was given', () => {
  for (const code of ['0000', '0009', '0999', '4821', '9998', '9999']) {
    assert.notEqual(wrongCode(code), code);
    assert.match(wrongCode(code), /^\d{4}$/);
  }
});

test('wrongCode refuses a text that is not four digits', () => {
  for (const code of ['482', '48211', '48a1', '', ' 482', 4821, undefined]) {
    assert.throws(() => wrongCode(code), /four digits/, String(code));
  }
});

test('errorName gives a name that the scripts know', () => {
  assert.equal(errorName(new TypeError('x')), 'TypeError');
  assert.equal(errorName(Object.assign(new Error('x'), { name: 'NotAuthorizedException' })), 'NotAuthorizedException');
  assert.equal(errorName(Object.assign(new Error('x'), { name: 'SignInFailed' })), 'SignInFailed');
});

test('errorName never gives a name that could be any text, and never a message', () => {
  const secret = 'pw1abababab someone@college.example 4821';
  assert.equal(errorName(Object.assign(new Error(secret), { name: secret })), 'UnlistedError');
  assert.equal(errorName(new Error(secret)), 'Error');
  assert.equal(errorName({ name: 'LocalFailure', message: secret }), 'UnlistedError');
  assert.equal(errorName(secret), 'UnlistedError');
  assert.equal(errorName(undefined), 'UnlistedError');
});

test('commitHash gives a text that has the form of a commit hash, and unknown for any other', () => {
  assert.equal(commitHash('58ac76b'), '58ac76b');
  assert.equal(commitHash('2f1afe2ca8e831c342d2f37ccfd2b83b778c7651'), '2f1afe2ca8e831c342d2f37ccfd2b83b778c7651');
  for (const other of ['someone@college.example', 'Room 214', '4821', '2F1AFE2', '2f1afe2ca8e831c342d2f37ccfd2b83b778c7651a', '', undefined, 7]) {
    assert.equal(commitHash(other), 'unknown');
  }
});
