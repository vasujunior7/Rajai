export const CODE_LENGTH = 4;

interface Props {
  /** The digits typed so far. */
  value: string;
  onChange: (digits: string) => void;
  /** The code is on its way: the digits stay, the pad keeps its focus and takes no more. */
  busy?: boolean;
  /** The code is locked: the pad loses its dye and takes no digit. */
  locked?: boolean;
}

/**
 * Four boxes for the code of a handoff. One field lies over them, so the phone
 * shows its number keys and a screen reader meets one control.
 */
export function CodePad({ value, onChange, busy = false, locked = false }: Props) {
  return (
    <div className={locked ? 'rj-pad rj-pad--locked' : 'rj-pad'}>
      <div className="rj-code" aria-hidden="true">
        {Array.from({ length: CODE_LENGTH }, (_, place) => (
          <span key={place} className={place === value.length ? 'rj-code__digit rj-pad__next' : 'rj-code__digit'}>
            {value[place]}
          </span>
        ))}
      </div>
      <input
        className="rj-pad__input"
        aria-label="4-digit code"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={CODE_LENGTH}
        value={value}
        readOnly={busy}
        disabled={locked}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
      />
    </div>
  );
}
