// The day of a board, in India Standard Time, which has no daylight saving.
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

/** The IST date of a moment, as YYYY-MM-DD. */
export function istDay(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
