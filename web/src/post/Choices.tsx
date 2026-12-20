import { useId } from 'react';

import { AlertIcon } from '../components/Icons';

interface Props<T extends string | number> {
  legend: string;
  hint?: string;
  error?: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** A few choices side by side, one of them picked. It is made for a cotton surface, as a text field is. */
export function Choices<T extends string | number>({ legend, hint, error, options, value, onChange }: Props<T>) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

  return (
    <fieldset className="rj-choices" role="radiogroup" aria-labelledby={`${id}-legend`} aria-describedby={describedBy} aria-invalid={error ? true : undefined}>
      <legend className="rj-field__label" id={`${id}-legend`}>
        {legend}
      </legend>
      <div className="rj-choices__row">
        {options.map((option) => (
          <label key={option.value} className="rj-choice">
            <input type="radio" className="rj-choice__input" name={id} checked={option.value === value} onChange={() => onChange(option.value)} />
            <span className="rj-choice__face">{option.label}</span>
          </label>
        ))}
      </div>
      {hint && (
        <span className="rj-field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <p className="rj-field__error" id={`${id}-error`}>
          <AlertIcon size={18} />
          {error}
        </p>
      )}
    </fieldset>
  );
}
