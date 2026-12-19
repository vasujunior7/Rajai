#!/usr/bin/env node
// Deploys one stage of the stack and proves that the platform behaves.
//
//   node scripts/deploy.mjs --stage <stage> [--check] [--domains a,b] [--lat N] [--lon E]
//     [--param Key=Value] [--stub api|assist] [--ready api,weather,parse]
//     [--template <file in infra/>] [--allow-replace] [--stack-policy] [--confirm-prod]
//
// It prints one line per step, as `deploy step=<name> ms=<n> exit=<code>`, and
// only fields that it names. It never prints what an AWS or SAM command wrote.

import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { aws, resolveProfile, sam } from './lib/aws.mjs';
import {
  buildOverrides,
  parameterDrift,
  parseDeployArgs,
  parseStage,
  prodGuard,
  protectedChanges,
  samePolicy,
  samResult,
  stackAction,
  stackName,
  stubSource,
  templatePath,
  webMode,
} from './lib/guards.mjs';
import { stack, stackEvents, stackResources } from './lib/stack.mjs';
import { mask } from './lib/util.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STACK_POLICY_FILE = path.join(REPO_ROOT, 'infra', 'stack-policy.json');

const SERVICES = [
  { name: 'auth-trigger', logicalId: 'PreSignUpFunction', stub: false },
  { name: 'api', logicalId: 'ApiFunction', stub: true },
  { name: 'assist', logicalId: 'AssistFunction', stub: true },
];

const USAGE =
  'usage: node scripts/deploy.mjs --stage <stage> [--check] [--domains a,b] [--lat N] [--lon E] [--param Key=Value] ' +
  '[--stub api|assist] [--ready api,weather,parse] [--template <file in infra/>] [--allow-replace] [--stack-policy] [--confirm-prod]';

const POLL_MS = 5_000;
const SHOW_EVENTS_AFTER_MS = 5 * 60_000;
const GIVE_UP_AFTER_MS = 15 * 60_000;

const print = (line) => process.stdout.write(`${line}\n`);

// A stop that the script chose. Its lines are already safe to print.
class Stop extends Error {
  constructor(lines) {
    super('stop');
    this.lines = Array.isArray(lines) ? lines : [lines];
  }
}

let currentStep = 'start';

async function step(name, work) {
  currentStep = name;
  const started = Date.now();
  try {
    const result = await work();
    print(`deploy step=${name} ms=${Date.now() - started} exit=0`);
    return result;
  } catch (error) {
    print(`deploy step=${name} ms=${Date.now() - started} exit=1`);
    throw error;
  }
}

// Runs a program with no shell. Resolves with the exit code and the output.
function run(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options },
      (error, stdout, stderr) => {
        resolve({
          code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        });
      },
    );
  });
}

async function git(args) {
  const result = await run('git', args, { cwd: REPO_ROOT });
  if (result.code !== 0) throw new Stop(`git ${args[0]} failed with exit ${result.code}`);
  return result.stdout.trim();
}

// npm is a .cmd file on Windows, and Node starts no .cmd file without a shell.
// So this starts npm's own script with the Node that runs this script.
function npmCommand(args) {
  const nodeDir = path.dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const cli = candidates.find((c) => c && c.endsWith('npm-cli.js') && existsSync(c));
  if (cli) return { file: process.execPath, args: [cli, ...args] };
  if (process.platform === 'win32') {
    // Reached only when npm is not beside node.exe. The arguments are fixed words.
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { file: 'npm', args };
}

function lastLines(text, count) {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '').slice(-count).map((line) => mask(line));
}

async function npm(args, cwd) {
  const command = npmCommand(args);
  const result = await run(command.file, command.args, { cwd });
  if (result.code !== 0) {
    throw new Stop([
      `npm ${args.join(' ')} failed in ${path.relative(REPO_ROOT, cwd)} with exit ${result.code}`,
      ...lastLines(`${result.stdout}\n${result.stderr}`, 12).map((line) => `  ${line}`),
    ]);
  }
}

// Builds a service from an empty dist/, or writes its stub. A deploy that
// reused an old node_modules would miss a dependency that a later pull request
// added to the lockfile.
async function buildService(service, stubbed) {
  const dir = path.join(REPO_ROOT, 'services', service.name);
  const dist = path.join(dir, 'dist');
  rmSync(dist, { recursive: true, force: true });

  if (stubbed) {
    mkdirSync(dist, { recursive: true });
    writeFileSync(path.join(dist, 'index.mjs'), stubSource(service.name));
    writeFileSync(path.join(dist, '.stub'), `${service.name}\n`);
    return 'stub';
  }

  await npm(['ci', '--no-audit', '--no-fund'], dir);
  await npm(['run', 'build'], dir);
  const entries = ['index.js', 'index.mjs'].filter((name) => existsSync(path.join(dist, name)));
  if (entries.length !== 1) {
    throw new Stop(`services/${service.name}/dist must hold exactly one of index.js and index.mjs after the build, and holds ${entries.length}`);
  }
  if (existsSync(path.join(dist, '.stub'))) throw new Stop(`services/${service.name}/dist holds a stub marker after a real build`);
  return entries[0];
}

