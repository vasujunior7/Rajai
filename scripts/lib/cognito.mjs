// Seeded users for the probe and the smoke script. A password and a token stay
// in memory. Each one is a process argument of the AWS CLI for a moment, on
// the machine that runs the script, and each password changes on every run.

import { randomBytes } from 'node:crypto';

import { aws } from './aws.mjs';
import { decodeJwtPayload } from './util.mjs';

// Creates the user only when it is missing, and returns true when it did.
// SUPPRESS stops Cognito from sending an invitation, so no email leaves the
// pool.
export async function ensureUser(poolId, email, name) {
  try {
    await aws(['cognito-idp', 'admin-get-user', '--user-pool-id', poolId, '--username', email]);
    return false;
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
  return true;
}

// Deletes the user. A user that is not there is fine, because the caller
// wants only that no such user is left.
export async function removeUser(poolId, email) {
  try {
    await aws(['cognito-idp', 'admin-delete-user', '--user-pool-id', poolId, '--username', email]);
  } catch (error) {
    if (error.name !== 'UserNotFoundException') throw error;
  }
}

// A new random password for a smoke user. Nothing stores it. The prefix gives
// the lower-case letter and the digit that the pool asks for.
export function randomPassword() {
  return `pw1${randomBytes(24).toString('hex')}`;
}

// Sets a new random password and signs the user in with it.
export async function signIn(poolId, clientId, email) {
  const password = randomPassword();
  await aws([
    'cognito-idp', 'admin-set-user-password',
    '--user-pool-id', poolId,
    '--username', email,
    '--password', password,
    '--permanent',
  ]);
  return signInWithPassword(poolId, clientId, email, password);
}

// Signs the user in through the admin API with the password that the user
// has. It changes nothing about the user, so it also proves that a user who
// just signed up can sign in.
export async function signInWithPassword(poolId, clientId, email, password) {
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

// Remembers which users this run's own create or sign-up call made, so that a
// cleanup deletes those and never a row that was in the pool before. Such a
// row belongs to someone else. `remove` deletes one user by its address.
export function ownUsers(remove) {
  const made = new Set();
  return {
    // Runs the create or sign-up call for `email`. The user counts as made
    // only once that call succeeded.
    async make(email, call) {
      const answer = await call();
      made.add(email);
      return answer;
    },
    // Runs `work` and then deletes `email` if this run made it, also when
    // `work` threw.
    async thenRemove(email, work) {
      try {
        return await work();
      } finally {
        if (made.delete(email)) await remove(email);
      }
    },
  };
}
