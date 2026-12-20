import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  buildOverrides,
  parameterDrift,
  parseDeployArgs,
  parseReady,
  parseStage,
  prodGuard,
  protectedChanges,
  readBackLine,
  samePolicy,
  samResult,
  sentParameters,
  signUpMismatch,
  stackAction,
  stackName,
  stubSource,
  templatePath,
  webMode,
} from './guards.mjs';

const SHA = '0123456789abcdef0123456789abcdef01234567';

// ---------------------------------------------------------------- parseStage

test('parseStage accepts prod and dev-<name>', () => {
  assert.deepEqual(parseStage('prod'), { stage: 'prod', prod: true });
  assert.deepEqual(parseStage('dev-asha'), { stage: 'dev-asha', prod: false });
  assert.deepEqual(parseStage('dev-a1'), { stage: 'dev-a1', prod: false });
  assert.deepEqual(parseStage('dev-abcdefghijkl'), { stage: 'dev-abcdefghijkl', prod: false });
});

test('parseStage throws on a name outside the Stage pattern', () => {
  for (const bad of [
    'proto', 'dev-', 'dev', 'Prod', 'PROD', 'dev-ABC', 'dev-abcdefghijklm', 'prod ', ' prod',
    'prod\n', 'dev-a b', 'dev-a_b', 'dev-a-b', 'production', 'xprod', '', undefined, null, 7,
  ]) {
    assert.throws(() => parseStage(bad), /stage/, `accepted ${JSON.stringify(bad)}`);
  }
});

test('stackName is oddjobs-<stage> and refuses a bad stage', () => {
  assert.equal(stackName('prod'), 'oddjobs-prod');
  assert.equal(stackName('dev-asha'), 'oddjobs-dev-asha');
  assert.throws(() => stackName('proto'), /stage/);
});

// --------------------------------------------------------------- stackAction

test('stackAction creates when there is no usable stack', () => {
  for (const stage of ['dev-x', 'prod']) {
    assert.equal(stackAction(undefined, stage), 'create');
    assert.equal(stackAction('DELETE_COMPLETE', stage), 'create');
    assert.equal(stackAction('REVIEW_IN_PROGRESS', stage), 'create');
  }
});

test('stackAction updates a stack that is at rest', () => {
  for (const stage of ['dev-x', 'prod']) {
    assert.equal(stackAction('CREATE_COMPLETE', stage), 'update');
    assert.equal(stackAction('UPDATE_COMPLETE', stage), 'update');
    assert.equal(stackAction('UPDATE_ROLLBACK_COMPLETE', stage), 'update');
  }
});

test('stackAction recreates a failed create on a dev stage and stops on prod', () => {
  assert.equal(stackAction('ROLLBACK_COMPLETE', 'dev-x'), 'recreate');
  assert.equal(stackAction('ROLLBACK_COMPLETE', 'prod'), 'stop');
});

test('stackAction stops while another deploy runs', () => {
  for (const status of [
    'CREATE_IN_PROGRESS', 'UPDATE_IN_PROGRESS', 'UPDATE_COMPLETE_CLEANUP_IN_PROGRESS',
    'UPDATE_ROLLBACK_IN_PROGRESS', 'UPDATE_ROLLBACK_COMPLETE_CLEANUP_IN_PROGRESS',
    'ROLLBACK_IN_PROGRESS', 'DELETE_IN_PROGRESS', 'IMPORT_IN_PROGRESS',
  ]) {
    assert.equal(stackAction(status, 'dev-x'), 'stop', status);
    assert.equal(stackAction(status, 'prod'), 'stop', status);
  }
});

test('stackAction stops on every status that the table does not name', () => {
  for (const status of [
    'CREATE_FAILED', 'ROLLBACK_FAILED', 'DELETE_FAILED', 'UPDATE_FAILED', 'UPDATE_ROLLBACK_FAILED',
    'IMPORT_COMPLETE', 'IMPORT_ROLLBACK_COMPLETE', 'SOMETHING_NEW', '', null,
  ]) {
    assert.equal(stackAction(status, 'dev-x'), 'stop', String(status));
    assert.equal(stackAction(status, 'prod'), 'stop', String(status));
  }
});

test('stackAction refuses a bad stage name', () => {
  assert.throws(() => stackAction('CREATE_COMPLETE', 'proto'), /stage/);
});

// ------------------------------------------------------------ buildOverrides

const base = { stage: 'dev-x', sha: SHA, flags: {}, params: [], creating: false };

test('buildOverrides: a create with no flags lists the three missing parameters', () => {
  const { missing } = buildOverrides({ ...base, creating: true });
  assert.deepEqual(missing, ['AllowedEmailDomains', 'CampusLat', 'CampusLon']);
});

