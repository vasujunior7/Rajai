import { createContext, useContext, type ReactNode } from 'react';

import type { Client } from '../api/client';
import type { Viewer } from '../auth/port';

interface App {
  client: Client;
  viewer: Viewer;
  signOut: () => Promise<void>;
}

const AppContext = createContext<App | undefined>(undefined);

export function AppProvider({ value, children }: { value: App; children: ReactNode }) {
  return <AppContext value={value}>{children}</AppContext>;
}

function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('This component needs an AppProvider above it.');
  return app;
}

/** The typed client of the API. Every function resolves to data or to one ApiError. */
export const useApi = () => useApp().client;

/** The person who is signed in. `viewer.sub` is the `viewerId` of `nextActions`. */
export const useViewer = () => useApp().viewer;

export const useSignOut = () => useApp().signOut;
