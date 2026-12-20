import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assistRoleProblems, guestSignUpProblems, guestTokenProblems } from './probe-rules.mjs';

// --------------------------------------------------------- assistRoleProblems

const TABLE = 'arn:aws:dynamodb:ap-southeast-2:000000000000:table/oddjobs-dev-x-Table-ABC';

const BOTH_CONDITIONS = {
  'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['WEATHER#*'] },
  Null: { 'dynamodb:LeadingKeys': 'false' },
};
const weather = (changed = {}) => ({
  Effect: 'Allow',
  Action: ['dynamodb:GetItem', 'dynamodb:PutItem'],
  Resource: TABLE,
  Condition: BOTH_CONDITIONS,
  ...changed,
});
const logs = { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource: '*' };
const policy = (...statements) => ({ Version: '2012-10-17', Statement: statements });
const withCondition = (condition) => assistRoleProblems([policy(weather({ Condition: condition }))], TABLE);

test('assistRoleProblems passes the statement of the template beside the log policy', () => {
  assert.deepEqual(assistRoleProblems([policy(weather()), policy(logs)], TABLE), []);
});

test('assistRoleProblems reads a single value where IAM returns no list', () => {
  const single = {
    Statement: weather({
      Condition: {
        Null: { 'dynamodb:LeadingKeys': ['false'] },
        'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': 'WEATHER#*' },
      },
    }),
  };
  assert.deepEqual(assistRoleProblems([single], TABLE), []);
  assert.deepEqual(withCondition({ ...BOTH_CONDITIONS, Null: { 'dynamodb:LeadingKeys': false } }), []);
});

test('assistRoleProblems refuses the statement without the Null condition, where a request with no key passes', () => {
  const problems = withCondition({ 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['WEATHER#*'] } });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /two conditions/);
});

test('assistRoleProblems refuses every other shape of the condition', () => {
  for (const condition of [
    undefined,
    {},
    { Null: { 'dynamodb:LeadingKeys': 'false' } },
    { ...BOTH_CONDITIONS, Null: { 'dynamodb:LeadingKeys': 'true' } },
    { ...BOTH_CONDITIONS, Null: { 'dynamodb:Attributes': 'false' } },
    { ...BOTH_CONDITIONS, Null: { 'dynamodb:LeadingKeys': 'false', 'dynamodb:Attributes': 'false' } },
    { ...BOTH_CONDITIONS, 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['WEATHER#*', 'JOB#*'] } },
    { ...BOTH_CONDITIONS, 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['*'] } },
    { ...BOTH_CONDITIONS, 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': [] } },
    { Null: BOTH_CONDITIONS.Null, 'ForAnyValue:StringLike': { 'dynamodb:LeadingKeys': ['WEATHER#*'] } },
    { Null: BOTH_CONDITIONS.Null, StringLike: { 'dynamodb:LeadingKeys': ['WEATHER#*'] } },
    { ...BOTH_CONDITIONS, StringEquals: { 'aws:RequestedRegion': 'ap-southeast-2' } },
    { ...BOTH_CONDITIONS, 'ForAllValues:StringLike': null },
  ]) {
    assert.equal(withCondition(condition).length, 1, JSON.stringify(condition));
  }
});

