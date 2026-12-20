import { Outlet } from 'react-router';

import { Loading } from './Loading';
import { TabBar } from './TabBar';

/** What every signed-in route shares: the phone-wide column and the tab bar. */
export function Shell() {
  return (
    <div className="rj-app">
      <Outlet />
      <TabBar />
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
