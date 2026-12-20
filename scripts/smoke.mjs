#!/usr/bin/env node
// Says whether the deployed stack of a stage works from end to end. It runs
// the ten steps of section 5.10 of docs/PLAN.md as the eleven smoke users, and
// prints PASS or FAIL per step, one PERF line and
// `SUMMARY <n> of 10 passed build=<sha> stage=<stage>`. It exits with the
// number of failed steps. The PERF line does not count as a step.
//
//   node scripts/smoke.mjs --stage <stage>
//
// One run per stack at a time, because each run sets new passwords for the
// smoke users. The users post on the board of the smoke domain, so no job of
// a run reaches a real person's feed.
//
// lib/smoke-steps.mjs holds the steps and lib/verdicts.mjs their pass rules.
// This file reads the stack, signs the users in and sends the requests. A
// token and a password stay in memory and never reach a line. A line holds
// fixed texts, counts, the kind of an error and a commit hash, and never the
// text of an error or a value that the API or the AWS CLI chose.

import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveProfile } from './lib/aws.mjs';
import { signIn } from './lib/cognito.mjs';
import { Stop } from './lib/proc.mjs';
import { runSteps, STEPS } from './lib/smoke-steps.mjs';
import { stack } from './lib/stack.mjs';
import { commitHash, errorName, percentile } from './lib/util.mjs';
import { tally } from './lib/verdicts.mjs';
import { ensureUsers, problemOf, stageOf } from './seed.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTTP_TIMEOUT_MS = 15_000;
const PERF_CALLS = 20;
const PERF_LIMIT_MS = 1500;

const print = (line) => process.stdout.write(`${line}\n`);

// The commit of this checkout, or `unknown` where git cannot tell.
function localCommit() {
  return new Promise((resolve) => {
    execFile('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8', windowsHide: true }, (error, stdout) => {
      resolve(commitHash(error ? undefined : stdout.trim()));
    });
  });
}

async function main() {
  const stage = stageOf(process.argv.slice(2), 'smoke.mjs');

  const { region } = await resolveProfile();
  const deployed = await stack(stage);
  if (deployed === undefined) throw new Stop(`the stack of stage ${stage} does not exist`);
  const { ApiUrl: apiUrl, UserPoolId: poolId, UserPoolClientId: clientId } = deployed.outputs;
  if (!apiUrl || !poolId || !clientId) throw new Stop('the stack lacks one of ApiUrl, UserPoolId and UserPoolClientId');

  // A stack parameter is a text that someone typed, so it goes out only when
  // it has the form of a commit hash.
  const build = commitHash(deployed.params.BuildSha);
  const commit = await localCommit();
  print(`smoke stage=${stage} region=${region} build=${build} commit=${commit}`);
  if (build === 'unknown' || build !== commit) print('WARN the stack was not built from the local commit, so this run judges that build and not this checkout');

  // Each of the eleven is { idToken, accessToken, sub }.
  let people;
  let signInProblem;
  const signInStarted = Date.now();
  try {
    const { users, created } = await ensureUsers(stage);
    const [poster, ...runners] = await Promise.all(users.map((user) => signIn(poolId, clientId, user.email)));
    people = { poster, runners };
    print(`smoke users=${users.length} created=${created} signedIn=${users.length} ms=${Date.now() - signInStarted}`);
  } catch (error) {
    signInProblem = `the sign-in gave no tokens (${errorName(error)})`;
    print(`WARN ${signInProblem}`);
    if (error?.name === 'NotAuthorizedException') {
      print('WARN another smoke run reset a password during this sign-in. Run again, one run per stack at a time');
    }
  }

  // Sends one request and never rejects. The status 0 means that no answer came.
  const call = async (route, { as, method = 'GET', body } = {}) => {
    const headers = {};
    if (as !== undefined) headers.authorization = `Bearer ${as.idToken}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const started = performance.now();
    try {
      const res = await fetch(`${apiUrl}${route}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      const text = await res.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      return { status: res.status, body: parsed, ms: performance.now() - started };
    } catch {
      return { status: 0, body: undefined, ms: performance.now() - started };
    }
  };

  const passed = await runSteps({ call, people, signInProblem, stage, print });

  if (people === undefined) {
    print(`PERF GET /v1/jobs n=0 of ${PERF_CALLS} box=fail, because ${signInProblem}`);
  } else {
    const times = [];
    const others = [];
    for (let i = 0; i < PERF_CALLS; i += 1) {
      const res = await call('/v1/jobs', { as: people.runners[0] });
      if (res.status === 200) times.push(Math.round(res.ms));
      else others.push(res);
    }
    if (others.length > 0) {
      print(`PERF GET /v1/jobs n=${times.length} of ${PERF_CALLS} status=200 others=[${tally(others)}] box=fail`);
    } else {
      const p95 = percentile(times, 95);
      print(
        `PERF GET /v1/jobs n=${PERF_CALLS} status=200 p50=${percentile(times, 50)} p95=${p95} max=${Math.max(...times)} ms limit=${PERF_LIMIT_MS} box=${p95 <= PERF_LIMIT_MS ? 'pass' : 'fail'}`,
      );
    }
  }

  print(`SUMMARY ${passed} of ${STEPS} passed build=${build} stage=${stage}`);
  return STEPS - passed;
}

main().then(
  (failures) => process.exit(failures),
  (error) => {
    print(`FAIL 00 the smoke run could not start: ${problemOf(error)}`);
    print(`SUMMARY 0 of ${STEPS} passed`);
    process.exit(STEPS);
  },
);
