// Boards and distances, section 5.7 of docs/PLAN.md. The contract package gains these with the
// place of a job. Until it exports them, they live here and nowhere else in the mock.
export const OPEN_BOARD = 'open';
export const FEED_RADIUS_KM = 4;
export type Point = { lat: number; lon: number };

/** The table of section 5.1. The first row that fits decides. */
export function resolveBoard(
  emailDomain: string,
  emailVerified: boolean,
  listed: readonly string[],
  smokeDomain: string,
): string {
  if (emailDomain === smokeDomain) return emailDomain;
  if (emailVerified && listed.includes(emailDomain)) return emailDomain;
  return OPEN_BOARD;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres, not rounded. */
export function distanceKm(a: Point, b: Point): number {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}
