import { log } from '../lib/log';
import type { AuthPort } from './port';

let loaded: Promise<AuthPort> | undefined;

/**
 * Loads the sign-in of this build. `import.meta.env.DEV` is the constant
 * `false` in a production build, so the development sign-in is not in it.
 */
export function loadAuth(): Promise<AuthPort> {
  loaded ??=
    import.meta.env.DEV && import.meta.env.VITE_AUTH_MODE === 'mock'
      ? import('./mock').then(({ createMockPort }) =>
          createMockPort({
            baseUrl: import.meta.env.VITE_API_URL,
            fetch: globalThis.fetch.bind(globalThis),
            storage: localStorage,
            log,
          }),
        )
      : import('./amplify').then(({ createAmplifyAuth }) => createAmplifyAuth(log));
  return loaded;
}
