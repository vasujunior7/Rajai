import { createElement } from 'react';
import { z } from 'zod';

import type { Log } from '../lib/log';
import { DevSignIn } from './DevSignIn';
import type { AuthPort, AuthState } from './port';

/** The answer of the mock server's own route. It is not part of the contract. */
const Personas = z.object({
  personas: z.array(z.object({ sub: z.string(), name: z.string(), board: z.string(), token: z.string() })),
});

export interface Person {
  sub: string;
  name: string;
  board: string;
}

export interface MockPort extends AuthPort {
  people: () => Promise<Person[]>;
  signInAs: (sub: string) => Promise<void>;
}

interface Options {
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  log: Log;
}

const CHOSEN = 'rajai.dev.person';
const SIGNED_OUT: AuthState = { status: 'signedOut' };

/**
 * The sign-in for development. It signs in as one of the people of the mock
 * server, and it is loaded only by `npm run dev` in mock mode.
 */
export function createMockPort({ baseUrl, fetch, storage, log }: Options): MockPort {
  const listeners = new Set<(state: AuthState) => void>();

  // Asked again on each read: the storage holds who was chosen and never a token.
  const personas = () =>
    fetch(`${baseUrl}/__mock/personas`)
      .then((response) => response.json())
      .then((body) => Personas.parse(body).personas)
      .catch(() => []);

  const chosen = async () => {
    const sub = storage.getItem(CHOSEN);
    return sub === null ? undefined : (await personas()).find((person) => person.sub === sub);
  };

  async function state(): Promise<AuthState> {
    const person = await chosen();
    return person === undefined ? SIGNED_OUT : { status: 'signedIn', viewer: { sub: person.sub, name: person.name } };
  }

  async function change(signedIn: boolean) {
    log({ event: 'auth.change', mode: 'mock', signedIn });
    const current = await state();
    for (const listener of listeners) listener(current);
  }

  const port: MockPort = {
    mode: 'mock',
    state,
    getToken: async () => (await chosen())?.token,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    signOut: () => {
      storage.removeItem(CHOSEN);
      return change(false);
    },
    people: async () => (await personas()).map(({ sub, name, board }) => ({ sub, name, board })),
    signInAs: (sub) => {
      storage.setItem(CHOSEN, sub);
      return change(true);
    },
    SignIn: () => createElement(DevSignIn, { port }),
  };
  return port;
}
