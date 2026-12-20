import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App';
import * as auth from '../src/auth';
import type { AuthPort, AuthState } from '../src/auth/port';
import { usePlace } from '../src/place/usePlace';
import { Component as Feed } from '../src/routes/Feed';
import { job, json } from './fixtures';
import { renderScreen } from './render';

const open = { ...job, deadline: new Date(Date.now() + 42 * 60_000).toISOString() };
const board = () => vi.fn<typeof globalThis.fetch>(async () => json(200, { jobs: [open], nextCursor: null }));
const queries = (fetch: ReturnType<typeof board>) => fetch.mock.calls.map(([input]) => new URL(String(input)).search);
/** The board reads only. The board route also reads the weather, which has its own tests. */
const jobReads = (fetch: ReturnType<typeof board>) =>
  fetch.mock.calls.map(([input]) => new URL(String(input))).filter((url) => url.pathname === '/v1/jobs').map((url) => url.search);

type Lookup = (found: (position: { coords: { latitude: number; longitude: number } }) => void, failed: (error: { code: number }) => void) => void;

function browserFinds(lookup: Lookup) {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: vi.fn(lookup) } });
}

const EXACT = { latitude: 28.613912, longitude: 77.209021 };

describe('the one question about the place', () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    logged = vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'geolocation');
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('asks on the board, says why and what is kept, and offers two choices', async () => {
    renderScreen(<Feed />, board());

    expect(await screen.findByRole('heading', { name: 'See the jobs nearest to you first' })).toBeInTheDocument();
    expect(screen.getByText('Rajai keeps a rough spot, about a kilometre wide, and never your exact place.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use my place' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('keeps a no, stops asking, and sends no place', async () => {
    const fetch = board();
    const first = renderScreen(<Feed />, fetch);
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));

    expect(screen.queryByRole('button', { name: 'Use my place' })).not.toBeInTheDocument();
    expect(screen.getByText('Newest jobs first.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('rajai.place.sub-ravi')!)).toEqual({ choice: 'no' });
    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(queries(fetch)).toEqual(['']);

    first.unmount();
    renderScreen(<Feed />, fetch);
    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use my place' })).not.toBeInTheDocument();
  });

  it('rounds the place to two decimals the moment it arrives, and keeps, sends and logs nothing more exact', async () => {
    browserFinds((found) => found({ coords: EXACT }));
    const fetch = board();
    renderScreen(<Feed />, fetch);
    await userEvent.click(await screen.findByRole('button', { name: 'Use my place' }));

    expect(await screen.findByText('Nearest jobs first, from your rough spot.')).toBeInTheDocument();
    expect(localStorage.length).toBe(1);
    expect(JSON.parse(localStorage.getItem('rajai.place.sub-ravi')!)).toEqual({ choice: 'yes', lat: 28.61, lon: 77.21 });
    await waitFor(() => expect(queries(fetch).at(-1)).toBe('?lat=28.61&lon=77.21'));

    const written = [localStorage.getItem('rajai.place.sub-ravi'), ...queries(fetch), ...logged.mock.calls.map((call: unknown[]) => JSON.stringify(call))].join(' ');
    expect(written).not.toMatch(/28\.613|77\.209/);
    expect(logged.mock.calls.map((call: unknown[]) => JSON.stringify(call)).join(' ')).not.toMatch(/28\.61|77\.21/);
  });

  it('keeps the place with its viewer and forgets it after sign-out', async () => {
    const ravi: AuthState = { status: 'signedIn', viewer: { sub: 'sub-ravi', name: 'Ravi' } };
    const meera: AuthState = { status: 'signedIn', viewer: { sub: 'sub-meera', name: 'Meera' } };
    let notify: (state: AuthState) => void = () => {};
    const port: AuthPort = {
      mode: 'mock',
      state: async () => ravi,
      getToken: async () => 'h.mock.s',
      subscribe: (listener) => {
        notify = listener;
        return () => {};
      },
      signOut: async () => notify({ status: 'signedOut' }),
      SignIn: () => <button onClick={() => notify(ravi)}>Sign back in</button>,
    };
    const fetch = board();
    vi.stubEnv('VITE_API_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(auth, 'loadAuth').mockResolvedValue(port);
    browserFinds((found) => found({ coords: EXACT }));
    render(<App />);

    const question = { name: 'See the jobs nearest to you first' };
    await userEvent.click(await screen.findByRole('button', { name: 'Use my place' }));
    await waitFor(() => expect(queries(fetch).at(-1)).toBe('?lat=28.61&lon=77.21'));

    fetch.mockClear();
    act(() => notify(meera));
    expect(await screen.findByRole('heading', question)).toBeInTheDocument();
    await waitFor(() => expect(jobReads(fetch)).toEqual(['']));
    expect(queries(fetch).every((query) => query === '')).toBe(true);

    act(() => notify(ravi));
    expect(await screen.findByText('Nearest jobs first, from your rough spot.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Your account, Ravi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('button', { name: 'Sign back in' });
    expect(localStorage.length).toBe(0);

    fetch.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Sign back in' }));
    expect(await screen.findByRole('heading', question)).toBeInTheDocument();
    await waitFor(() => expect(jobReads(fetch)).toEqual(['']));
    expect(queries(fetch).every((query) => query === '')).toBe(true);

    let found!: Parameters<Lookup>[0];
    browserFinds((onFound) => { found = onFound; });
    await userEvent.click(screen.getByRole('button', { name: 'Use my place' }));
    await userEvent.click(screen.getByRole('button', { name: 'Your account, Ravi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('button', { name: 'Sign back in' });
    act(() => found({ coords: EXACT }));
    expect(localStorage.length).toBe(0);
  });

  it('leaves a working board when the browser refuses', async () => {
    browserFinds((_found, failed) => failed({ code: 1 }));
    const fetch = board();
    renderScreen(<Feed />, fetch);
    await userEvent.click(await screen.findByRole('button', { name: 'Use my place' }));

    expect(await screen.findByText("Couldn't find your place, so the newest jobs come first.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(queries(fetch).every((query) => query === '')).toBe(true);
    expect(JSON.parse(localStorage.getItem('rajai.place.sub-ravi')!)).toEqual({ choice: 'no' });
  });

  it('leaves a working board when the lookup finds nothing in time, and logs why without a place', async () => {
    browserFinds((_found, failed) => failed({ code: 3 }));
    const fetch = board();
    renderScreen(<Feed />, fetch);
    await userEvent.click(await screen.findByRole('button', { name: 'Use my place' }));

    expect(await screen.findByText("Couldn't find your place, so the newest jobs come first.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(queries(fetch).every((query) => query === '')).toBe(true);
    const lines: Record<string, unknown>[] = logged.mock.calls.map((call: unknown[]) => JSON.parse(String(call[0])));
    expect(lines).toContainEqual(expect.objectContaining({ event: 'place.answer', answer: 'no', lookup: 'failed' }));
    expect(lines.filter((line) => 'lat' in line || 'lon' in line)).toEqual([]);
  });

  it('leaves a working board when the browser has no way to look a place up', async () => {
    const fetch = board();
    renderScreen(<Feed />, fetch);
    await userEvent.click(await screen.findByRole('button', { name: 'Use my place' }));

    expect(await screen.findByText("Couldn't find your place, so the newest jobs come first.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(queries(fetch).every((query) => query === '')).toBe(true);
  });

  it('lets the person change the answer later, from a small line on the board', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.61, lon: 77.21 }));
    const fetch = board();
    renderScreen(<Feed />, fetch);
    expect(await screen.findByText('Nearest jobs first, from your rough spot.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop using my place' }));

    expect(await screen.findByText('Newest jobs first.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('rajai.place.sub-ravi')!)).toEqual({ choice: 'no' });
    await waitFor(() => expect(queries(fetch).at(-1)).toBe(''));
    expect(queries(fetch)[0]).toBe('?lat=28.61&lon=77.21');
  });

  it('gives a later screen the place through one hook, rounded even if what was kept is more exact', () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: EXACT.latitude, lon: EXACT.longitude }));
    const { result } = renderHook(() => usePlace('sub-ravi'));

    expect(result.current.answer).toBe('yes');
    expect(result.current.place).toEqual({ lat: 28.61, lon: 77.21 });
  });

  it('reads anything it cannot understand as no answer yet', () => {
    localStorage.setItem('rajai.place.sub-ravi', '{"choice":"yes","lat":"north"}');
    const { result } = renderHook(() => usePlace('sub-ravi'));

    expect(result.current.answer).toBe('unasked');
    expect(result.current.place).toBeUndefined();
  });
});
