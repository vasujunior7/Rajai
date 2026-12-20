import type { ComponentType } from 'react';

/** The person who is signed in, as the API will see them. */
export interface Viewer {
  /** The `sub` claim. It is the `viewerId` that `nextActions` takes. */
  sub: string;
  /** The `name` claim. Shown on screen and never logged. */
  name: string;
}

export type AuthState = { status: 'signedOut' } | { status: 'signedIn'; viewer: Viewer };

/**
 * The one way the app learns who is signed in and gets a token for the API.
 * Amplify implements it for a real pool, and the development sign-in
 * implements it for the mock server.
 */
export interface AuthPort {
  readonly mode: 'amplify' | 'mock';
  /** Reads who is signed in now. It restores a session and never throws. */
  state: () => Promise<AuthState>;
  /** The ID token to send as the bearer, or undefined when nobody is signed in. */
  getToken: () => Promise<string | undefined>;
  /** Tells the listener each time the state changes. Returns how to leave. */
  subscribe: (listener: (state: AuthState) => void) => () => void;
  signOut: () => Promise<void>;
  /** The screen a signed-out person sees. */
  SignIn: ComponentType;
}
