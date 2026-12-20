// The decisions of scripts/probe-platform.mjs that need no AWS call, as pure
// functions. Each returns the list of what is wrong, and an empty list passes.

import { isDeepStrictEqual } from 'node:util';

export const WEATHER_ONLY = ['dynamodb:GetItem', 'dynamodb:PutItem'];

// ForAllValues is also true for a request that names no key at all, so the
// statement needs the Null condition beside it.
const WEATHER_KEYS_ONLY = {
  'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['WEATHER#*'] },
  Null: { 'dynamodb:LeadingKeys': ['false'] },
};

const asList = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

// IAM returns one value as a string and several as a list. This gives every
// value as a list of strings, so that the two forms compare equal.
function conditionAsLists(condition) {
  return Object.fromEntries(
    Object.entries(condition ?? {}).map(([operator, keys]) => [
      operator,
      Object.fromEntries(Object.entries(keys ?? {}).map(([key, values]) => [key, asList(values).map(String)])),
    ]),
  );
}

// The static form of probe check 21. `documents` holds every inline and
// attached policy document of the assist role.
export function assistRoleProblems(documents, tableArn) {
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
    return problems;
  }

  const [statement] = dynamo;
  const actions = asList(statement.Action).map(String).sort();
  if (statement.Effect !== 'Allow') problems.push('the DynamoDB statement is not an Allow');
  if (!isDeepStrictEqual(actions, [...WEATHER_ONLY].sort())) problems.push('the DynamoDB statement allows more than GetItem and PutItem');
  if (!isDeepStrictEqual(asList(statement.Resource), [tableArn])) problems.push('the DynamoDB statement is not on the table alone');
  if (!isDeepStrictEqual(conditionAsLists(statement.Condition), WEATHER_KEYS_ONLY)) {
    problems.push('the DynamoDB statement does not hold exactly the two conditions on dynamodb:LeadingKeys: like WEATHER#*, and not null');
  }
  return problems;
}

// What must hold after a public sign-up on an open stage. `answer` is what
// sign-up returned, and `user` is what admin-get-user returned after it.
export function guestSignUpProblems({ answer, user }) {
  const problems = [];
  if (answer?.UserConfirmed !== true) problems.push('the sign-up did not confirm the user');
  if (answer?.CodeDeliveryDetails !== undefined) problems.push('the sign-up sent a code');
  if (user?.UserStatus !== 'CONFIRMED') problems.push('the user is not CONFIRMED');
  // Nobody proved that the person owns the address, so the pool must not
  // say that it is verified.
  const verified = (user?.UserAttributes ?? []).find((attribute) => attribute.Name === 'email_verified')?.Value;
  if (verified === 'true') problems.push('the address is marked verified');
  return problems;
}
