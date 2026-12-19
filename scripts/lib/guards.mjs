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

const SERVICES_WITH_A_STUB = ['api', 'assist'];
const FEATURES = ['api', 'weather', 'parse'];

const VALUE_FLAGS = {
  '--stage': 'stage',
  '--domains': 'domains',
  '--lat': 'lat',
  '--lon': 'lon',
  '--ready': 'ready',
  '--template': 'template',
};
const REPEAT_FLAGS = { '--param': 'params', '--stub': 'stub' };
const SWITCHES = {
  '--check': 'check',
  '--allow-replace': 'allowReplace',
  '--stack-policy': 'stackPolicy',
  '--confirm-prod': 'confirmProd',
};

// The comma-separated features of --ready, as a list. Throws on a name outside
// api, weather and parse, and on a repeat.
export function parseReady(text) {
  if (text === undefined) return [];
  const names = String(text).split(',');
  for (const name of names) {
    if (!FEATURES.includes(name)) throw new Error(`--ready takes ${FEATURES.join(', ')}, separated by commas`);
  }
  if (new Set(names).size !== names.length) throw new Error('--ready names a feature more than once');
  return names;
}

// The arguments of scripts/deploy.mjs. Throws on an argument that it does not
// know, so a mistyped --confirm-prod or --allow-replace never passes in silence.
export function parseDeployArgs(argv) {
  const options = {
    stage: undefined, domains: undefined, lat: undefined, lon: undefined, ready: undefined, template: undefined,
    params: [], stub: [], check: false, allowReplace: false, stackPolicy: false, confirmProd: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (Object.hasOwn(SWITCHES, arg)) {
      options[SWITCHES[arg]] = true;
    } else if (Object.hasOwn(VALUE_FLAGS, arg) || Object.hasOwn(REPEAT_FLAGS, arg)) {
      i += 1;
      const value = argv[i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (Object.hasOwn(REPEAT_FLAGS, arg)) {
        options[REPEAT_FLAGS[arg]].push(value);
      } else {
        if (options[VALUE_FLAGS[arg]] !== undefined) throw new Error(`${arg} is given more than once`);
        options[VALUE_FLAGS[arg]] = value;
      }
    } else {
      throw new Error('an argument is not one that deploy.mjs knows');
    }
  }
  if (options.stage === undefined) throw new Error('--stage is missing');
  parseStage(options.stage);
  for (const service of options.stub) {
    if (!SERVICES_WITH_A_STUB.includes(service)) throw new Error('--stub takes api or assist');
  }
  if (new Set(options.stub).size !== options.stub.length) throw new Error('--stub names a service more than once');
  options.ready = parseReady(options.ready);
  return options;
}

// Whether the probe must find a hosted web origin. The third test has no
// memory to lose: once the web deploy script is in the checkout, a template
// that drops the WebUrl output fails probe check 5 on every run.
export function webMode({ templateText, hadWebUrl, hasDeployWeb }) {
  let inOutputs = false;
  let templateHasWebUrl = false;
  for (const line of String(templateText).split(/\r?\n/)) {
    if (/^\S/.test(line)) inOutputs = /^Outputs\s*:/.test(line);
    else if (inOutputs && /^\s+WebUrl\s*:/.test(line)) templateHasWebUrl = true;
  }
  return templateHasWebUrl || hadWebUrl === true || hasDeployWeb === true ? 'required' : 'absent';
}

// The source of the stand-in that a dev stage runs for a service with no code
// yet. It answers /health, refuses a token that is not an ID token, and says
// 501 with the service's name to every other call.
export function stubSource(service) {
  if (!SERVICES_WITH_A_STUB.includes(service)) throw new Error('a stub exists for api and assist only');
  return `// Written by scripts/deploy.mjs. A stand-in for the ${service} service on a dev stage.
const SERVICE = '${service}';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event) => {
  const requestId = event?.requestContext?.requestId ?? 'unknown';
  const stage = process.env.STAGE ?? 'unknown';
  const method = event?.requestContext?.http?.method ?? 'unknown';
  const route = event?.rawPath ?? 'unknown';
  const tokenUse = event?.requestContext?.authorizer?.jwt?.claims?.token_use;

  let res;
  if (method === 'GET' && route === '/health') {
    res = json(200, { ok: true, stage });
  } else if (tokenUse !== 'id') {
    res = json(401, { error: { code: 'UNAUTHENTICATED', message: 'Send the ID token.', requestId } });
  } else {
    res = json(501, { error: { code: 'INTERNAL', message: SERVICE + ': not implemented', requestId } });
  }

  process.stdout.write(
    JSON.stringify({ event: 'http.request', requestId, stage, method, route, status: res.statusCode, stub: SERVICE }) + '\\n',
  );
  return res;
};
`;
}
