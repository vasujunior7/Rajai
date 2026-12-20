import type { ReactNode } from 'react';

import { TopBar } from './TopBar';

interface Props {
  /** The name of the screen in the top bar. The feed leaves it out. */
  title?: string;
  /** Where the back arrow goes, on a screen that was opened from another. */
  back?: string;
  wide?: boolean;
  children: ReactNode;
}

export function Screen({ title, back, wide, children }: Props) {
  return (
    <>
      <TopBar title={title} back={back} />
      <main className={wide ? 'rj-main rj-main--wide' : 'rj-main'}>{children}</main>
    </>
  );
}
