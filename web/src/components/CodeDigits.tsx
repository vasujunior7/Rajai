/** The 4-digit code of a handoff, large enough to read out at a door. */
export function CodeDigits({ code }: { code: string }) {
  return (
    <p className="rj-code" aria-label={`Code ${code.split('').join(' ')}`}>
      {code.split('').map((digit, place) => (
        <span key={place} className="rj-code__digit" aria-hidden="true">
          {digit}
        </span>
      ))}
    </p>
  );
}
