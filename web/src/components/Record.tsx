import type { PersonRecord } from '@oddjobs/contracts';

/** "👍 12 · 👎 1", or "👍 12" with no thumbs down, read aloud in words. */
export function recordText(record: PersonRecord): string {
  return record.down === 0 ? `👍 ${record.up}` : `👍 ${record.up} · 👎 ${record.down}`;
}

export function recordLabel(name: string, record: PersonRecord): string {
  const ups = `${record.up} thumbs up`;
  return record.down === 0 ? `${name}: ${ups}` : `${name}: ${ups}, ${record.down} thumbs down`;
}

/**
 * What other people said after their jobs with this person. A person with no thumbs yet shows
 * "New here", so a missing record never reads as a bad one.
 */
export function Record({ name, record }: { name: string; record?: PersonRecord }) {
  if (record === undefined || record.up + record.down === 0) {
    return <span className="rj-record rj-record--new">New here</span>;
  }
  return (
    <span className="rj-record" aria-label={recordLabel(name, record)}>
      {recordText(record)}
    </span>
  );
}