test('buildOverrides: a create with two domains, lat and lon gives five overrides', () => {
  const { overrides, missing } = buildOverrides({
    ...base,
    creating: true,
    flags: { domains: 'a.ac.in,b.ac.in', lat: '28.61', lon: '77.21' },
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(overrides, [
    'Stage=dev-x',
    `BuildSha=${SHA}`,
    'AllowedEmailDomains=a.ac.in,b.ac.in',
    'CampusLat=28.61',
    'CampusLon=77.21',
  ]);
});

test('buildOverrides: an update with no flags sends exactly Stage and BuildSha', () => {
  assert.deepEqual(buildOverrides(base), { overrides: ['Stage=dev-x', `BuildSha=${SHA}`], missing: [] });
});

test('buildOverrides: an update with --param ShowDashboard=on adds that one override', () => {
  assert.deepEqual(buildOverrides({ ...base, params: ['ShowDashboard=on'] }).overrides, [
    'Stage=dev-x',
    `BuildSha=${SHA}`,
    'ShowDashboard=on',
  ]);
});

test('buildOverrides: an update with one flag sends that flag and reports nothing missing', () => {
  const { overrides, missing } = buildOverrides({ ...base, flags: { domains: 'a.ac.in' } });
  assert.deepEqual(overrides, ['Stage=dev-x', `BuildSha=${SHA}`, 'AllowedEmailDomains=a.ac.in']);
  assert.deepEqual(missing, []);
});

test('buildOverrides: a dirty build sha and a negative coordinate pass the value pattern', () => {
  const { overrides } = buildOverrides({ ...base, sha: `${SHA}-dirty`, flags: { lat: '-33.87' } });
  assert.deepEqual(overrides, ['Stage=dev-x', `BuildSha=${SHA}-dirty`, 'CampusLat=-33.87']);
});

test('buildOverrides: --param AssistModelId= throws, because the value is empty', () => {
  assert.throws(() => buildOverrides({ ...base, params: ['AssistModelId='] }), /empty/);
});

test('buildOverrides: --param refuses every key outside the allowed two', () => {
  for (const param of ['Stage=prod', 'BuildSha=x', 'CampusLat=1', 'AllowedEmailDomains=a.in', 'NoEquals', '=x']) {
    assert.throws(() => buildOverrides({ ...base, params: [param] }), /--param/, param);
  }
});

test('buildOverrides: a repeated --param key throws, for each of the two keys', () => {
  for (const key of ['ShowDashboard', 'AssistModelId']) {
    assert.throws(() => buildOverrides({ ...base, params: [`${key}=on`, `${key}=on`] }), /more than once/, key);
  }
});

test('buildOverrides: a value with a space throws, because SAM would read two assignments', () => {
  assert.throws(() => buildOverrides({ ...base, params: ['AssistModelId=x Stage=prod'] }), /character/);
  assert.throws(() => buildOverrides({ ...base, flags: { lat: '28.6 Stage=prod' } }), /character/);
  assert.throws(() => buildOverrides({ ...base, flags: { domains: 'a.ac.in b.ac.in' } }), /character/);
  assert.throws(() => buildOverrides({ ...base, sha: 'abc def' }), /character/);
});

test('buildOverrides: other characters outside the pattern throw', () => {
  for (const value of ['a"b', "a'b", 'a=b', 'a\\b', 'a\tb', 'a\nb', 'a;b', 'a$b', 'x\n']) {
    assert.throws(() => buildOverrides({ ...base, flags: { lon: value } }), /character/, JSON.stringify(value));
  }
});

test('buildOverrides: an empty flag value throws', () => {
  assert.throws(() => buildOverrides({ ...base, flags: { domains: '' } }), /empty/);
  assert.throws(() => buildOverrides({ ...base, sha: '' }), /empty/);
});

test('buildOverrides: --domains refuses a list that holds the smoke domain', () => {
  assert.throws(() => buildOverrides({ ...base, flags: { domains: 'college.ac.in,smoke.oddjobs.test' } }), /smoke/);
  assert.throws(() => buildOverrides({ ...base, flags: { domains: 'SMOKE.oddjobs.TEST' } }), /smoke/);
});

test('buildOverrides: --domains refuses an empty entry, a repeat and a name that is not a lower-case domain', () => {
  for (const domains of [
    ',,', ',', 'a.ac.in,', ',a.ac.in', 'a.ac.in,,b.ac.in', 'a.ac.in,a.ac.in', 'localhost', 'ac', 'A.ac.in', 'a.AC.in',
    'a..in', '.a.in', 'a.in.', '-a.in', 'a-.in', 'a.-in', 'a_b.in', 'a.in/x', 'x@a.in', 'a.in:80',
  ]) {
    assert.throws(() => buildOverrides({ ...base, flags: { domains } }), /--domains/, domains);
  }
});

test('buildOverrides: --domains takes one domain or several, with digits and hyphens', () => {
  for (const domains of ['a.ac.in', 'a.ac.in,b.ac.in', 'my-college.edu', 'x1.y2.z3', 'xn--80ak6aa92e.com']) {
    assert.deepEqual(buildOverrides({ ...base, flags: { domains } }).overrides.at(-1), `AllowedEmailDomains=${domains}`);
  }
});

test('buildOverrides: --lat takes a plain decimal from -90 to 90', () => {
  for (const lat of ['0', '-0', '28.61', '-33.86', '90', '-90', '90.0', '89.999999']) {
    assert.equal(buildOverrides({ ...base, flags: { lat } }).overrides.at(-1), `CampusLat=${lat}`);
  }
  for (const lat of ['x', '90.1', '-90.01', '91', '999', '1e1', '28.', '.5', '28.61.0', '--5', '-', '0x10', 'NaN', 'Infinity']) {
    assert.throws(() => buildOverrides({ ...base, flags: { lat } }), /--lat/, lat);
  }
});

test('buildOverrides: --lon takes a plain decimal from -180 to 180', () => {
  for (const lon of ['0', '77.21', '-151.2', '180', '-180', '180.00']) {
    assert.equal(buildOverrides({ ...base, flags: { lon } }).overrides.at(-1), `CampusLon=${lon}`);
  }
  for (const lon of ['x', '999', '180.5', '-181', '1e2', '77.', '.2', '-']) {
    assert.throws(() => buildOverrides({ ...base, flags: { lon } }), /--lon/, lon);
  }
});

test('buildOverrides: two different --param keys give two overrides', () => {
  assert.deepEqual(buildOverrides({ ...base, params: ['ShowDashboard=on', 'AssistModelId=m'] }).overrides, [
    'Stage=dev-x',
    `BuildSha=${SHA}`,
    'ShowDashboard=on',
    'AssistModelId=m',
  ]);
});

test('buildOverrides: --signup sets SignUpMode, and a create does not need it', () => {
  assert.deepEqual(buildOverrides({ ...base, flags: { signup: 'open' } }).overrides, [
    'Stage=dev-x',
    `BuildSha=${SHA}`,
    'SignUpMode=open',
  ]);
  const { overrides, missing } = buildOverrides({
    ...base,
    creating: true,
    flags: { domains: 'a.ac.in', lat: '28.61', lon: '77.21' },
  });
  assert.deepEqual(missing, []);
  assert.equal(overrides.some((override) => override.startsWith('SignUpMode=')), false);
});

test('buildOverrides refuses a bad stage name', () => {
  assert.throws(() => buildOverrides({ ...base, stage: 'proto' }), /stage/);
});

// -------------------------------------------------------------- templatePath

const ROOT = path.resolve('/repo/rajai');

test('templatePath defaults to infra/template.yaml as an absolute path', () => {
  const file = templatePath(undefined, ROOT);
  assert.equal(file, path.join(ROOT, 'infra', 'template.yaml'));
  assert.ok(path.isAbsolute(file));
});

test('templatePath takes another file inside infra/', () => {
  assert.equal(templatePath('infra/template.scratch.yaml', ROOT), path.join(ROOT, 'infra', 'template.scratch.yaml'));
  assert.equal(
    templatePath(path.join(ROOT, 'infra', 'template.scratch.yaml'), ROOT),
    path.join(ROOT, 'infra', 'template.scratch.yaml'),
  );
});

test('templatePath throws when the file is outside infra/', () => {
  for (const flag of [
    'template.yaml', 'docs/template.yaml', '../template.yaml', 'infra/../services/template.yaml',
    'infra/../template.yaml', path.resolve('/elsewhere/infra/template.yaml'), 'infra', 'infra/', '',
  ]) {
    assert.throws(() => templatePath(flag, ROOT), /infra/, flag);
  }
});

test('templatePath throws for a subfolder of infra/, where each CodeUri would point elsewhere', () => {
  assert.throws(() => templatePath('infra/scratch/template.yaml', ROOT), /infra/);
});

// ----------------------------------------------------------------- prodGuard

const cleanProd = {
  stage: 'prod', confirmProd: true, dirty: false, head: SHA, originMain: SHA, stubs: [], flags: { signup: 'closed' },
};

test('prodGuard gives no reason on a dev stage, whatever the flags say', () => {
  assert.deepEqual(
    prodGuard({
      stage: 'dev-x', confirmProd: false, dirty: true, head: 'a', originMain: 'b', stubs: ['api'],
      flags: { template: 'infra/t.yaml', allowReplace: true, stub: ['api'], dir: 'web/dist' },
    }),
    [],
  );
});

test('prodGuard gives no reason for a clean prod call', () => {
  assert.deepEqual(prodGuard(cleanProd), []);
});

test('prodGuard throws on a stage that is no stage, and never reads it as a dev stage', () => {
  for (const stage of ['PROD', 'production', 'prod ', 'dev-', '', undefined]) {
    assert.throws(() => prodGuard({ ...cleanProd, confirmProd: false, stage }), /stage/, String(stage));
  }
});

test('prodGuard gives one reason for each broken prod rule', () => {
  const cases = [
    [{ confirmProd: false }, /--confirm-prod/],
    [{ dirty: true }, /dirty/],
    [{ head: 'a'.repeat(40) }, /origin\/main/],
    [{ stubs: ['api'] }, /stub/],
    [{ flags: { signup: 'closed', template: 'infra/template.scratch.yaml' } }, /--template/],
    [{ flags: { signup: 'closed', template: '' } }, /--template/],
    [{ flags: { signup: 'open', allowReplace: true } }, /--allow-replace/],
    [{ flags: { signup: 'closed', stub: ['assist'] } }, /--stub/],
    [{ flags: { signup: 'closed', dir: 'web/dist' } }, /--dir/],
    [{ flags: {} }, /--signup/],
    [{ flags: { signup: undefined } }, /--signup/],
  ];
  for (const [change, pattern] of cases) {
    const reasons = prodGuard({ ...cleanProd, ...change });
    assert.equal(reasons.length, 1, JSON.stringify(change));
    assert.match(reasons[0], pattern);
  }
});

test('prodGuard refuses when it cannot read the tree or the two commits', () => {
  assert.equal(prodGuard({ ...cleanProd, dirty: undefined }).length, 1);
  assert.equal(prodGuard({ ...cleanProd, head: undefined, originMain: undefined }).length, 1);
  assert.equal(prodGuard({ ...cleanProd, head: '', originMain: '' }).length, 1);
});

test('prodGuard reports every broken rule at once', () => {
  const reasons = prodGuard({
    stage: 'prod', confirmProd: false, dirty: true, head: 'a', originMain: 'b', stubs: ['api'],
    flags: { template: 'infra/t.yaml', allowReplace: true, stub: ['api'], dir: 'web/dist' },
  });
  assert.equal(reasons.length, 9);
});

test('prodGuard takes either sign-up mode on prod, as long as the run names one', () => {
  assert.deepEqual(prodGuard({ ...cleanProd, flags: { signup: 'open' } }), []);
  assert.deepEqual(prodGuard({ ...cleanProd, flags: { signup: 'closed' } }), []);
});

// scripts/deploy-web.mjs passes deploysStack: false. It cannot change the
// sign-up mode, so it has none to name. Every other rule binds it too.
const cleanWebProd = {
  stage: 'prod', confirmProd: true, dirty: false, head: SHA, originMain: SHA, flags: {}, deploysStack: false,
};

test('prodGuard, as deploy-web.mjs calls it, gives no reason for a clean prod call that names no sign-up mode', () => {
  assert.deepEqual(prodGuard(cleanWebProd), []);
});

test('prodGuard, as deploy-web.mjs calls it, keeps the confirm flag, the clean tree, the commit and the --dir rule', () => {
  const cases = [
    [{ confirmProd: false }, /--confirm-prod/],
    [{ confirmProd: undefined }, /--confirm-prod/],
    [{ dirty: true }, /dirty/],
    [{ dirty: undefined }, /dirty/],
    [{ head: 'a'.repeat(40) }, /origin\/main/],
    [{ originMain: undefined }, /origin\/main/],
    [{ flags: { dir: 'scripts/fixtures/placeholder' } }, /--dir/],
    [{ flags: { dir: '' } }, /--dir/],
  ];
  for (const [change, pattern] of cases) {
    const reasons = prodGuard({ ...cleanWebProd, ...change });
    assert.equal(reasons.length, 1, JSON.stringify(change));
    assert.match(reasons[0], pattern);
  }
});

test('prodGuard, as deploy-web.mjs calls it, reports every broken rule at once and none on a dev stage', () => {
  const broken = { confirmProd: false, dirty: true, head: 'a', originMain: 'b', flags: { dir: 'web/dist' }, deploysStack: false };
  assert.equal(prodGuard({ ...broken, stage: 'prod' }).length, 4);
  assert.deepEqual(prodGuard({ ...broken, stage: 'dev-x' }), []);
});

test('prodGuard, as deploy.mjs calls it, still refuses a prod run that names no sign-up mode', () => {
  for (const deploysStack of [undefined, true]) {
    const reasons = prodGuard({ ...cleanProd, flags: {}, deploysStack });
    assert.equal(reasons.length, 1, String(deploysStack));
    assert.match(reasons[0], /--signup/);
  }
});

// ---------------------------------------------------------- protectedChanges

const change = (rc) => ({ Type: 'Resource', ResourceChange: rc });
const table = (rc) => change({ LogicalResourceId: 'Table', ResourceType: 'AWS::DynamoDB::Table', ...rc });
const detail = (requiresRecreation) => ({ Target: { Attribute: 'Properties', RequiresRecreation: requiresRecreation } });

test('protectedChanges returns a Remove', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Remove' })]), [
    { logicalId: 'Table', type: 'AWS::DynamoDB::Table', action: 'Remove', replacement: 'absent' },
  ]);
});

