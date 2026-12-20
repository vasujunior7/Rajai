import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

export type ButtonKind = 'primary' | 'secondary' | 'quiet' | 'danger';

interface Look {
  /** `primary` is the one main action of a screen. */
  kind?: ButtonKind;
  /** Fills the width of what holds it. */
  block?: boolean;
}

const classOf = ({ kind = 'primary', block = false }: Look) => `rj-btn rj-btn--${kind}${block ? ' rj-btn--block' : ''}`;

interface ButtonProps extends Look, ButtonHTMLAttributes<HTMLButtonElement> {
  /** The action is running: the button shows it and takes no second press. */
  busy?: boolean;
  children: ReactNode;
}

export function Button({ kind, block, busy = false, disabled, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={classOf({ kind, block })} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <span className="rj-btn__spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** A link to another screen that looks like a button. */
export function ButtonLink({ kind, block, children, ...rest }: Look & LinkProps) {
  return (
    <Link className={classOf({ kind, block })} {...rest}>
      {children}
    </Link>
  );
}
