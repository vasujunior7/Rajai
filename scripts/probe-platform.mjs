#!/usr/bin/env node
// Proves that a deployed stage behaves. It prints PASS or FAIL per check and
// `SUMMARY <n> of <m> checks passed`, and exits with the number of failures.
//
//   node scripts/probe-platform.mjs --stage <stage> --web required|absent [--ready api,weather,parse]
//
// --ready names the features that must be real. Without it, a 501 from a
// skeleton passes checks 17 to 20.
//
// Checks 11 and 12 follow the stage's SignUpMode parameter. On a closed stage
// the trigger must refuse an address outside the college, and on an open
// stage it must take that address as a guest. Each user of a run has an
// address of its own, and the run deletes it by the id that the pool gave,
// also when a check fails. It deletes no user that it did not make.
//
// It prints only fields that it names. A token, a password and the address of
// a real user never reach the output.

import { randomBytes } from 'node:crypto';

import { aws, resolveProfile } from './lib/aws.mjs';
import { ownUsers, randomPassword, removeUser, signIn, signInWithPassword } from './lib/cognito.mjs';
import { parseReady, parseStage, SMOKE_DOMAIN } from './lib/guards.mjs';
import { assistRoleProblems, guestSignUpProblems, guestTokenProblems, WEATHER_ONLY } from './lib/probe-rules.mjs';
import { stack, stackResources } from './lib/stack.mjs';
import { decodeJwtPayload, mask, percentile, withCleanup } from './lib/util.mjs';

const LOCAL_ORIGIN = 'http://localhost:5173';
const EVIL_ORIGIN = 'https://evil.example';
// The two texts of the trigger, by the name that a check line prints.
const REFUSALS = {
  collegeOnly: 'Use your college email address to sign up',
  cannotSignUp: 'This email address cannot sign up here',
};
// No college owns this domain, so nobody lists it. Checks 11 and 12 send
// nothing on a stage that does list it, because a public sign-up at a listed
// domain sends a real email.
const OUTSIDE_DOMAIN = 'example.org';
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

// DynamoDB authorises a transaction through the item actions and
// ConditionCheckItem, so that one is in the list. TransactWriteItems itself is
// not: the simulator answers that name as it answers an invented one
// (measured on 20 December), so a row for it would prove nothing.
const NEVER = [
  'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:BatchGetItem',
  'dynamodb:BatchWriteItem', 'dynamodb:ConditionCheckItem',
];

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
  const options = parseArgs(process.argv.slice(2));

  const deployed = await stack(options.stage);
  if (deployed === undefined) {
    print(`FAIL 00 the stack of stage ${options.stage} exists  it does not`);
    print('SUMMARY 0 of 1 checks passed');
    return 1;
  }
  // Every user of a run has an address that only this run uses, and the run
  // deletes it by the id that the pool gave. So two runs on one stage share
  // no user, and a run never deletes a user that took an address later. A
  // run that is killed leaves its users in the pool, and infra/README.md says
  // how to list them.
  const poolId = deployed.outputs.UserPoolId;
  const warn = (error) => print(`WARN a user of this run was not removed  error=${mask(error?.name ?? 'Error')}`);
  const own = ownUsers((id) => removeUser(poolId, id), warn);
  return withCleanup(() => runChecks(options, deployed, own), () => own.removeRest(), warn);
}