test('protectedChanges returns a Modify with Replacement True', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Modify', Replacement: 'True' })]), [
    { logicalId: 'Table', type: 'AWS::DynamoDB::Table', action: 'Modify', replacement: 'True' },
  ]);
});

test('protectedChanges returns a Modify with Replacement Conditional', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Modify', Replacement: 'Conditional' })]), [
    { logicalId: 'Table', type: 'AWS::DynamoDB::Table', action: 'Modify', replacement: 'Conditional' },
  ]);
});

test('protectedChanges passes a Modify with Replacement False', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Modify', Replacement: 'False', Details: [detail('Never')] })]), []);
});

test('protectedChanges returns a Modify with no Replacement key whose detail may recreate', () => {
  for (const recreation of ['Always', 'Conditionally']) {
    const found = protectedChanges([table({ Action: 'Modify', Details: [detail('Never'), detail(recreation)] })]);
    assert.equal(found.length, 1, recreation);
    assert.equal(found[0].replacement, 'absent');
  }
});

test('protectedChanges returns a Modify with no Replacement key when a detail is unreadable or names a value that nobody knows', () => {
  for (const unknown of [detail('Future'), detail(undefined), {}, null]) {
    const found = protectedChanges([table({ Action: 'Modify', Details: [detail('Never'), unknown] })]);
    assert.equal(found.length, 1, JSON.stringify(unknown));
  }
});

