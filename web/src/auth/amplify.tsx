import { Amplify } from 'aws-amplify';
import { fetchAuthSession, signOut } from 'aws-amplify/auth';
import { Hub } from 'aws-amplify/utils';
import { lazy, Suspense } from 'react';

import { Splash } from '../components/Splash';
import type { Log } from '../lib/log';
import { createAmplifyPort } from './amplifyPort';
import type { AuthPort } from './port';

// A person who is already signed in never loads the sign-in screens.
const Screens = lazy(() => import('./AmplifySignIn'));

function SignIn() {
  return (
    <Suspense fallback={<Splash />}>
      <Screens />
    </Suspense>
  );
}

/** The sign-in against the pool of the environment (section 5.8). */
export function createAmplifyAuth(log: Log): AuthPort {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: import.meta.env.VITE_USER_POOL_ID,
        userPoolClientId: import.meta.env.VITE_USER_POOL_CLIENT_ID,
        loginWith: { email: true },
        signUpVerificationMethod: 'code',
        userAttributes: { name: { required: true } },
        // The password rule of UserPool in infra/template.yaml.
        passwordFormat: {
          minLength: 8,
          requireLowercase: true,
          requireNumbers: true,
          requireUppercase: false,
          requireSpecialCharacters: false,
        },
      },
    },
  });
  return createAmplifyPort(
    {
      fetchAuthSession,
      signOut: () => signOut(),
      onAuthEvent: (listener) => Hub.listen('auth', ({ payload }) => listener(payload.event)),
    },
    SignIn,
    log,
  );
}
