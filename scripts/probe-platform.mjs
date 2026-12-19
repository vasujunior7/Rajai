#!/usr/bin/env node
// Proves that a deployed stage behaves. It prints PASS or FAIL per check and
// `SUMMARY <n> of <m> checks passed`, and exits with the number of failures.
//
//   node scripts/probe-platform.mjs --stage <stage> --web required|absent [--ready api,weather,parse]
//
// --ready names the features that must be real. Without it, a 501 from a
// skeleton passes checks 17 to 20.
//
// It prints only fields that it names. A token, a password and the address of
// a real user never reach the output.

import { randomBytes } from 'node:crypto';

import { aws, resolveProfile } from './lib/aws.mjs';
import { ensureUser, signIn } from './lib/cognito.mjs';
import { parseReady, parseStage, SMOKE_DOMAIN } from './lib/guards.mjs';
import { stack, stackResources } from './lib/stack.mjs';
import { mask, percentile } from './lib/util.mjs';

const LOCAL_ORIGIN = 'http://localhost:5173';
const EVIL_ORIGIN = 'https://evil.example';
const TRIGGER_MESSAGE = 'Use your college email address to sign up';
const PROBE_USER = `probe@${SMOKE_DOMAIN}`;
const HTTP_TIMEOUT_MS = 15_000;
const PERF_CALLS = 20;
const PERF_LIMIT_MS = 1500;

const EXPECTED_FLOWS = ['ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH', 'ALLOW_USER_SRP_AUTH'];
const EXPECTED_ROUTES = {
  'GET /health': { fn: 'ApiFunction', jwt: false },
  'GET /v1/{proxy+}': { fn: 'ApiFunction', jwt: true },
  'POST /v1/{proxy+}': { fn: 'ApiFunction', jwt: true },
  'GET /v1/assist/{proxy+}': { fn: 'AssistFunction', jwt: true },
  'POST /v1/assist/{proxy+}': { fn: 'AssistFunction', jwt: true },
};

const WEATHER_ONLY = ['dynamodb:GetItem', 'dynamodb:PutItem'];
// DynamoDB authorises a transaction through the item actions and
// ConditionCheckItem, so that one is in the list.
const NEVER = [
  'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:BatchGetItem',
  'dynamodb:BatchWriteItem', 'dynamodb:ConditionCheckItem',
];
// The simulator takes this name only in a call of its own, and it answers an
// invented name in the same way (measured on 20 December). So this row is the
// plan's, and it proves nothing beyond the item actions above.
const TRANSACT = ['dynamodb:TransactWriteItems'];

const print = (line) => process.stdout.write(`${line}\n`);

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (!['--stage', '--web', '--ready'].includes(name) || value === undefined || options[name] !== undefined) {
      throw new Error('usage: node scripts/probe-platform.mjs --stage <stage> --web required|absent [--ready api,weather,parse]');
    }
    options[name] = value;
  }
  if (!['required', 'absent'].includes(options['--web'])) throw new Error('--web must be required or absent');
  return {
    stage: parseStage(options['--stage']).stage,
    prod: parseStage(options['--stage']).prod,
    webRequired: options['--web'] === 'required',
    ready: parseReady(options['--ready']),
  };
}

const results = [];

// Runs one numbered check. A check returns { pass, detail }. A check that
// throws has failed, and the line names the error.
async function check(number, title, work) {
  let outcome;
  try {
    outcome = await work();
  } catch (error) {
    outcome = { pass: false, detail: `error=${mask(error?.name ?? 'Error')} message=${mask(error?.message ?? '').slice(0, 200)}` };
  }
  const pass = outcome.pass === true;
  results.push({ number, pass });
  const label = outcome.label && pass ? `PASS (${outcome.label})` : pass ? 'PASS' : 'FAIL';
  print(`${label} ${String(number).padStart(2, '0')} ${title}  ${outcome.detail}`);
  return outcome;
}