test('protectedChanges returns a Modify with no Replacement key and no details', () => {
  assert.equal(protectedChanges([table({ Action: 'Modify' })]).length, 1);
  assert.equal(protectedChanges([table({ Action: 'Modify', Details: [] })]).length, 1);
});

test('protectedChanges passes a Modify with no Replacement key when every detail says Never', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Modify', Details: [detail('Never'), detail('Never')] })]), []);
});

test('protectedChanges passes an Add', () => {
  assert.deepEqual(protectedChanges([table({ Action: 'Add' })]), []);
});

test('protectedChanges returns any other action, such as Import or Dynamic', () => {
  for (const action of ['Import', 'Dynamic', 'SomethingNew']) {
    assert.equal(protectedChanges([table({ Action: action, Replacement: 'False' })]).length, 1, action);
  }
});

test('protectedChanges returns the Remove when a logical id is renamed', () => {
  const found = protectedChanges([
    table({ Action: 'Remove' }),
    change({ LogicalResourceId: 'Table2', ResourceType: 'AWS::DynamoDB::Table', Action: 'Add' }),
  ]);
  assert.deepEqual(found, [
    { logicalId: 'Table', type: 'AWS::DynamoDB::Table', action: 'Remove', replacement: 'absent' },
  ]);
});

test('protectedChanges passes a Remove of a type that is not protected', () => {
  assert.deepEqual(
    protectedChanges([change({ LogicalResourceId: 'ApiLogGroup', ResourceType: 'AWS::Logs::LogGroup', Action: 'Remove' })]),
    [],
  );
  assert.deepEqual(
    protectedChanges([
      change({ LogicalResourceId: 'ApiFunction', ResourceType: 'AWS::Lambda::Function', Action: 'Modify', Replacement: 'True' }),
    ]),
    [],
  );
});

test('protectedChanges looks at all six protected types', () => {
  const types = [
    'AWS::DynamoDB::Table', 'AWS::Cognito::UserPool', 'AWS::Cognito::UserPoolClient',
    'AWS::ApiGatewayV2::Api', 'AWS::Amplify::App', 'AWS::Amplify::Branch',
  ];
  const found = protectedChanges(
    types.map((type, i) => change({ LogicalResourceId: `R${i}`, ResourceType: type, Action: 'Modify', Replacement: 'True' })),
  );
  assert.deepEqual(found.map((f) => f.type), types);
});

test('protectedChanges refuses a Replacement value that it does not know', () => {
  assert.equal(protectedChanges([table({ Action: 'Modify', Replacement: 'Maybe' })]).length, 1);
  assert.equal(protectedChanges([table({ Action: 'Modify', Replacement: 'false' })]).length, 1);
});

test('protectedChanges refuses a detail that does not say whether it recreates', () => {
  assert.equal(protectedChanges([table({ Action: 'Modify', Details: [detail('Never'), { Target: {} }] })]).length, 1);
  assert.equal(protectedChanges([table({ Action: 'Modify', Details: [{}] })]).length, 1);
});

test('protectedChanges refuses a change that it cannot read', () => {
  for (const unreadable of [{}, { Type: 'Resource' }, change({ LogicalResourceId: 'X' }), null, 'text']) {
    const found = protectedChanges([unreadable]);
    assert.equal(found.length, 1, JSON.stringify(unreadable));
    assert.equal(found[0].replacement, 'unreadable');
  }
  assert.throws(() => protectedChanges(undefined), /list/);
  assert.throws(() => protectedChanges({ Changes: [] }), /list/);
});

test('protectedChanges reads a null Replacement as a missing key, and never as "no replacement"', () => {
  assert.equal(protectedChanges([table({ Action: 'Modify', Replacement: null })]).length, 1);
  assert.equal(protectedChanges([table({ Action: 'Modify', Replacement: null, Details: [detail('Always')] })]).length, 1);
  assert.equal(protectedChanges([table({ Action: 'Remove', Replacement: null })]).length, 1);
  assert.deepEqual(protectedChanges([table({ Action: 'Modify', Replacement: null, Details: [detail('Never')] })]), []);
});

test('protectedChanges refuses a change that names a type and no readable action', () => {
  for (const rc of [{}, { Action: 7 }, { Action: null }]) {
    assert.deepEqual(
      protectedChanges([table(rc)]),
      [{ logicalId: 'Table', type: 'unreadable', action: 'unreadable', replacement: 'unreadable' }],
      JSON.stringify(rc),
    );
  }
  const unprotected = protectedChanges([change({ LogicalResourceId: 'ApiLogGroup', ResourceType: 'AWS::Logs::LogGroup' })]);
  assert.equal(unprotected.length, 1);
  assert.equal(unprotected[0].action, 'unreadable');
});

