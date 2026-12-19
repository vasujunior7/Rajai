// The decisions of scripts/deploy.mjs, as pure functions. None of them reads a
// file, the clock or AWS. Each one refuses when it cannot tell.

import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const SMOKE_DOMAIN = 'smoke.oddjobs.test';

// The same pattern as the Stage parameter of infra/template.yaml.
const STAGE = /^(prod|dev-[a-z0-9]{1,12})$/;

// SAM splits one --parameter-overrides argument at spaces into several
// assignments, so a value with a space could set Stage after this check.
const OVERRIDE_VALUE = /^[A-Za-z0-9._:,/@-]+$/;

const PARAM_KEYS = ['AssistModelId', 'ShowDashboard'];

const CHANGE_SET_ARN = /^arn:[a-z0-9-]+:cloudformation:[a-z0-9-]+:\d{12}:changeSet\/[^\s]+$/;

const FLAG_PARAMETERS = [
  ['domains', 'AllowedEmailDomains'],
  ['lat', 'CampusLat'],
  ['lon', 'CampusLon'],
];

export const PROTECTED_TYPES = [
  'AWS::DynamoDB::Table',
  'AWS::Cognito::UserPool',
  'AWS::Cognito::UserPoolClient',
  'AWS::ApiGatewayV2::Api',
  'AWS::Amplify::App',
  'AWS::Amplify::Branch',
];

export function parseStage(text) {
  if (typeof text !== 'string' || !STAGE.test(text)) {
    throw new Error('the stage must be prod or dev-<name>, where <name> is 1 to 12 lower-case letters and digits');
  }
  return { stage: text, prod: text === 'prod' };
}

export function stackName(stage) {
  return `oddjobs-${parseStage(stage).stage}`;
}

// The rows are read from the top, and the first row that fits decides. So
// REVIEW_IN_PROGRESS is a create, although it ends in _IN_PROGRESS.
export function stackAction(status, stage) {
  const { prod } = parseStage(stage);
  if (status === undefined || status === 'DELETE_COMPLETE' || status === 'REVIEW_IN_PROGRESS') return 'create';
  if (status === 'CREATE_COMPLETE' || status === 'UPDATE_COMPLETE' || status === 'UPDATE_ROLLBACK_COMPLETE') {
    return 'update';
  }
  if (status === 'ROLLBACK_COMPLETE') return prod ? 'stop' : 'recreate';
  return 'stop';
}

export function buildOverrides({ stage, sha, flags = {}, params = [], creating = false }) {
  const pairs = [
    ['Stage', parseStage(stage).stage],
    ['BuildSha', sha],
  ];
  const missing = [];

  for (const [flag, key] of FLAG_PARAMETERS) {
    if (flags[flag] === undefined) {
      if (creating) missing.push(key);
    } else {
      pairs.push([key, flags[flag]]);
    }
  }

  const seen = new Set();
  for (const param of params) {
    const eq = typeof param === 'string' ? param.indexOf('=') : -1;
    const key = eq < 0 ? '' : param.slice(0, eq);
    if (!PARAM_KEYS.includes(key)) {
      throw new Error(`--param takes only ${PARAM_KEYS.join(' and ')}, as Key=Value`);
    }
    if (seen.has(key)) throw new Error(`--param ${key} is given more than once`);
    seen.add(key);
    pairs.push([key, param.slice(eq + 1)]);
  }

  for (const [key, value] of pairs) {
    if (typeof value !== 'string' || value === '') throw new Error(`${key} has an empty value`);
    if (!OVERRIDE_VALUE.test(value)) {
      throw new Error(`${key} holds a character outside A-Z a-z 0-9 . _ : , / @ -`);
    }
  }

  if (flags.domains !== undefined) {
    const domains = flags.domains.split(',').map((d) => d.trim().toLowerCase());
    if (domains.includes(SMOKE_DOMAIN)) {
      throw new Error(`--domains must not hold the smoke domain ${SMOKE_DOMAIN}`);
    }
  }

  return { overrides: pairs.map(([key, value]) => `${key}=${value}`), missing };
}

