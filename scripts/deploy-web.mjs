#!/usr/bin/env node
// Publishes the web app to the Amplify app of one stage and proves that the
// origin serves that release.
//
//   node scripts/deploy-web.mjs --stage <stage> [--dir <folder>] [--confirm-prod]
//
// It prints one line per step, as
// `deploy-web step=<name> stage=<stage> release=<id> ms=<n> exit=<code>`, and
// only fields that it names. It never prints the upload URL, which is signed.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { accountLastFour, aws, resolveProfile } from './lib/aws.mjs';
import { parseStage, prodGuard, stackName } from './lib/guards.mjs';
import { git, npm, REPO_ROOT, Stop } from './lib/proc.mjs';
import { proveAsset, proveIndex, proveMarker } from './lib/proof.mjs';
import { BRANCH, jobVerdict, parseWebArgs, releaseId } from './lib/release.mjs';
import { stack } from './lib/stack.mjs';
import { mask } from './lib/util.mjs';

const USAGE = 'usage: node scripts/deploy-web.mjs --stage <stage> [--dir <folder>] [--confirm-prod]';

const NEEDED_OUTPUTS = ['WebUrl', 'WebAppId', 'ApiUrl', 'UserPoolId', 'UserPoolClientId'];

const JOB_POLL_MS = 3_000;
const JOB_GIVE_UP_MS = 3 * 60_000;

const print = (line) => process.stdout.write(`${line}\n`);

// What every step line carries. The release id exists before the first step.
const current = { step: 'start', stage: '-', release: '-' };

async function step(name, work) {
  current.step = name;
  const started = Date.now();
  const line = (exit) =>
    print(`deploy-web step=${name} stage=${current.stage} release=${current.release} ms=${Date.now() - started} exit=${exit}`);
  try {
    const result = await work();
    line(0);
    return result;
  } catch (error) {
    line(1);
    throw error;
  }
}

// Builds web/ against the stack of the stage and returns the folder to publish.
async function buildWeb({ prod, outputs, region }) {
  const web = path.join(REPO_ROOT, 'web');
  if (!existsSync(path.join(web, 'package.json'))) {
    throw new Stop('web/ has no package.json. On a dev stage, publish a folder with --dir, such as scripts/fixtures/placeholder');
  }
  // A release must not ship a file that an earlier build left behind.
  if (prod) {
    for (const name of ['node_modules', 'dist']) rmSync(path.join(web, name), { recursive: true, force: true });
  }
  const env = {
    VITE_API_URL: outputs.ApiUrl,
    VITE_USER_POOL_ID: outputs.UserPoolId,
    VITE_USER_POOL_CLIENT_ID: outputs.UserPoolClientId,
    VITE_REGION: region,
  };
  await npm(['ci', '--no-audit', '--no-fund'], web, env);
  await npm(['run', 'build'], web, env);
  return path.join(web, 'dist');
}

async function waitForJob(appId, jobId) {
  const started = Date.now();
  for (;;) {
    const answer = await aws(['amplify', 'get-job', '--app-id', appId, '--branch-name', BRANCH, '--job-id', jobId]);
    const status = answer?.job?.summary?.status;
    const verdict = jobVerdict(status);
    if (verdict === 'done') return;
    if (verdict === 'failed') throw new Stop(`the Amplify job ${jobId} ended as ${mask(status)}`);
    if (Date.now() - started > JOB_GIVE_UP_MS) throw new Stop(`the Amplify job ${jobId} is still ${status} after 3 minutes`);
    await sleep(JOB_POLL_MS);
  }
}

