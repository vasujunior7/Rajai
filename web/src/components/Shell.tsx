import { Outlet, ScrollRestoration } from 'react-router';

import { Loading } from './Loading';
import { TabBar } from './TabBar';

export function Shell() {
  return (
    <div className="rj-app rj-shell">
      <Outlet />
      <TabBar />
      <ScrollRestoration />
    </div>
  );
}

/** Shown while the code of the first route loads. */
export function ShellLoading() {
  return (
    <div className="rj-app">
      <main className="rj-main">
        <Loading label="Opening Rajai" />
      </main>
    </div>
  );
}
