/** Stitched outlines where the content will be. The label is for a screen reader. */
export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="rj-loading" role="status">
      <span className="rj-sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="rj-patch rj-skeleton" aria-hidden="true">
          <div className="rj-skeleton__bar" />
          <div className="rj-skeleton__bar" />
          <div className="rj-skeleton__bar" />
        </div>
      ))}
    </div>
  );
}
