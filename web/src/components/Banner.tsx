import type { ReactNode } from 'react';

import { AlertIcon } from './Icons';

/** One sentence about what went wrong, and a way to try again. */
export function Banner({ children, onRetry, retryLabel = 'Try again' }: { children: ReactNode; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="rj-banner" role="alert">
      <AlertIcon size={22} />
      <p className="rj-banner__text">{children}</p>
      {onRetry && (
        <button type="button" className="rj-banner__retry" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}
