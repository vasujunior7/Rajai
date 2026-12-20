import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';

import { AlertIcon } from './Icons';

interface Shared {
  label: string;
  /** One short line under the label, such as a limit. */
  hint?: string;
  /** The sentence that says what to fix. Its presence marks the field as invalid. */
  error?: string;
  /** Text before the value, such as the rupee sign. */
  prefix?: string;
}

type Props =
  | (Shared & { multiline?: false } & Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'>)
  | (Shared & { multiline: true } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'prefix'>);

/** A labelled field with its error line. It is made for a cotton surface. */
export function TextField(props: Props) {
  const id = useId();
  const { label, hint, error, prefix } = props;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const shared = { id, className: 'rj-field__input', 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy };

  let control;
  if (props.multiline) {
    const { label: _l, hint: _h, error: _e, prefix: _p, multiline: _m, ...rest } = props;
    control = <textarea rows={3} {...rest} {...shared} />;
  } else {
    const { label: _l, hint: _h, error: _e, prefix: _p, multiline: _m, ...rest } = props;
    control = <input type="text" {...rest} {...shared} />;
  }

  return (
    <div className={error ? 'rj-field rj-field--error' : 'rj-field'}>
      <label className="rj-field__label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <span className="rj-field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      <div className="rj-field__box">
        {prefix && (
          <span className="rj-field__prefix" aria-hidden="true">
            {prefix}
          </span>
        )}
        {control}
      </div>
      {error && (
        <p className="rj-field__error" id={`${id}-error`}>
          <AlertIcon size={18} />
          {error}
        </p>
      )}
    </div>
  );
}