async function main() {
  let options;
  try {
    options = parseWebArgs(process.argv.slice(2));
  } catch (error) {
    throw new Stop([error.message, USAGE]);
  }
  const { stage, prod } = parseStage(options.stage);
  const head = await git(['rev-parse', 'HEAD']);
  const release = releaseId(head, randomBytes(6));
  current.stage = stage;
  current.release = release;

  // A clean release checkout has no scripts/node_modules, and lib/zip.mjs
  // imports fflate. So the module loads only after this install.
  const { referencedAssets, zipDir } = await step('install', async () => {
    await npm(['ci', '--no-audit', '--no-fund'], path.join(REPO_ROOT, 'scripts'));
    return import('./lib/zip.mjs');
  });

  const { profile, region } = await step('profile', () => resolveProfile());

  const dirty = await step('header', async () => {
    const account = await accountLastFour();
    const isDirty = (await git(['status', '--porcelain'])) !== '';
    print(
      `deploy-web stage=${stage} stack=${stackName(stage)} profile=${profile} region=${region} account=********${account} commit=${head.slice(0, 12)}${isDirty ? '-dirty' : ''}`,
    );
    return isDirty;
  });

  await step('rules', async () => {
    let originMain;
    if (prod) {
      await git(['fetch', '--quiet', 'origin', 'main']);
      originMain = await git(['rev-parse', 'origin/main']);
    }
    const reasons = prodGuard({
      stage,
      confirmProd: options.confirmProd,
      dirty,
      head,
      originMain,
      flags: { dir: options.dir },
      deploysStack: false,
    });
    if (reasons.length > 0) throw new Stop(reasons.map((reason) => `REFUSED prod: ${reason}`));
  });

  const outputs = await step('stack', async () => {
    const found = await stack(stage);
    if (found === undefined) throw new Stop(`the stack of stage ${stage} does not exist. Run scripts/deploy.mjs first`);
    const missing = NEEDED_OUTPUTS.filter((key) => !found.outputs[key]);
    if (missing.length > 0) {
      throw new Stop(`the stack has no ${missing.join(', ')}. Deploy the template of this commit with scripts/deploy.mjs first`);
    }
    return found.outputs;
  });
  const { WebUrl: webUrl, WebAppId: appId } = outputs;

  const source =
    options.dir === undefined
      ? await step('build', () => buildWeb({ prod, outputs, region }))
      : path.resolve(REPO_ROOT, options.dir);
  const indexFile = path.join(source, 'index.html');
  if (!existsSync(indexFile)) throw new Stop(`${path.relative(REPO_ROOT, source) || '.'} holds no index.html`);

  const zip = await step('zip', async () => {
    const bytes = zipDir(source, { [`release-${release}.txt`]: Buffer.from(release) });
    print(`deploy-web zip source=${mask(path.relative(REPO_ROOT, source))} bytes=${bytes.length}`);
    return bytes;
  });

  const { jobId, uploadUrl } = await step('create-deployment', async () => {
    const created = await aws(['amplify', 'create-deployment', '--app-id', appId, '--branch-name', BRANCH]);
    const id = String(created?.jobId ?? '');
    const url = String(created?.zipUploadUrl ?? '');
    if (!/^\d+$/.test(id) || !url.startsWith('https://')) throw new Stop('Amplify answered without a job id or an upload URL');
    print(`deploy-web job=${id}`);
    return { jobId: id, uploadUrl: url };
  });

  await step('upload', async () => {
    const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/zip' }, body: zip });
    if (!res.ok) throw new Stop(`the upload of the zip answered ${res.status}`);
  });

  await step('start-deployment', () =>
    aws(['amplify', 'start-deployment', '--app-id', appId, '--branch-name', BRANCH, '--job-id', jobId]));

  await step('job', () => waitForJob(appId, jobId));

  await step('proof-marker', () => proveMarker(webUrl, release));
  await step('proof-index', () => proveIndex(webUrl, source));
  for (const reference of referencedAssets(readFileSync(indexFile, 'utf8'))) {
    await step('proof-asset', async () => {
      const sha256 = await proveAsset(webUrl, source, reference);
      print(`deploy-web asset=${mask(reference)} sha256=${sha256.slice(0, 12)}`);
    });
  }

  print(webUrl);
  print(`RELEASE ${release} live`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    if (error instanceof Stop) {
      for (const line of error.lines) print(line);
    } else {
      print(`deploy-web failed step=${current.step} error=${mask(error?.name ?? 'Error')} message=${mask(error?.message ?? '')}`);
    }
    process.exit(1);
  },
);
