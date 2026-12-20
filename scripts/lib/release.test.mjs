import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assetPath, jobVerdict, parseWebArgs, releaseId } from './release.mjs';

const SHA = '0123456789abcdef0123456789abcdef01234567';

// -------------------------------------------------------------- parseWebArgs

test('parseWebArgs reads the stage alone, and leaves --dir and --confirm-prod off', () => {
  assert.deepEqual(parseWebArgs(['--stage', 'dev-x']), { stage: 'dev-x', dir: undefined, confirmProd: false });
});

test('parseWebArgs reads --dir and --confirm-prod in any order', () => {
  assert.deepEqual(parseWebArgs(['--dir', 'scripts/fixtures/placeholder', '--stage', 'dev-x']), {
    stage: 'dev-x', dir: 'scripts/fixtures/placeholder', confirmProd: false,
  });
  assert.deepEqual(parseWebArgs(['--confirm-prod', '--stage', 'prod']), { stage: 'prod', dir: undefined, confirmProd: true });
});

test('parseWebArgs throws on a missing stage, a bad stage, a missing value and a repeat', () => {
  assert.throws(() => parseWebArgs([]), /--stage is missing/);
  assert.throws(() => parseWebArgs(['--stage', 'production']), /stage/);
  assert.throws(() => parseWebArgs(['--stage']), /--stage needs a value/);
  assert.throws(() => parseWebArgs(['--stage', 'dev-x', '--dir']), /--dir needs a value/);
  assert.throws(() => parseWebArgs(['--stage', 'dev-x', '--dir', '--confirm-prod']), /--dir needs a value/);
  assert.throws(() => parseWebArgs(['--stage', 'dev-x', '--stage', 'dev-y']), /more than once/);
  assert.throws(() => parseWebArgs(['--stage', 'dev-x', '--dir', 'a', '--dir', 'b']), /more than once/);
});

test('parseWebArgs throws on an argument that it does not know, so a mistyped --confirm-prod never passes', () => {
  for (const arg of ['--confirm-prd', '--confirmprod', 'prod', '--check']) {
    assert.throws(() => parseWebArgs(['--stage', 'prod', arg]), /not one that deploy-web\.mjs knows/, arg);
  }
});

test('parseWebArgs does not know --signup, because a web deploy sets no sign-up mode', () => {
  assert.throws(() => parseWebArgs(['--stage', 'dev-x', '--signup', 'open']), /not one that deploy-web\.mjs knows/);
});

// ----------------------------------------------------------------- releaseId

test('releaseId is twelve characters of the commit, a dash and six characters from a to z and 0 to 9', () => {
  const id = releaseId(SHA, Buffer.from([0, 9, 10, 35, 36, 255]));
  assert.equal(id, '0123456789ab-09az03');
  assert.match(releaseId(SHA, Buffer.from([200, 201, 202, 203, 204, 205])), /^0123456789ab-[a-z0-9]{6}$/);
});

test('releaseId gives two ids for one commit when the random bytes differ', () => {
  assert.notEqual(releaseId(SHA, Buffer.from([1, 2, 3, 4, 5, 6])), releaseId(SHA, Buffer.from([1, 2, 3, 4, 5, 7])));
});

test('releaseId refuses a commit that is not forty hex characters, and random bytes that are not six', () => {
  assert.throws(() => releaseId('0123456', Buffer.alloc(6)), /commit/);
  assert.throws(() => releaseId(`${SHA}-dirty`, Buffer.alloc(6)), /commit/);
  assert.throws(() => releaseId(undefined, Buffer.alloc(6)), /commit/);
  assert.throws(() => releaseId(SHA, Buffer.alloc(5)), /six/);
  assert.throws(() => releaseId(SHA, undefined), /six/);
});

// ---------------------------------------------------------------- jobVerdict

test('jobVerdict: SUCCEED is done', () => {
  assert.equal(jobVerdict('SUCCEED'), 'done');
});

test('jobVerdict waits on each status of a job that has not ended', () => {
  for (const status of ['CREATED', 'PENDING', 'PROVISIONING', 'RUNNING', 'CANCELLING']) {
    assert.equal(jobVerdict(status), 'wait', status);
  }
});

test('jobVerdict fails every other status, also one that it does not know or cannot read', () => {
  for (const status of ['FAILED', 'CANCELLED', 'SUCCEEDED', 'succeed', '', undefined, null, 7]) {
    assert.equal(jobVerdict(status), 'failed', String(status));
  }
});

// ----------------------------------------------------------------- assetPath

test('assetPath gives the path of a reference from the site root, without query and fragment', () => {
  assert.equal(assetPath('/assets/index-a1.js'), 'assets/index-a1.js');
  assert.equal(assetPath('app.css'), 'app.css');
  assert.equal(assetPath('./nested/app.js?v=2#top'), 'nested/app.js');
  assert.equal(assetPath('/a%20b.js'), 'a b.js');
});

test('assetPath never leaves the site root', () => {
  assert.equal(assetPath('../../secret.js'), 'secret.js');
  assert.equal(assetPath('/a/../../b.css'), 'b.css');
});
