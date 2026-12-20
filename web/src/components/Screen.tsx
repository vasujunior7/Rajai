import type { ReactNode } from 'react';

import { TopBar } from './TopBar';

interface Props {
  /** The name of the screen in the top bar. The feed leaves it out. */
  title?: string;
  /** Where the back arrow goes, on a screen that was opened from another. */
  back?: string;
  children: ReactNode;
}

/** The layout of one route: the top bar and the body. The tab bar comes from the shell. */
export function Screen({ title, back, children }: Props) {
  return (
    <>
      <TopBar title={title} back={back} />
      <main className="rj-main">{children}</main>
    </>
  );
}