// SAM reads each CodeUri from the folder of the template file, so another
// template is safe only as a direct child of infra/.
export function templatePath(flag, repoRoot) {
  const infra = path.resolve(repoRoot, 'infra');
  if (flag === undefined) return path.join(infra, 'template.yaml');
  const file = path.resolve(repoRoot, String(flag));
  const inside = path.relative(infra, file);
  if (inside === '' || inside !== path.basename(file) || inside.startsWith('..') || path.isAbsolute(inside)) {
    throw new Error('--template takes a file that sits directly in infra/');
  }
  return file;
}

// The reasons to refuse a prod deploy. Empty on a dev stage.
export function prodGuard({ stage, confirmProd, dirty, head, originMain, stubs = [], flags = {} }) {
  if (!parseStage(stage).prod) return [];
  const reasons = [];
  if (confirmProd !== true) reasons.push('prod needs --confirm-prod');
  if (dirty !== false) reasons.push('the tree is dirty, or its state could not be read');
  if (!head || !originMain || head !== originMain) reasons.push('HEAD is not origin/main');
  if (stubs.length > 0) reasons.push(`prod takes no stub, and these would ship one: ${stubs.join(', ')}`);
  if (flags.template !== undefined) reasons.push('--template is for dev stages only');
  if (flags.allowReplace) reasons.push('--allow-replace is for dev stages only');
  if (flags.stub !== undefined && flags.stub.length > 0) reasons.push('--stub is for dev stages only');
  if (flags.dir !== undefined) reasons.push('--dir is for dev stages only');
  return reasons;
}

function mayReplace(change) {
  if (change.Action === 'Add') return false;
  // Remove, Import, Dynamic and every action that CloudFormation adds later.
  if (change.Action !== 'Modify') return true;
  if (change.Replacement !== undefined && change.Replacement !== null) return change.Replacement !== 'False';
  const details = change.Details;
  if (!Array.isArray(details) || details.length === 0) return true;
  return !details.every((detail) => detail?.Target?.RequiresRecreation === 'Never');
}

// The changes of a change set that remove, replace or may replace a protected
// resource. `changes` is the Changes list of describe-change-set.
export function protectedChanges(changes) {
  if (!Array.isArray(changes)) throw new Error('protectedChanges: the changes are not a list');
  const found = [];
  for (const entry of changes) {
    const change = entry?.ResourceChange;
    if (typeof change?.ResourceType !== 'string' || typeof change?.Action !== 'string') {
      found.push({
        logicalId: String(change?.LogicalResourceId ?? 'unreadable'),
        type: 'unreadable',
        action: 'unreadable',
        replacement: 'unreadable',
      });
      continue;
    }
    if (!PROTECTED_TYPES.includes(change.ResourceType) || !mayReplace(change)) continue;
    found.push({
      logicalId: String(change.LogicalResourceId),
      type: change.ResourceType,
      action: change.Action,
      replacement: String(change.Replacement ?? 'absent'),
    });
  }
  return found;
}

// The parameters of a change set that do not hold the value this run sent.
// `parameters` is the Parameters list of describe-change-set.
export function parameterDrift(parameters, sent) {
  const actual = new Map();
  for (const p of Array.isArray(parameters) ? parameters : []) actual.set(p?.ParameterKey, p?.ParameterValue);
  const drift = [];
  for (const [key, expected] of Object.entries(sent)) {
    if (actual.get(key) !== expected) drift.push({ key, expected, actual: actual.get(key) });
  }
  return drift;
}

// True when the policy on the stack is the policy of the file. get-stack-policy
// returns the policy as a string, so both sides are parsed and compared as JSON.
export function samePolicy(fileText, stackPolicyBody) {
  try {
    return isDeepStrictEqual(JSON.parse(fileText), JSON.parse(stackPolicyBody));
  } catch {
    return false;
  }
}

// `sam deploy --no-execute-changeset --output json` ends with one JSON line of
// type "result". Any ending other than the two below is a failure.
export function samResult(lines) {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let parsed;
    try {
      parsed = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (parsed?.type !== 'result') continue;
    if (parsed.status === 'no_changes') return { status: 'no_changes' };
    if (parsed.status === 'changeset_created' && CHANGE_SET_ARN.test(String(parsed.changeset_id))) {
      return { status: 'changeset_created', changeSetId: parsed.changeset_id };
    }
    return { status: 'failed' };
  }
  return { status: 'failed' };
}
