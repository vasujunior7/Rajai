import { randomInt } from 'node:crypto';
import { ulid } from 'ulid';
import type { Store } from './store/store';

/** What a group of routes is built from. A test replaces each of them. */
export interface RouteDeps {
  store: Store;
  now(): Date;
  /** A ULID in capital letters. */
  newJobId(): string;
  /** Four digits from a cryptographic source. */
  newCode(): string;
}

export function liveDeps(store: Store): RouteDeps {
  return {
    store,
    now: () => new Date(),
    newJobId: () => ulid(),
    newCode: () => String(randomInt(0, 10_000)).padStart(4, '0'),
  };
}
