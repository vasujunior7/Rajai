// Table keys from section 5.6 of docs/PLAN.md.
import { ApiError } from './http';

export const META = 'META';
export const jobPk = (jobId: string) => `JOB#${jobId}`;
export const offerSk = (runnerId: string) => `OFFER#${runnerId}`;
export const userPk = (userId: string) => `USER#${userId}`;
export const openPk = (campus: string) => `OPEN#${campus}`;

/** GSI1 sort key: the open feed, newest first. */
export const feedSk = (createdAt: string, jobId: string) => `${createdAt}#${jobId}`;
/** GSI2 sort key of a job, under its poster. */
export const postedSk = (createdAt: string, jobId: string) => `${createdAt}#JOB#${jobId}`;
/** GSI3 sort key of a job, under its runner. */
export const runningSk = (updatedAt: string, jobId: string) => `${updatedAt}#JOB#${jobId}`;
/** GSI2 sort key of an offer, under its runner. */
export const offeredSk = (createdAt: string, jobId: string) => `${createdAt}#OFFER#${jobId}`;

const FEED_KEY = ['PK', 'SK', 'GSI1PK', 'GSI1SK'] as const;

/** The feed's LastEvaluatedKey as an opaque string. */
export function encodeCursor(key: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
}

/** Reads a cursor back, and refuses one that was not made for this campus's feed. */
export function decodeCursor(cursor: string, campus: string): Record<string, string> {
  const refuse = () => new ApiError('VALIDATION_FAILED', { fields: { cursor: 'Not a valid cursor' } });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw refuse();
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw refuse();
  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  if (keys.join() !== [...FEED_KEY].sort().join()) throw refuse();
  if (!FEED_KEY.every((k) => typeof obj[k] === 'string')) throw refuse();
  if (obj.GSI1PK !== openPk(campus)) throw refuse();
  return obj as Record<string, string>;
}
