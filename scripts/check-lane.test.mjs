import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkLane } from './check-lane.mjs';

const cases = [
  { branch: 'lane-a/x', path: 'infra/template.yaml', ok: true, lane: 'lane-a' },
  { branch: 'lane-c/x', path: 'services/api/x.txt', ok: false, lane: 'lane-c', reason: /lane-b/ },
  { branch: 'feature/x', path: 'web/a.ts', ok: false, lane: null, reason: /branch prefix is unknown/ },
  { branch: 'lane-d/x', path: 'README.md', ok: true, lane: 'lane-d' },
  { branch: 'lane-d/x', path: 'infra/README.md', ok: false, lane: 'lane-d', reason: /lane-a/ },
  { branch: 'lane-a/x', path: 'package.json', ok: false, lane: 'lane-a', reason: /no lane owns the path/ },
  { branch: 'lane-a/x', path: 'scripts-old/a.mjs', ok: false, lane: 'lane-a', reason: /no lane owns the path/ },
];

for (const c of cases) {
  test(`${c.branch} with ${c.path} is ${c.ok ? 'ok' : 'not ok'}`, () => {
    const result = checkLane(c.branch, [c.path]);

    assert.equal(result.ok, c.ok);
    assert.equal(result.lane, c.lane);
    if (c.ok) {
      assert.deepEqual(result.problems, []);
    } else {
      assert.equal(result.problems.length, 1);
      assert.equal(result.problems[0].path, c.path);
      assert.match(result.problems[0].reason, c.reason);
    }
  });
}