async function runChecks({ stage, prod, webRequired, ready }, deployed, own) {
  const { ApiUrl: apiUrl, UserPoolId: poolId, UserPoolClientId: clientId, TableName: tableName, WebUrl: webUrl } = deployed.outputs;
  const resources = await stackResources(stage);
  const apiId = resources.HttpApi?.physicalId;
  const r = randomBytes(4).toString('hex');
  // Every value but `open` is closed, as in the trigger.
  const signUpMode = deployed.params.SignUpMode === 'open' ? 'open' : 'closed';
  const outsideIsListed = String(deployed.params.AllowedEmailDomains ?? '')
    .split(',')
    .some((domain) => domain.trim().toLowerCase() === OUTSIDE_DOMAIN);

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

  // undefined when the pool has no such user.
  const readUser = async (email) => {
    try {
      return await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', email]);
    } catch (error) {
      if (error.name === 'UserNotFoundException') return undefined;
      throw error;
    }
  };
  // Every check that asks the pool for a user runs through this, so that a
  // user of this run is gone after the check passed, failed or threw. An
  // address that already has a user fails the check, and that user stays.
  // A public sign-up needs only the app client, and the removal needs the
  // pool. So a stack that names one of the two and not the other gets no
  // sign-up at all.
  const withOwnUser = async (email, work) => {
    if (poolId === undefined || clientId === undefined) {
      return { pass: false, detail: `mode=${signUpMode} the stack names no user pool or no app client, so the probe sent nothing` };
    }
    try {
      return await own.thenRemove(email, work);
    } catch (error) {
      if (error.name !== 'UsernameExistsException') throw error;
      return {
        pass: false,
        detail: `mode=${signUpMode} error=UsernameExistsException userExists=true, and this run did not make that user, so the probe left it in place`,
      };
    }
  };
  // SUPPRESS stops Cognito from sending an invitation, so no email leaves the
  // pool.
  const adminCreate = (email, more = []) =>
    own.make(email, () =>
      aws([
        'cognito-idp', 'admin-create-user',
        '--user-pool-id', poolId,
        '--username', email,
        '--message-action', 'SUPPRESS',
        '--user-attributes', JSON.stringify([{ Name: 'email', Value: email }, { Name: 'name', Value: 'Probe' }, ...more]),
      ]));
  const publicSignUp = (email, password) =>
    own.make(email, () =>
      aws([
        'cognito-idp', 'sign-up',
        '--client-id', clientId,
        '--username', email,
        '--password', password,
        '--user-attributes', JSON.stringify([{ Name: 'name', Value: 'Probe' }]),
      ]));
  // A sign-up that the trigger must refuse with the text that `refusal` names.
  const refusedSignUp = async (email, attempt, refusal) => {
    let name = 'none';
    let message = '';
    try {
      await attempt();
    } catch (error) {
      // The user at this address is someone else's, so nothing here tells
      // what the trigger says.
      if (error.name === 'UsernameExistsException') throw error;
      name = error.name;
      message = error.message;
    }
    const exists = (await readUser(email)) !== undefined;
    const said = Object.keys(REFUSALS).find((key) => message.includes(REFUSALS[key])) ?? 'none';
    return {
      pass: name === 'UserLambdaValidationException' && said === refusal && !exists,
      detail: `mode=${signUpMode} error=${short(name)} refusal=${said} userExists=${exists}`,
    };
  };
  // On an open stage the admin API creates a user at a domain outside the
  // college, and the trigger changes nothing about it.
  const createdByAdmin = async (email) => {
    await adminCreate(email);
    const user = await readUser(email);
    return { pass: user !== undefined, detail: `mode=open error=none userExists=${user !== undefined} status=${short(user?.UserStatus)}` };
  };
  // On an open stage a guest is confirmed at once, gets no code, and signs in
  // with the password of the sign-up. The address stays unverified, because
  // nobody proved who owns it. The ID token must say the same, because the
  // token is what the API reads. The line shows two facts about the token and
  // never the token or another claim.
  const guestSignUp = async (email) => {
    const password = randomPassword();
    const answer = await publicSignUp(email, password);
    const user = await readUser(email);
    const verified = (user?.UserAttributes ?? []).find((attribute) => attribute.Name === 'email_verified')?.Value;
    const facts =
      `mode=open userConfirmed=${answer?.UserConfirmed === true} codeDelivery=${answer?.CodeDeliveryDetails === undefined ? 'none' : 'sent'} ` +
      `status=${short(user?.UserStatus)} emailVerified=${short(verified ?? 'unset')}`;
    const problems = guestSignUpProblems({ answer, user });
    if (problems.length > 0) return { pass: false, detail: `${facts} problems=${short(problems.join('; '))}` };
    const { idToken } = await signInWithPassword(poolId, clientId, email, password);
    const tokenProblems = guestTokenProblems({ userSub: answer?.UserSub, claims: decodeJwtPayload(idToken) });
    if (tokenProblems.length > 0) {
      return { pass: false, detail: `${facts} idToken=returned problems=${short(tokenProblems.join('; '))}` };
    }
    return { pass: true, detail: `${facts} idToken=returned tokenSub=same tokenSaysVerified=false` };
  };
  const outsideName = signUpMode === 'open' ? 'probe-guest' : 'probe-reject';
  // One address per check, so that neither check depends on what the other
  // left in the pool.
  const outsideAdmin = `${outsideName}-admin-${r}@${OUTSIDE_DOMAIN}`;
  const outsidePublic = `${outsideName}-public-${r}@${OUTSIDE_DOMAIN}`;
  const listedOutside = { pass: false, detail: `mode=${signUpMode} ${OUTSIDE_DOMAIN} is a listed domain of this stage, so the probe sent nothing` };

  await check(11, `admin-create-user for ${outsideName}-admin-<r>@${OUTSIDE_DOMAIN}`, async () => {
    if (outsideIsListed) return listedOutside;
    return withOwnUser(outsideAdmin, () =>
      signUpMode === 'open' ? createdByAdmin(outsideAdmin) : refusedSignUp(outsideAdmin, () => adminCreate(outsideAdmin), 'collegeOnly'));
  });

  await check(12, `public sign-up for ${outsideName}-public-<r>@${OUTSIDE_DOMAIN}`, async () => {
    if (outsideIsListed) return listedOutside;
    return withOwnUser(outsidePublic, () =>
      signUpMode === 'open'
        ? guestSignUp(outsidePublic)
        : refusedSignUp(outsidePublic, () => publicSignUp(outsidePublic, randomPassword()), 'collegeOnly'));
  });

  await check(13, `public sign-up for probe-public-<r>@${SMOKE_DOMAIN}`, async () => {
    const email = `probe-public-${r}@${SMOKE_DOMAIN}`;
    return withOwnUser(email, () => refusedSignUp(email, () => publicSignUp(email, randomPassword()), 'cannotSignUp'));
  });

  // ------------------------------------------------------------- with a token

  // The probe user signs in for the checks below and stays until the run
  // ends, when `main` removes it. The smoke domain cannot sign up in public,
  // so only the admin call makes it.
  const probeUser = `probe-user-${r}@${SMOKE_DOMAIN}`;
  let tokens;
  let signInProblem = 'the probe user could not sign in';
  try {
    await adminCreate(probeUser, [{ Name: 'email_verified', Value: 'true' }]);
    tokens = await signIn(poolId, clientId, probeUser);
  } catch (error) {
    signInProblem = `the probe user could not sign in: ${mask(error?.name ?? 'Error')}`;
  }
  const needsTokens = (work) => async () => (tokens ? work() : { pass: false, detail: signInProblem });

  await check(14, 'update-user-attributes with a new email', needsTokens(async () => {
    const pool = (await aws(['cognito-idp', 'describe-user-pool', '--user-pool-id', poolId]))?.UserPool;
    const emailMutable = (pool?.SchemaAttributes ?? []).find((attribute) => attribute.Name === 'email')?.Mutable;
    const verifyFirst = (pool?.UserAttributeUpdateSettings?.AttributesRequireVerificationBeforeUpdate ?? []).includes('email');
    const currentEmail = async () => {
      const user = await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', probeUser]);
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
      const unchanged = (await currentEmail()) === probeUser;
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
    const unchanged = (await currentEmail()) === probeUser;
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
    // `keys` holds the partition keys that the simulated request names. An
    // empty list leaves dynamodb:LeadingKeys out of the context.
    const simulate = async (keys, actions, resourceArn) => {
      const leading = keys.length === 0 ? [] : [{ ContextKeyName: 'dynamodb:LeadingKeys', ContextKeyValues: keys, ContextKeyType: 'stringList' }];
      const answer = await aws([
        'iam', 'simulate-principal-policy',
        '--policy-source-arn', roleArn,
        '--action-names', ...actions,
        '--resource-arns', resourceArn,
        '--context-entries', JSON.stringify([
          ...leading,
          { ContextKeyName: 'aws:RequestedRegion', ContextKeyValues: [region], ContextKeyType: 'string' },
        ]),
      ]);
      const byAction = new Map((answer?.EvaluationResults ?? []).map((e) => [e.EvalActionName, e]));
      const group = keys.join('+') || 'noKey';
      return actions.map((action) => ({
        group,
        name: `${group} ${action}`,
        decision: byAction.get(action)?.EvalDecision,
        byOrganization: byAction.get(action)?.OrganizationsDecisionDetail?.AllowedByOrganizations === false,
      }));
    };

    let allowed;
    let denied;
    try {
      allowed = await simulate(['WEATHER#x'], WEATHER_ONLY, tableArn);
      denied = [
        ...(await simulate(['WEATHER#x'], NEVER, tableArn)),
        ...(await simulate(['WEATHER#x'], ['dynamodb:Query'], `${tableArn}/index/*`)).map((e) => ({ ...e, name: `${e.name} on index/*` })),
        ...(await simulate(['JOB#x'], [...WEATHER_ONLY, ...NEVER], tableArn)),
        // A request with no key, and one with a weather key beside another
        // key, must not pass as a weather request.
        ...(await simulate([], WEATHER_ONLY, tableArn)),
        ...(await simulate(['WEATHER#x', 'JOB#x'], WEATHER_ONLY, tableArn)),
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
    const count = (group) => denied.filter((e) => e.group === group).length;
    return {
      pass: wrong.length === 0,
      detail: wrong.length === 0
        ? `form=simulator context=LeadingKeys,RequestedRegion WEATHER#x allowed=${allowed.length} denied=${count('WEATHER#x')} ` +
          `JOB#x denied=${count('JOB#x')} noKey denied=${count('noKey')} WEATHER#x+JOB#x denied=${count('WEATHER#x+JOB#x')}`
        : short(wrong.join('; ')),
    };
  });

  // ------------------------------------------------- the pool and the table

  await check(22, "the pool's case rule for a sign-in address", async () => {
    const pool = (await aws(['cognito-idp', 'describe-user-pool', '--user-pool-id', poolId]))?.UserPool;
    const caseSensitive = pool?.UsernameConfiguration?.CaseSensitive;
    return { pass: caseSensitive === false, detail: `caseSensitive=${short(caseSensitive ?? 'unset')}` };
  });

  await check(23, "the table's time to live", async () => {
    const ttl = (await aws(['dynamodb', 'describe-time-to-live', '--table-name', tableName]))?.TimeToLiveDescription;
    // DynamoDB answers ENABLING for a while after the stack turned it on.
    const on = ['ENABLED', 'ENABLING'].includes(ttl?.TimeToLiveStatus);
    return { pass: on && ttl?.AttributeName === 'ttl', detail: `status=${short(ttl?.TimeToLiveStatus)} attribute=${short(ttl?.AttributeName ?? 'none')}` };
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

  const problems = assistRoleProblems(documents, tableArn);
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
