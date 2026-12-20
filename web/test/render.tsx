import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { createClient } from '../src/api/client';
import { AppProvider } from '../src/app/context';

/**
 * Renders one screen as the app does: signed in as Ravi, inside a router, with the real client on a given fetch.
 * A screen that reads a part of its address names the pattern in `route`, as `/jobs/:id`.
 */
export function renderScreen(screen: ReactElement, fetch: typeof globalThis.fetch, path = '/', route = '*') {
  const client = createClient({ baseUrl: 'https://api.example.test', getToken: async () => 'h.ravi.s', log: () => {}, fetch });
  const signOut = async () => {};
  const router = createMemoryRouter([{ path: route, element: screen }], { initialEntries: [path] });
  return render(
    <AppProvider value={{ client, viewer: { sub: 'sub-ravi', name: 'Ravi' }, signOut }}>
      <RouterProvider router={router} />
    </AppProvider>,
  );
}