function short(text) {
  return mask(String(text ?? '')).replace(/\s+/g, ' ').slice(0, 160);
}

async function main() {
  const { stage, prod, webRequired, ready } = parseArgs(process.argv.slice(2));

  const deployed = await stack(stage);
  if (deployed === undefined) {
    print(`FAIL 00 the stack of stage ${stage} exists  it does not`);
    print('SUMMARY 0 of 1 checks passed');
    return 1;
  }
  const { ApiUrl: apiUrl, UserPoolId: poolId, UserPoolClientId: clientId, TableName: tableName, WebUrl: webUrl } = deployed.outputs;
  const resources = await stackResources(stage);
  const apiId = resources.HttpApi?.physicalId;
  const r = randomBytes(4).toString('hex');

  const call = async (path, init = {}) => {
    const started = performance.now();
    const res = await fetch(`${apiUrl}${path}`, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const text = await res.text();
    const ms = performance.now() - started;
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: res.status, text, body, headers: res.headers, ms };
  };
  const bearer = (token, extra = {}) => ({ headers: { authorization: `Bearer ${token}`, ...extra } });
  const post = (token) => ({
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  const preflight = (origin) =>
    call('/v1/jobs', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });
  const listed = (res, header) =>
    String(res.headers.get(header) ?? '').toLowerCase().split(',').map((part) => part.trim());
  const preflightVerdict = (res, origin) => {
    const allowOrigin = res.headers.get('access-control-allow-origin');
    const methods = listed(res, 'access-control-allow-methods');
    const headers = listed(res, 'access-control-allow-headers');
    return {
      pass:
        res.status >= 200 && res.status < 300 && allowOrigin === origin && methods.includes('post') &&
        headers.includes('authorization') && headers.includes('content-type'),
      detail: `status=${res.status} allow-origin=${short(allowOrigin)} allow-methods=${methods.join(',')} allow-headers=${headers.join(',')}`,
    };
  };

  // ---------------------------------------------------------------- no token

  await check(1, 'GET /health', async () => {
    const res = await call('/health');
    return {
      pass: res.status === 200 && res.body?.ok === true && res.body?.stage === stage,
      detail: `status=${res.status} ok=${res.body?.ok} stage=${short(res.body?.stage)}`,
    };
  });

  await check(2, 'GET /v1/jobs with no token', async () => {
    const res = await call('/v1/jobs');
    return {
      pass: res.status === 401 && res.text === '{"message":"Unauthorized"}',
      detail: `status=${res.status} body=${short(res.text)}`,
    };
  });

  await check(3, 'GET /v1/jobs with the text not-a-token', async () => {
    const res = await call('/v1/jobs', bearer('not-a-token'));
    return { pass: res.status === 401, detail: `status=${res.status}` };
  });

  // -------------------------------------------------------------------- CORS

  await check(4, `preflight for POST /v1/jobs from ${LOCAL_ORIGIN}`, async () =>
    preflightVerdict(await preflight(LOCAL_ORIGIN), LOCAL_ORIGIN));

  if (webRequired) {
    await check(5, 'the same preflight from WebUrl', async () => {
      if (!webUrl) return { pass: false, detail: 'the stack has no WebUrl output' };
      return preflightVerdict(await preflight(webUrl), webUrl);
    });
  }

  await check(6, `the same preflight from ${EVIL_ORIGIN}`, async () => {
    const res = await preflight(EVIL_ORIGIN);
    const allowOrigin = res.headers.get('access-control-allow-origin');
    return { pass: allowOrigin === null, detail: `status=${res.status} allow-origin=${short(allowOrigin)}` };
  });

  await check(7, `GET /v1/jobs with no token and the origin ${LOCAL_ORIGIN}`, async () => {
    const res = await call('/v1/jobs', { headers: { origin: LOCAL_ORIGIN } });
    const allowOrigin = res.headers.get('access-control-allow-origin');
    return {
      pass: res.status === 401 && allowOrigin === LOCAL_ORIGIN,
      detail: `status=${res.status} allow-origin=${short(allowOrigin)}`,
    };
  });

  // ------------------------------------------------------------ what is built

  let routes = [];
  await check(8, 'the route table', async () => {
    routes = (await aws(['apigatewayv2', 'get-routes', '--api-id', apiId]))?.Items ?? [];
    const authorizers = (await aws(['apigatewayv2', 'get-authorizers', '--api-id', apiId]))?.Items ?? [];
    const jwt = authorizers.filter(
      (a) =>
        a.AuthorizerType === 'JWT' &&
        String(a.JwtConfiguration?.Issuer ?? '').endsWith(`/${poolId}`) &&
        JSON.stringify(a.JwtConfiguration?.Audience) === JSON.stringify([clientId]),
    );
    const problems = [];
    if (authorizers.length !== 1 || jwt.length !== 1) problems.push('the API does not have exactly one JWT authorizer for the pool and its client');
    const keys = routes.map((route) => route.RouteKey).sort();
    if (JSON.stringify(keys) !== JSON.stringify(Object.keys(EXPECTED_ROUTES).sort())) problems.push(`routes=${short(keys.join(' | '))}`);
    for (const route of routes) {
      const expected = EXPECTED_ROUTES[route.RouteKey];
      if (!expected) continue;
      const guarded = route.AuthorizationType === 'JWT' && route.AuthorizerId === jwt[0]?.AuthorizerId;
      const open = route.AuthorizationType === 'NONE' && !route.AuthorizerId;
      if (expected.jwt ? !guarded : !open) problems.push(`${route.RouteKey} authorization=${short(route.AuthorizationType)}`);
    }
    return { pass: problems.length === 0, detail: problems.length === 0 ? `routes=${keys.length} jwt=4 open=1` : problems.join('; ') };
  });

  await check(9, "each route's integration", async () => {
    const integrations = (await aws(['apigatewayv2', 'get-integrations', '--api-id', apiId]))?.Items ?? [];
    const uriOf = Object.fromEntries(integrations.map((i) => [`integrations/${i.IntegrationId}`, String(i.IntegrationUri ?? '')]));
    const problems = [];
    let matched = 0;
    for (const [key, expected] of Object.entries(EXPECTED_ROUTES)) {
      const route = routes.find((candidate) => candidate.RouteKey === key);
      const functionName = resources[expected.fn]?.physicalId;
      const uri = uriOf[route?.Target] ?? '';
      const pointsAtFunction =
        Boolean(functionName) && (uri.endsWith(`:function:${functionName}`) || uri.includes(`:function:${functionName}/`) || uri.includes(`:function:${functionName}:`));
      if (pointsAtFunction) matched += 1;
      else problems.push(`${key} does not point at ${expected.fn}`);
    }
    return { pass: problems.length === 0, detail: problems.length === 0 ? `api=${matched - 2} assist=2` : problems.join('; ') };
  });

  await check(10, "the app client's auth flows", async () => {
    const answer = await aws(['cognito-idp', 'describe-user-pool-client', '--user-pool-id', poolId, '--client-id', clientId]);
    const flows = [...(answer?.UserPoolClient?.ExplicitAuthFlows ?? [])].sort();
    return { pass: JSON.stringify(flows) === JSON.stringify(EXPECTED_FLOWS), detail: `flows=${short(flows.join(','))}` };
  });

  // -------------------------------------------------------------- the trigger

  const userExists = async (email) => {
    try {
      await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', email]);
      return true;
    } catch (error) {
      if (error.name === 'UserNotFoundException') return false;
      throw error;
    }
  };
  // A sign-up that must be refused. When the trigger lets it through, the user
  // is removed again, so that a failed run leaves nothing behind.
  const refusedSignUp = async (email, attempt) => {
    let name = 'none';
    let message = '';
    try {
      await attempt();
    } catch (error) {
      name = error.name;
      message = error.message;
    }
    const exists = await userExists(email);
    if (exists) await aws(['cognito-idp', 'admin-delete-user', '--user-pool-id', poolId, '--username', email]);
    return {
      pass: name === 'UserLambdaValidationException' && message.includes(TRIGGER_MESSAGE) && !exists,
      detail: `error=${short(name)} triggerMessage=${message.includes(TRIGGER_MESSAGE)} userExists=${exists}`,
    };
  };
  const publicSignUp = (email) => () =>
    aws([
      'cognito-idp', 'sign-up',
      '--client-id', clientId,
      '--username', email,
      '--password', `pw1${randomBytes(24).toString('hex')}`,
      '--user-attributes', JSON.stringify([{ Name: 'name', Value: 'Probe' }]),
    ]);

  await check(11, 'admin-create-user for probe-reject-<r>@example.org', async () => {
    const email = `probe-reject-${r}@example.org`;
    return refusedSignUp(email, () =>
      aws([
        'cognito-idp', 'admin-create-user',
        '--user-pool-id', poolId,
        '--username', email,
        '--message-action', 'SUPPRESS',
        '--user-attributes', JSON.stringify([{ Name: 'email', Value: email }, { Name: 'name', Value: 'Probe' }]),
      ]));
  });

  await check(12, 'public sign-up for probe-reject-<r>@example.org', async () => {
    const email = `probe-reject-${r}@example.org`;
    return refusedSignUp(email, publicSignUp(email));
  });

  await check(13, `public sign-up for probe-public-<r>@${SMOKE_DOMAIN}`, async () => {
    const email = `probe-public-${r}@${SMOKE_DOMAIN}`;
    return refusedSignUp(email, publicSignUp(email));
  });

  // ------------------------------------------------------------- with a token

  let tokens;
  let signInProblem = 'the probe user could not sign in';
  try {
    await ensureUser(poolId, PROBE_USER, 'Probe');
    tokens = await signIn(poolId, clientId, PROBE_USER);
  } catch (error) {
    signInProblem = `the probe user could not sign in: ${mask(error?.name ?? 'Error')}`;
  }
  const needsTokens = (work) => async () => (tokens ? work() : { pass: false, detail: signInProblem });

  await check(14, 'update-user-attributes with a new email', needsTokens(async () => {
    const pool = (await aws(['cognito-idp', 'describe-user-pool', '--user-pool-id', poolId]))?.UserPool;
    const emailMutable = (pool?.SchemaAttributes ?? []).find((attribute) => attribute.Name === 'email')?.Mutable;
    const verifyFirst = (pool?.UserAttributeUpdateSettings?.AttributesRequireVerificationBeforeUpdate ?? []).includes('email');
    const currentEmail = async () => {
      const user = await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', PROBE_USER]);
      return (user?.UserAttributes ?? []).find((attribute) => attribute.Name === 'email')?.Value;
    };
    const change = async () => {
      try {
        const answer = await aws([
          'cognito-idp', 'update-user-attributes',
          '--access-token', tokens.accessToken,
          '--user-attributes', JSON.stringify([{ Name: 'email', Value: `probe-moved-${r}@example.org` }]),
        ]);
        return { error: 'none', deliveries: (answer?.CodeDeliveryDetailsList ?? []).length };
      } catch (error) {
        return { error: error.name, deliveries: 0 };
      }
    };

    if (emailMutable === false) {
      const outcome = await change();
      const unchanged = (await currentEmail()) === PROBE_USER;
      return {
        pass: outcome.error === 'InvalidParameterException' && unchanged,
        label: 'refused',
        detail: `form=immutable error=${short(outcome.error)} emailUnchanged=${unchanged}`,
      };
    }
    if (emailMutable !== true || !verifyFirst) {
      return { pass: false, detail: `form=unknown emailMutable=${emailMutable} verifyBeforeUpdate=${verifyFirst}` };
    }
    if (prod) {
      // A live change would send a code email, and prod shares 50 a day.
      return { pass: true, label: 'pending', detail: 'form=fallback verifyBeforeUpdate=true sent=nothing' };
    }
    const outcome = await change();
    const unchanged = (await currentEmail()) === PROBE_USER;
    return {
      pass: outcome.error === 'none' && outcome.deliveries > 0 && unchanged,
      label: 'pending',
      detail: `form=fallback error=${short(outcome.error)} codeDeliveries=${outcome.deliveries} emailUnchanged=${unchanged}`,
    };
  }));

  await check(15, 'GET /v1/jobs with an access token', needsTokens(async () => {
    const res = await call('/v1/jobs', bearer(tokens.accessToken));
    return { pass: res.status === 401, detail: `status=${res.status}` };
  }));

  await check(16, 'GET /v1/assist/weather with an access token', needsTokens(async () => {
    const res = await call('/v1/assist/weather', bearer(tokens.accessToken));
    return { pass: res.status === 401, detail: `status=${res.status}` };
  }));

  const skeleton = (res, service) => res.status === 501 && String(res.body?.error?.message ?? '').includes(service);
  const signedInOrigin = webRequired && webUrl ? webUrl : LOCAL_ORIGIN;

  const feed = await check(17, 'GET /v1/jobs with an ID token and an origin', needsTokens(async () => {
    const res = await call('/v1/jobs', bearer(tokens.idToken, { origin: signedInOrigin }));
    const real = res.status === 200 && Array.isArray(res.body?.jobs);
    const allowOrigin = res.headers.get('access-control-allow-origin');
    const accepted = real || (!ready.includes('api') && skeleton(res, 'api'));
    return {
      pass: accepted && allowOrigin === signedInOrigin,
      acceptedStatus: accepted ? res.status : undefined,
      detail: `status=${res.status} ${real ? 'jobs=array' : `message=${short(res.body?.error?.message)}`} allow-origin=${short(allowOrigin)}`,
    };
  }));

  await check(18, 'POST /v1/jobs with an ID token and the body {}', needsTokens(async () => {
    const res = await call('/v1/jobs', post(tokens.idToken));
    const real = res.status === 400 && res.body?.error?.code === 'VALIDATION_FAILED';
    return {
      pass: real || (!ready.includes('api') && skeleton(res, 'api')),
      detail: `status=${res.status} code=${short(res.body?.error?.code)} message=${short(res.body?.error?.message)}`,
    };
  }));

  await check(19, 'GET /v1/assist/weather with an ID token', needsTokens(async () => {
    const res = await call('/v1/assist/weather', bearer(tokens.idToken));
    const real = res.status === 200 && typeof res.body?.tempC === 'number';
    const down = res.status === 503 && res.body?.error?.code === 'UPSTREAM_DOWN';
    return {
      pass: real || (!ready.includes('weather') && (down || skeleton(res, 'assist'))),
      detail: `status=${res.status} ${real ? 'tempC=number' : `code=${short(res.body?.error?.code)} message=${short(res.body?.error?.message)}`}`,
    };
  }));

  await check(20, 'POST /v1/assist/parse with an ID token and the body {}', needsTokens(async () => {
    const res = await call('/v1/assist/parse', post(tokens.idToken));
    const real = res.status === 400 && res.body?.error?.code === 'VALIDATION_FAILED';
    return {
      pass: real || (!ready.includes('parse') && skeleton(res, 'assist')),
      detail: `status=${res.status} code=${short(res.body?.error?.code)} message=${short(res.body?.error?.message)}`,
    };
  }));

  // --------------------------------------------------------- the assist role

  await check(21, "the assist role's DynamoDB permission", async () => {
    const config = await aws(['lambda', 'get-function-configuration', '--function-name', resources.AssistFunction?.physicalId]);
    const roleArn = config?.Role;
    const tableArn = (await aws(['dynamodb', 'describe-table', '--table-name', tableName]))?.Table?.TableArn;
    if (typeof roleArn !== 'string' || typeof tableArn !== 'string') return { pass: false, detail: 'the role or the table could not be read' };

    // The simulator also applies the organization's policies. This project's
    // policy denies every call whose context names no Region, an invented
    // action included (measured on 20 December). So the context carries the
    // Region that the function runs in, and a deny that the organization
    // decided fails the check, because it says nothing about the role.
    const { region } = await resolveProfile();
    const simulate = async (leadingKey, actions, resourceArn) => {
      const answer = await aws([
        'iam', 'simulate-principal-policy',
        '--policy-source-arn', roleArn,
        '--action-names', ...actions,
        '--resource-arns', resourceArn,
        '--context-entries', JSON.stringify([
          { ContextKeyName: 'dynamodb:LeadingKeys', ContextKeyValues: [leadingKey], ContextKeyType: 'stringList' },
          { ContextKeyName: 'aws:RequestedRegion', ContextKeyValues: [region], ContextKeyType: 'string' },
        ]),
      ]);
      const byAction = new Map((answer?.EvaluationResults ?? []).map((e) => [e.EvalActionName, e]));
      return actions.map((action) => ({
        name: `${leadingKey} ${action}`,
        decision: byAction.get(action)?.EvalDecision,
        byOrganization: byAction.get(action)?.OrganizationsDecisionDetail?.AllowedByOrganizations === false,
      }));
    };

    let allowed;
    let denied;
    try {
      allowed = await simulate('WEATHER#x', WEATHER_ONLY, tableArn);
      denied = [
        ...(await simulate('WEATHER#x', NEVER, tableArn)),
        ...(await simulate('WEATHER#x', TRANSACT, tableArn)),
        ...(await simulate('WEATHER#x', ['dynamodb:Query'], `${tableArn}/index/*`)).map((e) => ({ ...e, name: `${e.name} on index/*` })),
        ...(await simulate('JOB#x', [...WEATHER_ONLY, ...NEVER], tableArn)),
        ...(await simulate('JOB#x', TRANSACT, tableArn)),
      ];
    } catch (error) {
      if (!/^AccessDenied/.test(error.name)) throw error;
      return staticRoleCheck(roleArn, tableArn);
    }

    const wrong = [
      ...allowed.filter((e) => e.decision !== 'allowed').map((e) => `${e.name}=${e.decision}`),
      ...denied.filter((e) => e.decision !== 'implicitDeny' && e.decision !== 'explicitDeny').map((e) => `${e.name}=${e.decision}`),
      ...denied.filter((e) => e.byOrganization).map((e) => `${e.name} was denied by the organization and not by the role`),
    ];
    const count = (key) => denied.filter((e) => e.name.startsWith(key)).length;
    return {
      pass: wrong.length === 0,
      detail: wrong.length === 0
        ? `form=simulator context=LeadingKeys,RequestedRegion WEATHER#x allowed=${allowed.length} denied=${count('WEATHER#x')} JOB#x denied=${count('JOB#x')}`
        : short(wrong.join('; ')),
    };
  });

  // -------------------------------------------------------------------- perf

  if (tokens && feed.acceptedStatus !== undefined) {
    const times = [];
    const otherStatuses = new Set();
    for (let i = 0; i < PERF_CALLS; i += 1) {
      const res = await call('/v1/jobs', bearer(tokens.idToken));
      if (res.status === feed.acceptedStatus) times.push(Math.round(res.ms));
      else otherStatuses.add(res.status);
    }
    if (otherStatuses.size > 0 || times.length !== PERF_CALLS) {
      print(`PERF GET /v1/jobs n=${times.length} of ${PERF_CALLS} status=${feed.acceptedStatus} otherStatuses=${[...otherStatuses].join(',')} box=fail`);
    } else {
      const p95 = percentile(times, 95);
      print(
        `PERF GET /v1/jobs n=${PERF_CALLS} status=${feed.acceptedStatus} p50=${percentile(times, 50)} p95=${p95} max=${Math.max(...times)} ms limit=${PERF_LIMIT_MS} box=${p95 <= PERF_LIMIT_MS ? 'pass' : 'fail'}`,
      );
    }
  } else {
    print('PERF GET /v1/jobs n=0 box=fail, because check 17 accepted no status');
  }

  const failures = results.filter((result) => !result.pass).length;
  print(`SUMMARY ${results.length - failures} of ${results.length} checks passed`);
  return failures;
}

// The form of check 21 for a project that refuses the simulator. It reads the
// policy text, which is weaker evidence than a simulation.
async function staticRoleCheck(roleArn, tableArn) {
  const roleName = roleArn.slice(roleArn.lastIndexOf('/') + 1);
  const documents = [];
  const inline = (await aws(['iam', 'list-role-policies', '--role-name', roleName]))?.PolicyNames ?? [];
  for (const policyName of inline) {
    const answer = await aws(['iam', 'get-role-policy', '--role-name', roleName, '--policy-name', policyName]);
    documents.push(answer?.PolicyDocument);
  }
  const attached = (await aws(['iam', 'list-attached-role-policies', '--role-name', roleName]))?.AttachedPolicies ?? [];
  for (const policy of attached) {
    const version = (await aws(['iam', 'get-policy', '--policy-arn', policy.PolicyArn]))?.Policy?.DefaultVersionId;
    const answer = await aws(['iam', 'get-policy-version', '--policy-arn', policy.PolicyArn, '--version-id', version]);
    documents.push(answer?.PolicyVersion?.Document);
  }

  const asList = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
  const problems = [];
  const dynamo = [];
  for (const document of documents) {
    if (document === null || typeof document !== 'object') {
      problems.push('a policy could not be read');
      continue;
    }
    for (const statement of asList(document.Statement)) {
      const actions = asList(statement.Action).map((action) => String(action).toLowerCase());
      if (statement.NotAction !== undefined) problems.push('a statement uses NotAction');
      if (actions.includes('*') || actions.includes('dynamodb:*')) problems.push('a statement allows every action');
      if (actions.some((action) => action.startsWith('dynamodb:'))) dynamo.push(statement);
    }
  }
  if (dynamo.length !== 1) {
    problems.push(`${dynamo.length} statements name a DynamoDB action, and exactly one may`);
  } else {
    const [statement] = dynamo;
    const actions = asList(statement.Action).map(String).sort();
    const keys = asList(statement.Condition?.['ForAllValues:StringLike']?.['dynamodb:LeadingKeys']);
    if (statement.Effect !== 'Allow') problems.push('the DynamoDB statement is not an Allow');
    if (JSON.stringify(actions) !== JSON.stringify([...WEATHER_ONLY].sort())) problems.push('the DynamoDB statement allows more than GetItem and PutItem');
    if (JSON.stringify(asList(statement.Resource)) !== JSON.stringify([tableArn])) problems.push('the DynamoDB statement is not on the table alone');
    if (JSON.stringify(keys) !== JSON.stringify(['WEATHER#*'])) problems.push('the DynamoDB statement is not limited to WEATHER#* keys');
    if (Object.keys(statement.Condition ?? {}).length !== 1) problems.push('the DynamoDB statement has another condition');
  }
  return {
    pass: problems.length === 0,
    label: 'static',
    detail: problems.length === 0 ? `policies=${documents.length} dynamodbStatements=1` : short(problems.join('; ')),
  };
}

main().then(
  (code) => process.exit(code),
  (error) => {
    print(`FAIL 00 the probe could not run  error=${mask(error?.name ?? 'Error')} message=${mask(error?.message ?? '').slice(0, 200)}`);
    print('SUMMARY 0 of 1 checks passed');
    process.exit(1);
  },
);
