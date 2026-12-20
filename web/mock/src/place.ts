// The caller's place in a query: `lat` and `lon` as plain decimals that come together (docs/PLAN.md, section 5.4).
import type { Point } from '@oddjobs/contracts';

export type PlaceRead =
  | { kind: 'place'; place: Point }
  | { kind: 'absent' }
  | { kind: 'invalid'; fields: Record<string, string> };

const LIMITS = { lat: 90, lon: 180 } as const;
// `Number('')` is 0 and `Number('0x10')` is 16, and neither is a coordinate.
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;

const problem = (axis: 'lat' | 'lon') => `Must be a decimal number from -${LIMITS[axis]} to ${LIMITS[axis]}`;

function together(lat: number | 'absent' | 'bad', lon: number | 'absent' | 'bad'): PlaceRead {
  if (lat === 'absent' && lon === 'absent') return { kind: 'absent' };
  if (typeof lat === 'number' && typeof lon === 'number') return { kind: 'place', place: { lat, lon } };
  const fields: Record<string, string> = {};
  if (typeof lat !== 'number') fields.lat = lat === 'absent' ? 'Required' : problem('lat');
  if (typeof lon !== 'number') fields.lon = lon === 'absent' ? 'Required' : problem('lon');
  return { kind: 'invalid', fields };
}

function fromText(text: string | undefined, axis: 'lat' | 'lon'): number | 'absent' | 'bad' {
  if (text === undefined) return 'absent';
  if (!PLAIN_DECIMAL.test(text)) return 'bad';
  const value = Number(text);
  return Math.abs(value) <= LIMITS[axis] ? value : 'bad';
}

/** The caller's place from the query of a GET, as plain decimals. */
export function placeFromQuery(query: Readonly<Record<string, string>>): PlaceRead {
  return together(fromText(query.lat, 'lat'), fromText(query.lon, 'lon'));
}

// Adding 0 turns -0 into 0.
export const roundTo = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals + 0;