test('protectedChanges protects the four logical ids, whatever type the change names', () => {
  for (const logicalId of ['Table', 'UserPool', 'UserPoolClient', 'HttpApi']) {
    for (const type of ['AWS::Logs::LogGroup', 'AWS::Something::New', '']) {
      const of = (rc) => protectedChanges([change({ LogicalResourceId: logicalId, ResourceType: type, ...rc })]);
      assert.deepEqual(of({ Action: 'Remove' }), [{ logicalId, type, action: 'Remove', replacement: 'absent' }], `${logicalId} ${type}`);
      assert.equal(of({ Action: 'Modify', Replacement: 'True' }).length, 1, `${logicalId} ${type}`);
      assert.equal(of({ Action: 'Modify' }).length, 1, `${logicalId} ${type}`);
      assert.deepEqual(of({ Action: 'Modify', Replacement: 'False' }), [], `${logicalId} ${type}`);
      assert.deepEqual(of({ Action: 'Add' }), [], `${logicalId} ${type}`);
    }
  }
});

test('protectedChanges gives nothing for an empty change set', () => {
  assert.deepEqual(protectedChanges([]), []);
});

// ------------------------------------------------------------ parameterDrift

test('parameterDrift is empty when the change set carries the values that were sent', () => {
  const parameters = [
    { ParameterKey: 'Stage', ParameterValue: 'dev-x' },
    { ParameterKey: 'BuildSha', ParameterValue: SHA },
    { ParameterKey: 'AllowedEmailDomains', ParameterValue: 'a.ac.in' },
  ];
  assert.deepEqual(parameterDrift(parameters, { Stage: 'dev-x', BuildSha: SHA }), []);
});

test('parameterDrift names a parameter with another value', () => {
  const parameters = [
    { ParameterKey: 'Stage', ParameterValue: 'prod' },
    { ParameterKey: 'BuildSha', ParameterValue: SHA },
  ];
  assert.deepEqual(parameterDrift(parameters, { Stage: 'dev-x', BuildSha: SHA }), [
    { key: 'Stage', expected: 'dev-x', actual: 'prod' },
  ]);
});

test('parameterDrift names a parameter that the change set does not list', () => {
  assert.deepEqual(parameterDrift([{ ParameterKey: 'Stage', ParameterValue: 'dev-x' }], { Stage: 'dev-x', BuildSha: SHA }), [
    { key: 'BuildSha', expected: SHA, actual: undefined },
  ]);
  assert.equal(parameterDrift(undefined, { Stage: 'dev-x', BuildSha: SHA }).length, 2);
});

test('parameterDrift reads the last entry when a key is listed twice', () => {
  const parameters = [
    { ParameterKey: 'Stage', ParameterValue: 'dev-x' },
    { ParameterKey: 'Stage', ParameterValue: 'prod' },
  ];
  assert.equal(parameterDrift(parameters, { Stage: 'dev-x' }).length, 1);
});

test('sentParameters gives the key and the value of each override of a run', () => {
  assert.deepEqual(
    sentParameters(['Stage=dev-x', `BuildSha=${SHA}`, 'AllowedEmailDomains=a.ac.in,b.ac.in', 'CampusLat=-33.86', 'SignUpMode=open']),
    { Stage: 'dev-x', BuildSha: SHA, AllowedEmailDomains: 'a.ac.in,b.ac.in', CampusLat: '-33.86', SignUpMode: 'open' },
  );
});

test('parameterDrift names every parameter of a run that the change set holds with another value', () => {
  const { overrides } = buildOverrides({
    ...base,
    flags: { domains: 'a.ac.in', lat: '28.61', lon: '77.21', signup: 'open' },
    params: ['ShowDashboard=on'],
  });
  const held = (changed) =>
    Object.entries({ ...sentParameters(overrides), ...changed }).map(([ParameterKey, ParameterValue]) => ({ ParameterKey, ParameterValue }));

  assert.deepEqual(parameterDrift(held({}), sentParameters(overrides)), []);
  assert.deepEqual(
    parameterDrift(held({ AllowedEmailDomains: 'b.ac.in', CampusLon: '77.2', SignUpMode: 'closed', ShowDashboard: 'off' }), sentParameters(overrides))
      .map((drift) => drift.key),
    ['AllowedEmailDomains', 'CampusLon', 'SignUpMode', 'ShowDashboard'],
  );
});

// ---------------------------------------------------------------- samePolicy

const POLICY = {
  Statement: [
    { Effect: 'Allow', Action: 'Update:*', Principal: '*', Resource: '*' },
    {
      Effect: 'Deny', Action: ['Update:Replace', 'Update:Delete'], Principal: '*',
      Resource: ['LogicalResourceId/Table', 'LogicalResourceId/UserPool'],
    },
  ],
};

test('samePolicy compares the two texts as JSON', () => {
  assert.equal(samePolicy(JSON.stringify(POLICY, null, 2), JSON.stringify(POLICY)), true);
  const reordered = { Statement: POLICY.Statement.map((s) => Object.fromEntries(Object.entries(s).reverse())) };
  assert.equal(samePolicy(JSON.stringify(POLICY), JSON.stringify(reordered)), true);
});

test('samePolicy is false for another policy, a missing policy and broken JSON', () => {
  const weaker = { Statement: [POLICY.Statement[0]] };
  assert.equal(samePolicy(JSON.stringify(POLICY), JSON.stringify(weaker)), false);
  assert.equal(samePolicy(JSON.stringify(POLICY), undefined), false);
  assert.equal(samePolicy(JSON.stringify(POLICY), ''), false);
  assert.equal(samePolicy(JSON.stringify(POLICY), '{'), false);
  assert.equal(samePolicy('{', '{'), false);
});

test('the shipped stack policy denies a replace and a delete of exactly the table and the pool', () => {
  const shipped = JSON.parse(readFileSync(new URL('../../infra/stack-policy.json', import.meta.url), 'utf8'));
  const list = (value) => (Array.isArray(value) ? [...value].sort() : [value]);
  const denies = shipped.Statement.filter((statement) => statement.Effect === 'Deny');
  assert.equal(denies.length, 1);
  assert.deepEqual(list(denies[0].Action), ['Update:Delete', 'Update:Replace']);
  assert.deepEqual(list(denies[0].Resource), ['LogicalResourceId/Table', 'LogicalResourceId/UserPool']);
  assert.equal(denies[0].Principal, '*');
  assert.deepEqual(Object.keys(denies[0]).sort(), ['Action', 'Effect', 'Principal', 'Resource']);
});

// ----------------------------------------------------------------- samResult

const CHANGE_SET = 'arn:aws:cloudformation:ap-southeast-2:000000000000:changeSet/samcli-deploy1/0f1e2d3c';

