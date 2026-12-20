import { useEffect, useMemo, useState } from 'react';
import { RouterProvider } from 'react-router';

import { createClient } from './api/client';
import { AppProvider } from './app/context';
import { loadAuth } from './auth';
import type { AuthPort, AuthState, Viewer } from './auth/port';
import { Splash } from './components/Splash';
import { log } from './lib/log';
import { clearPlace } from './place/usePlace';
import { createAppRouter } from './router';

export function App() {
  const [session, setSession] = useState<{ port: AuthPort; state: AuthState }>();

  useEffect(() => {
    let live = true;
    let leave = () => {};
    void loadAuth().then(async (port) => {
      let state = await port.state();
      if (!live) return;
      setSession({ port, state });
      leave = port.subscribe((next) => {
        if (state.status === 'signedIn' && next.status === 'signedOut') clearPlace(state.viewer.sub);
        state = next;
        setSession({ port, state });
      });
    });
    return () => {
      live = false;
      leave();
    };
  }, []);

  if (!session) return <Splash />;
  if (session.state.status === 'signedOut') return <session.port.SignIn />;
  return <SignedIn key={session.state.viewer.sub} port={session.port} viewer={session.state.viewer} />;
}

function SignedIn({ port, viewer }: { port: AuthPort; viewer: Viewer }) {
  const client = useMemo(() => createClient({ baseUrl: import.meta.env.VITE_API_URL, getToken: port.getToken, log }), [port]);
  const router = useMemo(createAppRouter, []);
  const app = useMemo(() => ({ client, viewer, signOut: port.signOut }), [client, viewer, port]);

  return (
    <AppProvider value={app}>
      <RouterProvider router={router} />
    </AppProvider>
  );
}
