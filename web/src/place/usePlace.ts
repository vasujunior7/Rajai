import { Point } from '@oddjobs/contracts';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

import { log } from '../lib/log';

const LEGACY_KEY = 'rajai.place';
const keyFor = (viewerId: string) => `${LEGACY_KEY}.${viewerId}`;

/** All that is kept: the person's choice and, after a yes, two numbers of two decimals. */
const Kept = z.discriminatedUnion('choice', [Point.extend({ choice: z.literal('yes') }), z.object({ choice: z.literal('no') })]);
type Kept = z.infer<typeof Kept>;

/** Two decimals, about 1.1 km. Nothing more exact leaves this file. */
const rough = (degrees: number) => Number(degrees.toFixed(2));

/** `GeolocationPositionError.PERMISSION_DENIED`: the person or the browser said no. */
const REFUSED = 1;

const listeners = new Set<() => void>();
/** The answer of this visit, for a browser that refuses to store anything. */
const unsaved = new Map<string, string>();
const pendingLookups = new Map<string, symbol>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return unsaved.get(key) ?? null;
  }
}

function keep(key: string, kept: Kept) {
  const text = JSON.stringify(kept);
  try {
    localStorage.setItem(key, text);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, text);
  }
  listeners.forEach((listener) => listener());
}

export function clearPlace(viewerId: string) {
  const key = keyFor(viewerId);
  pendingLookups.delete(key);
  unsaved.delete(key);
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(LEGACY_KEY);
    log({ event: 'place.cleared', storage: 'available' });
  } catch {
    log({ event: 'place.cleared', storage: 'unavailable' });
  }
  listeners.forEach((listener) => listener());
}

function parse(text: string | null): Kept | undefined {
  if (text === null) return undefined;
  try {
    return Kept.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

export interface Place {
  /** The person's rough spot, two decimals each. Undefined unless they shared one. */
  place: Point | undefined;
  /** `unasked` until the person answers the question once. */
  answer: 'unasked' | 'yes' | 'no';
  /** `failed` after the browser refused or found nothing. The answer is then a no. */
  lookup: 'idle' | 'looking' | 'failed';
  /** Asks the browser where the person is, and keeps the rounded spot. */
  share: () => void;
  /** Keeps a no and forgets the spot. */
  decline: () => void;
}

/**
 * The person's answer to the one question about their place, and the rough
 * spot when they said yes. Every screen that calls it sees the same answer.
 */
export function usePlace(viewerId: string): Place {
  const key = keyFor(viewerId);
  const snapshot = useCallback(() => read(key), [key]);
  const text = useSyncExternalStore(subscribe, snapshot);
  const kept = useMemo(() => parse(text), [text]);
  const place = useMemo(() => (kept?.choice === 'yes' ? { lat: rough(kept.lat), lon: rough(kept.lon) } : undefined), [kept]);
  const [lookup, setLookup] = useState<Place['lookup']>('idle');

  const share = useCallback(() => {
    const attempt = Symbol();
    pendingLookups.set(key, attempt);
    const finish = (kept: Kept, failure?: 'refused' | 'failed' | 'unsupported') => {
      if (pendingLookups.get(key) !== attempt) return;
      pendingLookups.delete(key);
      keep(key, kept);
      setLookup(failure === undefined ? 'idle' : 'failed');
      log({ event: 'place.answer', answer: kept.choice, lookup: failure });
    };
    if (!('geolocation' in navigator)) return finish({ choice: 'no' }, 'unsupported');

    setLookup('looking');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => finish({ choice: 'yes', lat: rough(coords.latitude), lon: rough(coords.longitude) }),
      (error) => finish({ choice: 'no' }, error.code === REFUSED ? 'refused' : 'failed'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  }, [key]);

  const decline = useCallback(() => {
    pendingLookups.delete(key);
    keep(key, { choice: 'no' });
    setLookup('idle');
    log({ event: 'place.answer', answer: 'no' });
  }, [key]);

  return { place, answer: kept?.choice ?? 'unasked', lookup, share, decline };
}
