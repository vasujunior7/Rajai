import type { JobKind } from '@oddjobs/contracts';

/** Prices are whole rupees. A job listed for nothing is a favour. */
export const rupees = (amount: number) => (amount === 0 ? 'Free' : `₹${amount}`);

export const KIND_LABEL: Readonly<Record<JobKind, string>> = { FETCH: 'Fetch', BORROW: 'Borrow', OTHER: 'Other' };

/** The distance of a job from the person, as the feed answer carries it: one decimal. */
export const kmAway = (km: number) => `${km.toFixed(1)} km away`;

const MINUTE = 60_000;

/** How long a job stays open, as a person says it: "12 min left", "3 h left", "1 h 20 min left". */
export function timeLeft(deadline: string, now: Date): { text: string; soon: boolean } {
  const minutes = Math.floor((Date.parse(deadline) - now.getTime()) / MINUTE);
  if (minutes < 1) return { text: 'Closing now', soon: true };
  if (minutes < 60) return { text: `${minutes} min left`, soon: minutes < 15 };
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return { text: rest === 0 || hours >= 3 ? `${hours} h left` : `${hours} h ${rest} min left`, soon: false };
}