test('samResult reads the change set id from the last result line', () => {
  const lines = [
    'Uploading to abc  100 / 100  (100.00%)',
    JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: CHANGE_SET }),
    '',
  ];
  assert.deepEqual(samResult(lines), { status: 'changeset_created', changeSetId: CHANGE_SET });
});

test('samResult reads an empty change set', () => {
  assert.deepEqual(
    samResult([JSON.stringify({ type: 'result', status: 'no_changes', message: 'No changes to deploy.' })]),
    { status: 'no_changes' },
  );
});

test('samResult takes the last result line when there are several', () => {
  const lines = [
    JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: CHANGE_SET }),
    JSON.stringify({ type: 'result', status: 'failed', message: 'x' }),
  ];
  assert.deepEqual(samResult(lines), { status: 'failed' });
});

test('samResult is failed for every other ending', () => {
  for (const lines of [
    [],
    ['Changeset created successfully.'],
    [JSON.stringify({ type: 'result', status: 'success' })],
    [JSON.stringify({ type: 'result', status: 'changeset_created' })],
    [JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: 'not-an-arn' })],
    [JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: 'x:changeSet/samcli-deploy1/0f1e' })],
    [JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: 'arn:aws:s3:::bucket/changeSet/x' })],
    [JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: 7 })],
    [JSON.stringify({ type: 'event', status: 'changeset_created', changeset_id: CHANGE_SET })],
    ['{ broken json'],
  ]) {
    assert.deepEqual(samResult(lines), { status: 'failed' }, JSON.stringify(lines));
  }
});

test('samResult is failed when the last record is cut off, also after an earlier success', () => {
  const created = JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: CHANGE_SET });
  assert.deepEqual(samResult([created, created.slice(0, 60)]), { status: 'failed' });
  assert.deepEqual(samResult([created, '{"type":"result","status":"fai', '']), { status: 'failed' });
  assert.deepEqual(samResult([created, '  {"type":"result"', 'Waiting for the stack']), { status: 'failed' });
  assert.deepEqual(samResult([JSON.stringify({ type: 'result', status: 'no_changes' }), '{']), { status: 'failed' });
});

test('samResult still reads past the plain text that SAM writes after the record', () => {
  const created = JSON.stringify({ type: 'result', status: 'changeset_created', changeset_id: CHANGE_SET });
  assert.deepEqual(samResult([created, '', 'Changeset created successfully.', 'Run the following command to deploy', '']), {
    status: 'changeset_created',
    changeSetId: CHANGE_SET,
  });
});

// ----------------------------------------------------------- parseDeployArgs

test('parseDeployArgs reads every flag of the deploy script', () => {
  const options = parseDeployArgs([
    '--stage', 'dev-x', '--domains', 'a.ac.in,b.ac.in', '--lat', '28.61', '--lon', '77.21',
    '--param', 'ShowDashboard=on', '--param', 'AssistModelId=m', '--stub', 'api', '--stub', 'assist',
    '--ready', 'api,weather', '--template', 'infra/template.scratch.yaml', '--signup', 'open',
    '--allow-replace', '--stack-policy', '--confirm-prod', '--check',
  ]);
  assert.deepEqual(options, {
    stage: 'dev-x', domains: 'a.ac.in,b.ac.in', lat: '28.61', lon: '77.21', signup: 'open',
    ready: ['api', 'weather'], template: 'infra/template.scratch.yaml',
    params: ['ShowDashboard=on', 'AssistModelId=m'], stub: ['api', 'assist'],
    check: true, allowReplace: true, stackPolicy: true, confirmProd: true,
  });
});

test('parseDeployArgs leaves every switch off when only the stage is given', () => {
  assert.deepEqual(parseDeployArgs(['--stage', 'prod']), {
    stage: 'prod', domains: undefined, lat: undefined, lon: undefined, signup: undefined, ready: [], template: undefined,
    params: [], stub: [], check: false, allowReplace: false, stackPolicy: false, confirmProd: false,
  });
});

test('parseDeployArgs takes a value that starts with a dash', () => {
  assert.equal(parseDeployArgs(['--stage', 'dev-x', '--lat', '-33.87']).lat, '-33.87');
});

test('parseDeployArgs takes a negative coordinate, which starts with one dash', () => {
  const options = parseDeployArgs(['--stage', 'dev-x', '--lat', '-33.86', '--lon', '-151.2', '--check']);
  assert.equal(options.lat, '-33.86');
  assert.equal(options.lon, '-151.2');
  assert.equal(options.check, true);
});

test('parseDeployArgs throws when a flag stands where a value must be', () => {
  for (const argv of [
    ['--stage', 'dev-x', '--lat', '--check'],
    ['--stage', 'prod', '--confirm-prod', '--domains', '--check'],
    ['--stage', 'dev-x', '--param', '--check'],
    ['--stage', 'dev-x', '--stub', '--stack-policy'],
    ['--stage', 'dev-x', '--template', '--allow-replace'],
    ['--stage', 'dev-x', '--signup', '--check'],
    ['--stage', 'dev-x', '--lon', '--lat'],
    ['--stage', 'dev-x', '--ready', '--not-a-flag'],
    ['--stage', '--check'],
  ]) {
    assert.throws(() => parseDeployArgs(argv), /needs a value/, argv.join(' '));
  }
});

test('parseDeployArgs reads --signup closed and --signup open, and no other value', () => {
  assert.equal(parseDeployArgs(['--stage', 'dev-x', '--signup', 'open']).signup, 'open');
  assert.equal(parseDeployArgs(['--stage', 'dev-x', '--signup', 'closed']).signup, 'closed');
  for (const bad of ['Open', 'OPEN', 'on', 'true', 'closed,open', ' open', '']) {
    assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--signup', bad]), /--signup takes closed or open/, JSON.stringify(bad));
  }
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--signup', 'open', '--signup', 'closed']), /more than once/);
});

test('parseDeployArgs throws on an argument that it does not know', () => {
  for (const argv of [
    ['--stage', 'dev-x', '--confirm-prd'],
    ['--stage', 'dev-x', '--allow-replac'],
    ['--stage', 'dev-x', 'extra'],
    ['--stage', 'dev-x', '--dir', 'web/dist'],
    ['--stage=dev-x'],
  ]) {
    assert.throws(() => parseDeployArgs(argv), /not one that deploy.mjs knows/, argv.join(' '));
  }
});

