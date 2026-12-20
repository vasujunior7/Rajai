import type { Store } from './store';

export type PolicyVerdict = { allowed: true } | { allowed: false; category: string; matched: string };

/** What the route handlers need from outside. index.ts wires the real ones; tests pin the clock, ids and codes. */
export interface Services {
  store: Store;
  now: () => Date;
  newId: () => string;
  /** A 4-digit handoff code. */
  newCode: () => string;
  checkPolicy: (text: string) => PolicyVerdict;
}
