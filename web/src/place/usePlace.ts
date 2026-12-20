import { Point } from '@oddjobs/contracts';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

import { log } from '../lib/log';

const KEY = 'rajai.place';

/** All that is kept: the person's choice and, after a yes, two numbers of two decimals. */
const Kept = z.discriminatedUnion('choice', [Point.extend({ choice: z.literal('yes') }), z.object({ choice: z.literal('no') })]);
type Kept = z.infer<typeof Kept>;

/** Two decimals, about 1.1 km. Nothing more exact leaves this file. */
const rough = (degrees: number) => Number(degrees.toFixed(2));

/** `GeolocationPositionError.PERMISSION_DENIED`: the person or the browser said no. */
const REFUSED = 1;

const listeners = new Set<() => void>();
/** The answer of this visit, for a browser that refuses to store anything. */
let unsaved: string | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return unsaved;
  }
}

function keep(kept: Kept) {
  const text = JSON.stringify(kept);
  try {
    localStorage.setItem(KEY, text);
  } catch {
    unsaved = text;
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
export function usePlace(): Place {
  const text = useSyncExternalStore(subscribe, read);
  const kept = useMemo(() => parse(text), [text]);
  const place = useMemo(() => (kept?.choice === 'yes' ? { lat: rough(kept.lat), lon: rough(kept.lon) } : undefined), [kept]);
  const [lookup, setLookup] = useState<Place['lookup']>('idle');

  const share = useCallback(() => {
    const fail = (why: 'refused' | 'failed' | 'unsupported') => {
      keep({ choice: 'no' });
      setLookup('failed');
      log({ event: 'place.answer', answer: 'no', lookup: why });
    };
    if (!('geolocation' in navigator)) return fail('unsupported');

    setLookup('looking');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        keep({ choice: 'yes', lat: rough(coords.latitude), lon: rough(coords.longitude) });
        setLookup('idle');
        log({ event: 'place.answer', answer: 'yes' });
      },
      (error) => fail(error.code === REFUSED ? 'refused' : 'failed'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  }, []);

  const decline = useCallback(() => {
    keep({ choice: 'no' });
    setLookup('idle');
    log({ event: 'place.answer', answer: 'no' });
  }, []);

  return { place, answer: kept?.choice ?? 'unasked', lookup, share, decline };
}
