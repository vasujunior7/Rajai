import type { ReactNode } from 'react';

import { Buti } from './Icons';

/** What a screen shows when it has nothing to list: what is missing and what to do next. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rj-empty">
      <span className="rj-empty__mark">
        <Buti size={44} />
      </span>
      <h2 className="rj-empty__title">{title}</h2>
      {children && <p className="rj-empty__line">{children}</p>}
      {action && <div className="rj-empty__action">{action}</div>}
    </div>
  );
}
