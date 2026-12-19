// Seeded users for the probe and the smoke script. A password and a token stay
// in memory. Each one is a process argument of the AWS CLI for a moment, on
// the machine that runs the script, and each password changes on every run.

import { randomBytes } from 'node:crypto';

import { aws } from './aws.mjs';
import { decodeJwtPayload } from './util.mjs';

// Creates the user only when it is missing. SUPPRESS stops Cognito from
// sending an invitation, so no email leaves the pool.
export async function ensureUser(poolId, email, name) {
  try {
    await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', email]);
    return;
  } catch (error) {
    if (error.name !== 'UserNotFoundException') throw error;
  }
  await aws([
    'cognito-idp', 'admin-create-user',
    '--user-pool-id', poolId,
    '--username', email,
    '--message-action', 'SUPPRESS',
    '--user-attributes', JSON.stringify([
      { Name: 'email', Value: email },
      { Name: 'email_verified', Value: 'true' },
      { Name: 'name', Value: name },
    ]),
  ]);
}

// A new random password for a smoke user. Nothing stores it. The prefix gives
// the lower-case letter and the digit that the pool asks for.
export function randomPassword() {
  return `pw1${randomBytes(24).toString('hex')}`;
}

// Sets a new random password and signs the user in through the admin API.
export async function signIn(poolId, clientId, email) {
  const password = randomPassword();
  await aws([
    'cognito-idp', 'admin-set-user-password',
    '--user-pool-id', poolId,
    '--username', email,
    '--password', password,
    '--permanent',
  ]);
  const answer = await aws([
    'cognito-idp', 'admin-initiate-auth',
    '--user-pool-id', poolId,
    '--client-id', clientId,
    '--auth-flow', 'ADMIN_USER_PASSWORD_AUTH',
    '--auth-parameters', JSON.stringify({ USERNAME: email, PASSWORD: password }),
  ]);
  const idToken = answer?.AuthenticationResult?.IdToken;
  const accessToken = answer?.AuthenticationResult?.AccessToken;
  if (typeof idToken !== 'string' || typeof accessToken !== 'string') {
    const error = new Error('Cognito answered the sign-in without tokens');
    error.name = 'SignInFailed';
    throw error;
  }
  return { idToken, accessToken, sub: String(decodeJwtPayload(idToken).sub) };
}