test('parseDeployArgs throws on a missing stage, a bad stage, a missing value and a repeat', () => {
  assert.throws(() => parseDeployArgs([]), /--stage is missing/);
  assert.throws(() => parseDeployArgs(['--check']), /--stage is missing/);
  assert.throws(() => parseDeployArgs(['--stage', 'proto']), /stage/);
  assert.throws(() => parseDeployArgs(['--stage']), /needs a value/);
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--lat']), /needs a value/);
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--stage', 'prod']), /more than once/);
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--lat', '1', '--lat', '2']), /more than once/);
});

test('parseDeployArgs takes --stub for api and assist only, each once', () => {
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--stub', 'auth-trigger']), /--stub/);
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--stub', 'api,assist']), /--stub/);
  assert.throws(() => parseDeployArgs(['--stage', 'dev-x', '--stub', 'api', '--stub', 'api']), /more than once/);
});

test('parseReady takes api, weather and parse, each once', () => {
  assert.deepEqual(parseReady(undefined), []);
  assert.deepEqual(parseReady('api'), ['api']);
  assert.deepEqual(parseReady('api,weather,parse'), ['api', 'weather', 'parse']);
  for (const bad of ['', 'api,', 'assist', 'api weather', 'API', 'api,api']) {
    assert.throws(() => parseReady(bad), /--ready/, JSON.stringify(bad));
  }
});

// ------------------------------------------------------------------- webMode

const TEMPLATE_WITHOUT_WEB = 'Resources:\n  Table:\n    Type: AWS::DynamoDB::Table\nOutputs:\n  ApiUrl:\n    Value: x\n';
const TEMPLATE_WITH_WEB = `${TEMPLATE_WITHOUT_WEB}  WebUrl:\n    Value: y\n`;

test('webMode is absent when nothing asks for a web origin', () => {
  assert.equal(webMode({ templateText: TEMPLATE_WITHOUT_WEB, hadWebUrl: false, hasDeployWeb: false }), 'absent');
});

test('webMode is required when any one of the three tests holds', () => {
  assert.equal(webMode({ templateText: TEMPLATE_WITH_WEB, hadWebUrl: false, hasDeployWeb: false }), 'required');
  assert.equal(webMode({ templateText: TEMPLATE_WITHOUT_WEB, hadWebUrl: true, hasDeployWeb: false }), 'required');
  assert.equal(webMode({ templateText: TEMPLATE_WITHOUT_WEB, hadWebUrl: false, hasDeployWeb: true }), 'required');
  assert.equal(webMode({ templateText: TEMPLATE_WITH_WEB.replaceAll('\n', '\r\n'), hadWebUrl: false, hasDeployWeb: false }), 'required');
});

test('webMode reads WebUrl only as an output', () => {
  const asResource = 'Resources:\n  WebUrl:\n    Type: AWS::Logs::LogGroup\nOutputs:\n  ApiUrl:\n    Value: x\n';
  assert.equal(webMode({ templateText: asResource, hadWebUrl: false, hasDeployWeb: false }), 'absent');
  const commented = `${TEMPLATE_WITHOUT_WEB}#  WebUrl:\n`;
  assert.equal(webMode({ templateText: commented, hadWebUrl: false, hasDeployWeb: false }), 'absent');
});

test('webMode reads past a comment line in the Outputs section, at any indent', () => {
  const columnZero = 'Outputs:\n# The web origin.\n  WebUrl:\n    Value: y\n';
  assert.equal(webMode({ templateText: columnZero, hadWebUrl: false, hasDeployWeb: false }), 'required');
  const mixed = 'Outputs:\n  ApiUrl:\n    Value: x\n  # indented\n#\n  WebUrl:\n    Value: y\n';
  assert.equal(webMode({ templateText: mixed, hadWebUrl: false, hasDeployWeb: false }), 'required');
  const afterOutputs = 'Outputs:\n  ApiUrl:\n    Value: x\n# end\nMetadata:\n  WebUrl:\n    Value: y\n';
  assert.equal(webMode({ templateText: afterOutputs, hadWebUrl: false, hasDeployWeb: false }), 'absent');
});

// ------------------------------------------------------------ signUpMismatch

test('signUpMismatch gives a reason only when the run named a mode and the stack holds another', () => {
  for (const held of ['closed', 'open', undefined]) assert.equal(signUpMismatch(undefined, held), undefined);
  assert.equal(signUpMismatch('closed', 'closed'), undefined);
  assert.equal(signUpMismatch('open', 'open'), undefined);
  for (const [asked, held] of [['closed', 'open'], ['open', 'closed'], ['closed', undefined], ['open', 'Open']]) {
    assert.match(signUpMismatch(asked, held), new RegExp(`--signup ${asked}`), `${asked} against ${held}`);
  }
});

// -------------------------------------------------------------- readBackLine

const readBackBase = {
  sha: SHA,
  codeSha256: 'abc=',
  params: { AllowedEmailDomains: 'a.ac.in,b.ac.in', SignUpMode: 'open' },
};
const triggerEnv = {
  BUILD_SHA: SHA, ALLOWED_EMAIL_DOMAINS: 'a.ac.in,b.ac.in', SMOKE_EMAIL_DOMAIN: 'smoke.oddjobs.test', SIGN_UP_MODE: 'open',
};

test('readBackLine: the trigger line shows the build, the domain count, the smoke domain and the sign-up mode', () => {
  assert.deepEqual(readBackLine({ ...readBackBase, logicalId: 'PreSignUpFunction', variables: triggerEnv }), {
    line: 'deploy readback function=PreSignUpFunction buildSha=match codeSha256=abc= allowedEmailDomains=match domains=2 smokeEmailDomain=match signUpMode=open',
    bad: 0,
  });
});

test('readBackLine: the api line covers the two domain values, and the assist line the build alone', () => {
  const { SIGN_UP_MODE: _mode, ...apiEnv } = triggerEnv;
  assert.deepEqual(readBackLine({ ...readBackBase, logicalId: 'ApiFunction', variables: apiEnv }), {
    line: 'deploy readback function=ApiFunction buildSha=match codeSha256=abc= allowedEmailDomains=match domains=2 smokeEmailDomain=match',
    bad: 0,
  });
  assert.deepEqual(readBackLine({ ...readBackBase, logicalId: 'AssistFunction', variables: { BUILD_SHA: SHA } }), {
    line: 'deploy readback function=AssistFunction buildSha=match codeSha256=abc=',
    bad: 0,
  });
});