function samErrors(lines) {
  return lines
    .filter((line) => /^Error:|^\[\[|FAILED/.test(line.trim()))
    .slice(-10)
    .map((line) => `  ${mask(line.trim())}`);
}

function eventLine(label, event) {
  return `${label} ${event.at} ${event.logicalId} ${event.type} ${event.status} reason=${mask(event.reason) || '-'}`;
}

async function applyStackPolicy(stage) {
  const name = stackName(stage);
  await aws(['cloudformation', 'set-stack-policy', '--stack-name', name, '--stack-policy-body', `file://${STACK_POLICY_FILE}`]);
  const answer = await aws(['cloudformation', 'get-stack-policy', '--stack-name', name]);
  if (!samePolicy(readFileSync(STACK_POLICY_FILE, 'utf8'), answer?.StackPolicyBody)) {
    throw new Stop('the stack policy that CloudFormation holds is not the policy of infra/stack-policy.json');
  }
}

async function protectFromDelete(stage) {
  const name = stackName(stage);
  await aws(['cloudformation', 'update-termination-protection', '--stack-name', name, '--enable-termination-protection']);
  const answer = await aws(['cloudformation', 'describe-stacks', '--stack-name', name]);
  if (answer?.Stacks?.[0]?.EnableTerminationProtection !== true) {
    throw new Stop('termination protection is not on after the call that turns it on');
  }
}

// Deletes a dev stack whose create failed. CloudFormation allows nothing else
// on ROLLBACK_COMPLETE.
async function deleteFailedCreate(stage) {
  if (parseStage(stage).prod) throw new Stop('this script never deletes a prod stack');
  await aws(['cloudformation', 'delete-stack', '--stack-name', stackName(stage)]);
  const started = Date.now();
  for (;;) {
    await sleep(POLL_MS);
    const current = await stack(stage);
    if (current === undefined || current.status === 'DELETE_COMPLETE') return;
    if (!current.status.endsWith('_IN_PROGRESS')) throw new Stop(`the delete ended as ${current.status}`);
    if (Date.now() - started > GIVE_UP_AFTER_MS) throw new Stop('the delete is still working after 15 minutes');
  }
}

// Waits for the update that this run started. It reads the events that are
// newer than `lastSeenId`, so a status that an earlier deploy left behind can
// never count as the end of this one.
async function waitForStack(stage, lastSeenId) {
  const name = stackName(stage);
  const started = Date.now();
  let shown = false;
  for (;;) {
    await sleep(POLL_MS);
    const events = await stackEvents(stage);
    const cut = events.findIndex((event) => event.id === lastSeenId);
    if (cut === -1 && lastSeenId !== undefined) {
      throw new Stop('the stack wrote more events than this script reads, so the end of this deploy cannot be told. Read the stack by hand');
    }
    const fresh = cut === -1 ? events : events.slice(0, cut);
    const end = fresh.find(
      (event) =>
        event.type === 'AWS::CloudFormation::Stack' &&
        event.logicalId === name &&
        !event.status.endsWith('_IN_PROGRESS'),
    );
    if (end && (end.status === 'CREATE_COMPLETE' || end.status === 'UPDATE_COMPLETE')) return end.status;
    if (end) {
      const failed = fresh.filter((event) => event.status.endsWith('_FAILED')).reverse().slice(0, 15);
      throw new Stop([
        `the stack ended as ${end.status}`,
        ...failed.map((event) => `FAILED ${event.logicalId} ${event.status} reason=${mask(event.reason) || '-'}`),
      ]);
    }
    const elapsed = Date.now() - started;
    if (elapsed >= GIVE_UP_AFTER_MS) throw new Stop('the stack is still working after 15 minutes. Read its events before the next run');
    if (elapsed >= SHOW_EVENTS_AFTER_MS && !shown) {
      shown = true;
      print('deploy wait=5min, the last ten stack events follow');
      for (const event of events.slice(0, 10)) print(eventLine('EVENT', event));
    }
  }
}

async function readBack(stage, sha) {
  const resources = await stackResources(stage);
  const current = await stack(stage);
  let bad = 0;
  for (const service of SERVICES) {
    const physicalId = resources[service.logicalId]?.physicalId;
    if (!physicalId) {
      print(`deploy readback function=${service.logicalId} missing=true`);
      bad += 1;
      continue;
    }
    const config = await aws(['lambda', 'get-function-configuration', '--function-name', physicalId]);
    const variables = config?.Environment?.Variables ?? {};
    const shaMatches = variables.BUILD_SHA === sha;
    if (!shaMatches) bad += 1;
    let line = `deploy readback function=${service.logicalId} buildSha=${shaMatches ? 'match' : 'MISMATCH'} codeSha256=${config?.CodeSha256 ?? 'unknown'}`;
    if (service.logicalId === 'PreSignUpFunction') {
      const expected = current?.params?.AllowedEmailDomains;
      const domainsMatch = typeof expected === 'string' && variables.ALLOWED_EMAIL_DOMAINS === expected;
      if (!domainsMatch) bad += 1;
      const count = String(variables.ALLOWED_EMAIL_DOMAINS ?? '').split(',').filter((d) => d.trim() !== '').length;
      line += ` allowedEmailDomains=${domainsMatch ? 'match' : 'MISMATCH'} domains=${count}`;
    }
    print(line);
  }
  if (bad > 0) throw new Stop(`${bad} read-back value(s) differ from what this run sent`);
}

function runProbe(stage, web, ready) {
  const args = [path.join(REPO_ROOT, 'scripts', 'probe-platform.mjs'), '--stage', stage, '--web', web];
  if (ready.length > 0) args.push('--ready', ready.join(','));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code ?? 1));
  });
}

