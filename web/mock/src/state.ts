import type { Job, Offer, PersonRecord, Point } from '@oddjobs/contracts';

/** Everything the mock remembers. One object, so a reset is one assignment. */
export type State = {
  jobs: Map<string, Job>;
  /** Keyed by `offerKey`: one offer per runner per job. */
  offers: Map<string, Offer>;
  /** Wrong handoff codes in the current assignment, by jobId. */
  wrongCodes: Map<string, number>;
  /** The stored place of a job, by jobId. No answer carries it. */
  places: Map<string, Point>;
  /** The thumbs each person was given, by sub. */
  records: Map<string, PersonRecord>;
  /** Rises by one for each new job, to keep job IDs ordered. */
  counter: number;
  /** Rises with each assignment, to generate fresh mock codes deterministically. */
  assignmentCounter: number;
};

export const offerKey = (jobId: string, runnerId: string) => `${jobId}#${runnerId}`;

export const emptyState = (): State => ({
  jobs: new Map(),
  offers: new Map(),
  wrongCodes: new Map(),
  places: new Map(),
  records: new Map(),
  counter: 0,
  assignmentCounter: 0,
});

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function base32(value: number, length: number): string {
  let rest = BigInt(value);
  let out = '';
  for (let i = 0; i < length; i++) {
    out = CROCKFORD.charAt(Number(rest & 31n)) + out;
    rest >>= 5n;
  }
  return out;
}

/** A ULID whose second half counts up, so two jobs of one millisecond still sort by age. */
export const ulid = (ms: number, n: number) => base32(ms, 10) + base32(n, 16);

/** Four digits that do not count up from one assignment to the next. */
export const handoffCodeFor = (n: number) => String((n * 7919 + 1234) % 10000).padStart(4, '0');