test('readBackLine counts each value that differs from what the stack holds', () => {
  const of = (logicalId, changed, params = readBackBase.params) =>
    readBackLine({ ...readBackBase, params, logicalId, variables: { ...triggerEnv, ...changed } });

  assert.match(of('PreSignUpFunction', { SIGN_UP_MODE: 'closed' }).line, / signUpMode=MISMATCH$/);
  assert.equal(of('PreSignUpFunction', { SIGN_UP_MODE: 'closed' }).bad, 1);
  assert.equal(of('PreSignUpFunction', { SIGN_UP_MODE: undefined }).bad, 1);
  assert.equal(of('PreSignUpFunction', {}, { AllowedEmailDomains: 'a.ac.in,b.ac.in' }).bad, 1);
  assert.equal(of('PreSignUpFunction', {}, { AllowedEmailDomains: 'a.ac.in,b.ac.in', SignUpMode: 'maybe' }).bad, 1);

  assert.match(of('ApiFunction', { ALLOWED_EMAIL_DOMAINS: 'a.ac.in' }).line, / allowedEmailDomains=MISMATCH domains=1 /);
  assert.equal(of('ApiFunction', { ALLOWED_EMAIL_DOMAINS: undefined }).bad, 1);
  assert.match(of('ApiFunction', { SMOKE_EMAIL_DOMAIN: 'example.org' }).line, / smokeEmailDomain=MISMATCH$/);
  assert.equal(of('PreSignUpFunction', { SMOKE_EMAIL_DOMAIN: undefined }).bad, 1);

  assert.match(of('AssistFunction', { BUILD_SHA: 'other' }).line, / buildSha=MISMATCH /);
  assert.equal(of('PreSignUpFunction', { BUILD_SHA: 'other', SIGN_UP_MODE: 'x', ALLOWED_EMAIL_DOMAINS: 'c.in' }).bad, 3);
  assert.match(
    readBackLine({ ...readBackBase, codeSha256: undefined, logicalId: 'AssistFunction', variables: triggerEnv }).line,
    /codeSha256=unknown$/,
  );
});

test('readBackLine never prints a domain', () => {
  const { line } = readBackLine({
    ...readBackBase,
    logicalId: 'PreSignUpFunction',
    variables: { ...triggerEnv, ALLOWED_EMAIL_DOMAINS: 'c.ac.in' },
  });
  assert.equal(/ac\.in|smoke\.oddjobs/.test(line), false);
});

// ---------------------------------------------------------------- stubSource

async function loadStub(service) {
  const module = await import(`data:text/javascript,${encodeURIComponent(stubSource(service))}`);
  return module.handler;
}

const stubEvent = (method, rawPath, tokenUse) => ({
  rawPath,
  requestContext: {
    requestId: 'req-1',
    http: { method },
    ...(tokenUse ? { authorizer: { jwt: { claims: { token_use: tokenUse, sub: 'u1' } } } } : {}),
  },
});

test('the stub answers as the deploy section says, and logs one JSON line per call', async (t) => {
  const lines = [];
  t.mock.method(process.stdout, 'write', (chunk) => {
    lines.push(String(chunk));
    return true;
  });
  const savedStage = process.env.STAGE;
  process.env.STAGE = 'dev-x';
  t.after(() => {
    if (savedStage === undefined) delete process.env.STAGE;
    else process.env.STAGE = savedStage;
  });

  const api = await loadStub('api');
  const assist = await loadStub('assist');

  const health = await api(stubEvent('GET', '/health'));
  const accessToken = await api(stubEvent('GET', '/v1/jobs', 'access'));
  const noClaims = await api(stubEvent('GET', '/v1/jobs'));
  const jobs = await api(stubEvent('GET', '/v1/jobs', 'id'));
  const weather = await assist(stubEvent('GET', '/v1/assist/weather', 'id'));
  const postHealth = await api(stubEvent('POST', '/health', 'id'));
  t.mock.restoreAll();

  assert.equal(health.statusCode, 200);
  assert.deepEqual(JSON.parse(health.body), { ok: true, stage: 'dev-x' });

  assert.equal(accessToken.statusCode, 401);
  assert.equal(JSON.parse(accessToken.body).error.code, 'UNAUTHENTICATED');
  assert.equal(noClaims.statusCode, 401);

  assert.equal(jobs.statusCode, 501);
  assert.deepEqual(JSON.parse(jobs.body), {
    error: { code: 'INTERNAL', message: 'api: not implemented', requestId: 'req-1' },
  });
  assert.equal(weather.statusCode, 501);
  assert.equal(JSON.parse(weather.body).error.message, 'assist: not implemented');
  assert.equal(postHealth.statusCode, 501);
  assert.equal(jobs.headers['content-type'], 'application/json');

  assert.equal(lines.length, 6);
  const { ms, ...logged } = JSON.parse(lines[3]);
  assert.deepEqual(logged, {
    event: 'http.request', requestId: 'req-1', stage: 'dev-x', method: 'GET', route: 'other', status: 501, stub: 'api',
  });
  assert.ok(Number.isInteger(ms) && ms >= 0, `ms=${ms}`);
  assert.equal(JSON.parse(lines[0]).route, 'GET /health');
  assert.equal(JSON.parse(lines[5]).route, 'other');
  for (const line of lines) assert.ok(line.endsWith('\n'));
});

test('the stub never logs the path, which can hold what a client typed', async (t) => {
  const lines = [];
  t.mock.method(process.stdout, 'write', (chunk) => {
    lines.push(String(chunk));
    return true;
  });
  const api = await loadStub('api');
  const assist = await loadStub('assist');
  await api(stubEvent('GET', '/v1/jobs/private@example.invalid', 'id'));
  await api(stubEvent('POST', '/v1/jobs/Asha%20Rao/notes', 'access'));
  await assist(stubEvent('GET', '/v1/assist/parse/buy-two-samosas', 'id'));
  await api(stubEvent('GET', '/health/private@example.invalid'));
  t.mock.restoreAll();

  assert.equal(lines.length, 4);
  for (const line of lines) {
    assert.equal(JSON.parse(line).route, 'other');
    assert.equal(/private|example\.invalid|Asha|samosas|\/v1/.test(line), false, line);
  }
});

test('stubSource exists for api and assist only', () => {
  assert.throws(() => stubSource('auth-trigger'), /api and assist/);
  assert.throws(() => stubSource("x'; process.exit(1); '"), /api and assist/);
});
