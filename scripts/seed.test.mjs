import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Stop } from './lib/proc.mjs';
import { problemOf, stageOf } from './seed.mjs';

const linesOf = (work) => {
  try {
    work();
  } catch (error) {
    assert.ok(error instanceof Stop);
    return error.lines;
  }
  return assert.fail('expected a stop');
};

test('stageOf reads the stage from --stage', () => {
  assert.equal(stageOf(['--stage', 'dev-a4'], 'seed.mjs'), 'dev-a4');
  assert.equal(stageOf(['--stage', 'prod'], 'smoke.mjs'), 'prod');
});

test('stageOf stops with the usage of the script that was run', () => {
  for (const argv of [[], ['--stage'], ['dev-a4'], ['--stage', 'dev-a4', 'more'], ['--stag', 'dev-a4']]) {
    assert.deepEqual(linesOf(() => stageOf(argv, 'smoke.mjs')), ['usage: node scripts/smoke.mjs --stage <stage>']);
  }
});

test('stageOf stops on a wrong stage and does not repeat what was typed', () => {
  for (const typed of ['hunter2', 'someone@college.example', 'dev-', 'PROD', 'dev-abcdefghijklm']) {
    const lines = linesOf(() => stageOf(['--stage', typed], 'seed.mjs'));
    assert.deepEqual(lines, ['the stage must be prod or dev-<name>, where <name> is 1 to 12 lower-case letters and digits']);
  }
});

test('problemOf gives the text of a stop and only the kind of any other error', () => {
  assert.equal(problemOf(new Stop('the stack of stage dev-a4 does not exist')), 'the stack of stage dev-a4 does not exist');
  assert.equal(problemOf(new Stop(['one line', 'and one more'])), 'one line and one more');
  assert.equal(problemOf(new Error('the password hunter2 was refused')), 'Error');
  const refused = Object.assign(new Error('no user someone@college.example'), { name: 'NotAuthorizedException' });
  assert.equal(problemOf(refused), 'NotAuthorizedException');
  const named = Object.assign(new Error('x'), { name: 'someone@college.example' });
  assert.equal(problemOf(named), 'UnlistedError');
  assert.equal(problemOf(undefined), 'UnlistedError');
  assert.equal(problemOf('hunter2'), 'UnlistedError');
});