async function main() {
  let options;
  try {
    options = parseDeployArgs(process.argv.slice(2));
  } catch (error) {
    throw new Stop([error.message, USAGE]);
  }
  const { stage, prod } = parseStage(options.stage);
  const name = stackName(stage);

  const { profile, region } = await step('profile', () => resolveProfile());

  const { sha, dirty, head } = await step('header', async () => {
    const identity = await aws(['sts', 'get-caller-identity']);
    const account = String(identity?.Account ?? '');
    if (!/^\d{12}$/.test(account)) throw new Stop('the caller identity holds no account');
    const commit = await git(['rev-parse', 'HEAD']);
    const isDirty = (await git(['status', '--porcelain'])) !== '';
    print(
      `deploy stage=${stage} stack=${name} profile=${profile} region=${region} account=********${account.slice(-4)} commit=${commit.slice(0, 12)}${isDirty ? '-dirty' : ''}`,
    );
    return { sha: isDirty ? `${commit}-dirty` : commit, dirty: isDirty, head: commit };
  });

  if (options.check) return 0;

  const planned = SERVICES.map((service) => {
    const hasPackage = existsSync(path.join(REPO_ROOT, 'services', service.name, 'package.json'));
    const stubbed = service.stub && (!hasPackage || options.stub.includes(service.name));
    if (!hasPackage && !stubbed) throw new Stop(`services/${service.name} has no package.json, and no stub exists for it`);
    return { service, stubbed };
  });
  const stubs = planned.filter((p) => p.stubbed).map((p) => p.service.name);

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
      stubs,
      flags: { template: options.template, allowReplace: options.allowReplace, stub: options.stub },
    });
    if (reasons.length > 0) throw new Stop(reasons.map((reason) => `REFUSED prod: ${reason}`));
  });

  const templateFile = templatePath(options.template, REPO_ROOT);
  if (!existsSync(templateFile)) throw new Stop(`the template ${path.relative(REPO_ROOT, templateFile)} does not exist`);

  const { action, before } = await step('stack', async () => {
    const found = await stack(stage);
    const decided = stackAction(found?.status, stage);
    print(`deploy stack status=${found?.status ?? 'none'} action=${decided}`);
    if (decided === 'stop') {
      const lines = [`the stack is ${found.status}, and this script does not act on that status. See infra/README.md`];
      if (found.status !== 'ROLLBACK_COMPLETE' && !found.status.endsWith('_IN_PROGRESS')) {
        for (const event of (await stackEvents(stage)).slice(0, 10)) lines.push(eventLine('EVENT', event));
      }
      throw new Stop(lines);
    }
    return { action: decided, before: found };
  });
  const creating = action !== 'update';

  const overrides = await step('parameters', async () => {
    const built = buildOverrides({
      stage,
      sha,
      flags: { domains: options.domains, lat: options.lat, lon: options.lon },
      params: options.params,
      creating,
    });
    if (built.missing.length > 0) {
      throw new Stop(`a new stack needs --domains, --lat and --lon. Missing: ${built.missing.join(', ')}`);
    }
    return built.overrides;
  });

  for (const { service, stubbed } of planned) {
    await step(`build-${service.name}`, async () => {
      const entry = await buildService(service, stubbed);
      print(`deploy build service=${service.name} entry=${entry}`);
    });
  }

  await step('validate', async () => {
    const result = await sam(['validate', '--lint', '--template-file', templateFile]);
    if (result.code !== 0) throw new Stop([`sam validate --lint failed with exit ${result.code}`, ...samErrors(result.lines)]);
  });

  if (action === 'recreate') await step('delete-failed-create', () => deleteFailedCreate(stage));

  const changeSet = await step('changeset', async () => {
    const result = await sam([
      'deploy',
      '--template-file', templateFile,
      '--stack-name', name,
      '--resolve-s3',
      '--capabilities', 'CAPABILITY_IAM',
      '--no-execute-changeset',
      '--no-fail-on-empty-changeset',
      '--output', 'json',
      '--parameter-overrides', ...overrides,
      '--tags', 'project=oddjobs', `stage=${stage}`,
    ]);
    const parsed = samResult(result.lines);
    if (result.code !== 0 || parsed.status === 'failed') {
      throw new Stop([`sam deploy made no change set, exit ${result.code}`, ...samErrors(result.lines)]);
    }
    print(`deploy changeset status=${parsed.status}`);
    return parsed;
  });

  // The policy goes on before an update of a stack that already exists, and
  // right after a create. Prod always has it. A dev stage takes it on request.
  const wantsPolicy = prod || options.stackPolicy;
  let policySet = false;

  if (changeSet.status === 'changeset_created') {
    const id = changeSet.changeSetId;
    const discard = () => aws(['cloudformation', 'delete-change-set', '--change-set-name', id]);

    await step('guard', async () => {
      const described = await aws(['cloudformation', 'describe-change-set', '--change-set-name', id]);
      const unusable = [];
      if (described?.StackName !== name) unusable.push('it belongs to another stack');
      if (described?.Status !== 'CREATE_COMPLETE') unusable.push(`its status is ${described?.Status}`);
      if (described?.ExecutionStatus !== 'AVAILABLE') unusable.push(`its execution status is ${described?.ExecutionStatus}`);
      if (described?.NextToken) unusable.push('its list of changes is not complete');
      if (!Array.isArray(described?.Changes)) unusable.push('it lists no changes');
      if (unusable.length > 0) {
        await discard();
        throw new Stop(unusable.map((reason) => `REFUSED change set: ${reason}`));
      }

      const found = protectedChanges(described.Changes);
      const drift = parameterDrift(described.Parameters, { Stage: stage, BuildSha: sha });
      print(`deploy step=guard changes=${described.Changes.length} protected=${found.length}`);

      const refusals = drift.map((d) => `REFUSED parameter ${d.key} is not the value that this run sent`);
      const allowed = options.allowReplace && !prod;
      for (const change of found) {
        const line = `${change.logicalId} ${change.type} ${change.action} replacement=${change.replacement}`;
        if (allowed) print(`ALLOWED ${line} (--allow-replace)`);
        else refusals.push(`REFUSED ${line}`);
      }
      if (refusals.length > 0) {
        await discard();
        throw new Stop(refusals);
      }
    });

    if (wantsPolicy && !creating) {
      await step('stack-policy', () => applyStackPolicy(stage));
      policySet = true;
    }

    await step('execute', async () => {
      // SAM made the change set, so the stack exists by now, also on a create.
      const lastSeenId = (await stackEvents(stage, 1))[0]?.id;
      await aws(['cloudformation', 'execute-change-set', '--change-set-name', id]);
      const ended = await waitForStack(stage, lastSeenId);
      print(`deploy stack status=${ended}`);
    });
  }

  if (prod) await step('termination-protection', () => protectFromDelete(stage));
  if (wantsPolicy && !policySet) await step('stack-policy', () => applyStackPolicy(stage));

  await step('readback', () => readBack(stage, sha));

  const outputs = (await stack(stage))?.outputs ?? {};
  for (const key of Object.keys(outputs).sort()) print(`output ${key}=${mask(outputs[key])}`);

  const web = webMode({
    templateText: readFileSync(templateFile, 'utf8'),
    hadWebUrl: before?.outputs?.WebUrl !== undefined,
    hasDeployWeb: existsSync(path.join(REPO_ROOT, 'scripts', 'deploy-web.mjs')),
  });
  currentStep = 'probe';
  const started = Date.now();
  const failures = await runProbe(stage, web, options.ready);
  print(`deploy step=probe ms=${Date.now() - started} exit=${failures}`);
  return failures;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    if (error instanceof Stop) {
      for (const line of error.lines) print(line);
    } else {
      print(`deploy failed step=${currentStep} error=${mask(error?.name ?? 'Error')} message=${mask(error?.message ?? '')}`);
    }
    process.exit(1);
  },
);
