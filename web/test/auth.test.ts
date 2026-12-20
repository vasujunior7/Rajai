import { describe, expect, it, vi } from 'vitest';

import { createAmplifyPort, type AmplifyDeps } from '../src/auth/amplifyPort';
import { createMockPort } from '../src/auth/mock';
import type { AuthPort, AuthState } from '../src/auth/port';
import type { LogLine } from '../src/lib/log';
import { json } from './fixtures';

const asha = { sub: 'sub-asha', name: 'Asha', email: 'asha@campus.example', board: 'campus.example', token: 'h.asha-id-token.s' };
const sam = { sub: 'sub-sam', name: 'Sam', email: 'sam@mail.example', board: 'open', token: 'h.sam-id-token.s' };

interface Harness {
  port: AuthPort;
  lines: LogLine[];
  /** Signs Asha in the way a person would on this implementation's screen. */
  signIn: () => Promise<void>;
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function mockHarness(storage = memoryStorage(), fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, { personas: [asha, sam] }))) {
  const lines: LogLine[] = [];
  const port = createMockPort({ baseUrl: 'http://127.0.0.1:8787', fetch, storage, log: (line) => lines.push(line) });
  return { port, lines, signIn: () => port.signInAs(asha.sub), fetch, storage };
}

/** Amplify, reduced to what the port reads from it: a session, a sign-out and the auth events. */
function amplifyHarness() {
  const lines: LogLine[] = [];
  let signedIn = false;
  let emit: (event: string) => void = () => {};
  const deps: AmplifyDeps = {
    fetchAuthSession: async () =>
      signedIn
        ? {
            tokens: {
              idToken: { toString: () => asha.token, payload: { sub: asha.sub, name: asha.name, email: asha.email, token_use: 'id' } },
              accessToken: { toString: () => 'h.asha-access-token.s', payload: { sub: asha.sub, token_use: 'access' } },
            },
          }
        : {},
    signOut: async () => {
      signedIn = false;
      emit('signedOut');
    },
    onAuthEvent: (listener) => {
      emit = listener;
      return () => {
        emit = () => {};
      };
    },
  };
  const port = createAmplifyPort(deps, () => null, (line) => lines.push(line));
  // Resolves once the port has heard the event, as a person sees the screen change.
  const signIn = async () => {
    signedIn = true;
    emit('signedIn');
    await port.state();
  };
  return {
    port,
    lines,
    signIn,
    deps,
    fire: (event: string) => emit(event),
    expire: () => {
      signedIn = false;
    },
  };
}

const signedInAsAsha: AuthState = { status: 'signedIn', viewer: { sub: asha.sub, name: asha.name } };

describe.each<[string, () => Harness]>([
  ['the development sign-in', mockHarness],
  ['the Amplify sign-in', amplifyHarness],
])('%s keeps the sign-in interface', (_name, make) => {
  it('starts signed out, with no token', async () => {
    const { port } = make();
    expect(await port.state()).toEqual({ status: 'signedOut' });
    expect(await port.getToken()).toBeUndefined();
  });

  it('gives the ID token and the viewer of the person who signed in, and tells a listener', async () => {
    const { port, signIn } = make();
    const heard: AuthState[] = [];
    port.subscribe((state) => heard.push(state));

    await signIn();

    await vi.waitFor(() => expect(heard).toEqual([signedInAsAsha]));
    expect(await port.state()).toEqual(signedInAsAsha);
    expect(await port.getToken()).toBe(asha.token);
  });

  it('is signed out after a sign-out, and tells a listener', async () => {
    const { port, signIn } = make();
    await signIn();
    const heard: AuthState[] = [];
    port.subscribe((state) => heard.push(state));

    await port.signOut();

    await vi.waitFor(() => expect(heard).toEqual([{ status: 'signedOut' }]));
    expect(await port.state()).toEqual({ status: 'signedOut' });
    expect(await port.getToken()).toBeUndefined();
  });

  it('stops telling a listener that left', async () => {
    const { port, signIn } = make();
    const heard: AuthState[] = [];
    const leave = port.subscribe((state) => heard.push(state));
    leave();

    await signIn();
    await port.state();

    expect(heard).toEqual([]);
  });

  it('logs each sign-in change, and no token, name or email address', async () => {
    const { port, signIn, lines } = make();
    await signIn();
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    await port.signOut();
    await vi.waitFor(() => expect(lines).toHaveLength(2));

    expect(lines).toEqual([
      { event: 'auth.change', mode: port.mode, signedIn: true },
      { event: 'auth.change', mode: port.mode, signedIn: false },
    ]);
  });
});

describe('the development sign-in', () => {
  it('lists the people of the mock server', async () => {
    const { port, fetch } = mockHarness();
    expect(await port.people()).toEqual([
      { sub: asha.sub, name: asha.name, board: asha.board },
      { sub: sam.sub, name: sam.name, board: sam.board },
    ]);
    expect(String(fetch.mock.calls[0]![0])).toBe('http://127.0.0.1:8787/__mock/personas');
  });

  it('is still that person after a reload, and keeps no token in storage', async () => {
    const first = mockHarness();
    await first.signIn();

    const reloaded = mockHarness(first.storage);

    expect(await reloaded.port.state()).toEqual(signedInAsAsha);
    expect(await reloaded.port.getToken()).toBe(asha.token);
    expect(first.storage.getItem('rajai.dev.person')).toBe(asha.sub);
  });

  it('is signed out, and does not throw, when the mock server is not running', async () => {
    const storage = memoryStorage();
    storage.setItem('rajai.dev.person', asha.sub);
    const { port } = mockHarness(storage, vi.fn<typeof globalThis.fetch>(() => Promise.reject(new TypeError('Failed to fetch'))));

    expect(await port.state()).toEqual({ status: 'signedOut' });
    expect(await port.people()).toEqual([]);
  });
});

describe('the Amplify sign-in', () => {
  it('sends the ID token, never the access token, because the API reads the email claim', async () => {
    const { port, signIn } = amplifyHarness();
    await signIn();
    expect(await port.getToken()).toBe('h.asha-id-token.s');
  });

  it('is signed out, and does not throw, when the session cannot be read', async () => {
    const { port, deps } = amplifyHarness();
    deps.fetchAuthSession = () => Promise.reject(new Error('refresh failed'));
    expect(await port.state()).toEqual({ status: 'signedOut' });
    expect(await port.getToken()).toBeUndefined();
  });

  it('is signed out when a token refresh fails', async () => {
    const { port, signIn, expire, fire } = amplifyHarness();
    await signIn();
    const heard: AuthState[] = [];
    port.subscribe((state) => heard.push(state));

    expire();
    fire('tokenRefresh_failure');

    await vi.waitFor(() => expect(heard).toEqual([{ status: 'signedOut' }]));
  });
});