test('assistRoleProblems refuses another effect, action or resource', () => {
  const one = (changed) => assistRoleProblems([policy(weather(changed))], TABLE);
  assert.match(one({ Effect: 'Deny' })[0], /not an Allow/);
  assert.match(one({ Action: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'] })[0], /more than GetItem and PutItem/);
  assert.match(one({ Action: 'dynamodb:GetItem' })[0], /GetItem and PutItem/);
  assert.match(one({ Resource: [TABLE, `${TABLE}/index/*`] })[0], /table alone/);
  assert.match(one({ Resource: '*' })[0], /table alone/);
});

test('assistRoleProblems wants exactly one statement that names a DynamoDB action', () => {
  assert.match(assistRoleProblems([policy(logs)], TABLE)[0], /0 statements/);
  assert.match(assistRoleProblems([policy(weather(), weather())], TABLE)[0], /2 statements/);
  assert.match(assistRoleProblems([policy(weather()), policy(weather({ Action: 'dynamodb:Scan' }))], TABLE)[0], /2 statements/);
});

test('assistRoleProblems refuses a policy that it cannot read, NotAction and an action wildcard', () => {
  for (const unreadable of [null, undefined, 'text']) {
    assert.ok(assistRoleProblems([policy(weather()), unreadable], TABLE).includes('a policy could not be read'));
  }
  const notAction = { Effect: 'Allow', NotAction: 'iam:*', Resource: '*' };
  assert.ok(assistRoleProblems([policy(weather(), notAction)], TABLE).includes('a statement uses NotAction'));
  for (const action of ['*', 'dynamodb:*', 'DynamoDB:*']) {
    const wide = { Effect: 'Allow', Action: action, Resource: '*' };
    assert.ok(assistRoleProblems([policy(weather(), wide)], TABLE).includes('a statement allows every action'), action);
  }
});

// -------------------------------------------------------- guestSignUpProblems

const guestAnswer = { UserConfirmed: true, UserSub: 'sub-1' };
const guestUser = {
  UserStatus: 'CONFIRMED',
  UserAttributes: [{ Name: 'email', Value: 'probe@example.org' }, { Name: 'email_verified', Value: 'false' }],
};

test('guestSignUpProblems passes a confirmed user with no code sent and an unverified address', () => {
  assert.deepEqual(guestSignUpProblems({ answer: guestAnswer, user: guestUser }), []);
  const noFlag = { ...guestUser, UserAttributes: [{ Name: 'email', Value: 'probe@example.org' }] };
  assert.deepEqual(guestSignUpProblems({ answer: guestAnswer, user: noFlag }), []);
});

test('guestSignUpProblems names each thing that is wrong', () => {
  const delivery = { Destination: 'p***@e***', DeliveryMedium: 'EMAIL', AttributeName: 'email' };
  const verified = { ...guestUser, UserAttributes: [{ Name: 'email_verified', Value: 'true' }] };
  const cases = [
    [{ answer: { ...guestAnswer, UserConfirmed: false }, user: guestUser }, ['the sign-up did not confirm the user']],
    [{ answer: {}, user: guestUser }, ['the sign-up did not confirm the user']],
    [{ answer: { ...guestAnswer, CodeDeliveryDetails: delivery }, user: guestUser }, ['the sign-up sent a code']],
    [{ answer: guestAnswer, user: { ...guestUser, UserStatus: 'UNCONFIRMED' } }, ['the user is not CONFIRMED']],
    [{ answer: guestAnswer, user: undefined }, ['the user is not CONFIRMED']],
    [{ answer: guestAnswer, user: verified }, ['the address is marked verified']],
  ];
  for (const [input, expected] of cases) assert.deepEqual(guestSignUpProblems(input), expected);

  assert.equal(
    guestSignUpProblems({
      answer: { UserConfirmed: false, CodeDeliveryDetails: delivery },
      user: { ...verified, UserStatus: 'UNCONFIRMED' },
    }).length,
    4,
  );
});

// --------------------------------------------------------- guestTokenProblems

test('guestTokenProblems passes an ID token for the user of the sign-up whose address is not verified', () => {
  assert.deepEqual(guestTokenProblems({ userSub: 'sub-1', claims: { token_use: 'id', sub: 'sub-1', email_verified: false } }), []);
  assert.deepEqual(guestTokenProblems({ userSub: 'sub-1', claims: { token_use: 'id', sub: 'sub-1' } }), []);
});

test('guestTokenProblems names a token for another user and a token that says verified', () => {
  const other = 'the ID token is not for the user that the sign-up made';
  const verified = 'the ID token says that the address is verified';
  const notId = 'the token is not an ID token';
  const id = { token_use: 'id' };
  const cases = [
    [{ userSub: 'sub-1', claims: { ...id, sub: 'sub-2', email_verified: false } }, [other]],
    [{ userSub: 'sub-1', claims: { ...id, email_verified: false } }, [other]],
    // Two missing values are not a match.
    [{ userSub: undefined, claims: { ...id, email_verified: false } }, [other]],
    [{ userSub: '', claims: { ...id, sub: '', email_verified: false } }, [other]],
    [{ userSub: 'sub-1', claims: { ...id, sub: 'sub-1', email_verified: true } }, [verified]],
    [{ userSub: 'sub-1', claims: { ...id, sub: 'sub-1', email_verified: 'true' } }, [verified]],
    [{ userSub: 'sub-1', claims: { ...id, sub: 'sub-2', email_verified: true } }, [other, verified]],
    [{ userSub: 'sub-1', claims: undefined }, [other, notId]],
  ];
  for (const [input, expected] of cases) assert.deepEqual(guestTokenProblems(input), expected, JSON.stringify(input));
});

test('guestTokenProblems names an access token in the place of the ID token, and a token with no type', () => {
  const notId = 'the token is not an ID token';
  // An access token holds the same subject and no email_verified claim.
  assert.deepEqual(guestTokenProblems({ userSub: 'sub-1', claims: { token_use: 'access', sub: 'sub-1' } }), [notId]);
  assert.deepEqual(guestTokenProblems({ userSub: 'sub-1', claims: { sub: 'sub-1', email_verified: false } }), [notId]);
  assert.deepEqual(guestTokenProblems({ userSub: 'sub-1', claims: { token_use: 'ID', sub: 'sub-1' } }), [notId]);
});
