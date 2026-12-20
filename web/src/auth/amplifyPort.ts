import type { ComponentType } from 'react';

import type { Log } from '../lib/log';
import type { AuthPort, AuthState } from './port';

interface Jwt {
  toString: () => string;
  payload: Record<string, unknown>;
}

/** What the port needs from Amplify, so a test can stand in for it. */
export interface AmplifyDeps {
  fetchAuthSession: () => Promise<{ tokens?: { idToken?: Jwt } }>;
  signOut: () => Promise<void>;
  /** Calls the listener with the name of each event of the auth channel. */
  onAuthEvent: (listener: (event: string) => void) => () => void;
}

const CHANGES = ['signedIn', 'signedOut', 'tokenRefresh_failure'];

export function createAmplifyPort(deps: AmplifyDeps, SignIn: ComponentType, log: Log): AuthPort {
  const listeners = new Set<(state: AuthState) => void>();
  let knownSignedIn: boolean | undefined;

  // The API reads `email` from the claims, and only the ID token carries it (section 5.4).
  const idToken = () =>
    deps
      .fetchAuthSession()
      .then((session) => session.tokens?.idToken)
      .catch(() => undefined);

  async function read(): Promise<AuthState> {
    const payload = (await idToken())?.payload;
    if (typeof payload?.sub !== 'string') return { status: 'signedOut' };
    return { status: 'signedIn', viewer: { sub: payload.sub, name: typeof payload.name === 'string' ? payload.name : '' } };
  }

  deps.onAuthEvent(async (event) => {
    if (!CHANGES.includes(event)) return;
    const current = await read();
    const signedIn = current.status === 'signedIn';
    if (signedIn !== knownSignedIn) log({ event: 'auth.change', mode: 'amplify', signedIn });
    knownSignedIn = signedIn;
    for (const listener of listeners) listener(current);
  });

  return {
    mode: 'amplify',
    state: async () => {
      const current = await read();
      knownSignedIn = current.status === 'signedIn';
      return current;
    },
    getToken: async () => (await idToken())?.toString(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    signOut: () => deps.signOut(),
    SignIn,
  };
}
