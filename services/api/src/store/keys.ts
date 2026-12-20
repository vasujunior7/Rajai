// The keys of section 5.6. The table has `PK` and `SK`, and each index `GSIn` has `GSInPK` and `GSInSK`.
import { BadCursor } from './store';

export const JOB_SK = 'META';

export const jobKey = (jobId: string) => ({ PK: `JOB#${jobId}`, SK: JOB_SK });
export const offerKey = (jobId: string, runnerId: string) => ({ PK: `JOB#${jobId}`, SK: `OFFER#${runnerId}` });
/** The count of a board on one day. It is in no index. */
export const dayKey = (campus: string, day: string) => ({ PK: `BOARD#${campus}`, SK: `DAY#${day}` });
/** The thumbs a person was given. It is in no index. */
export const recordKey = (userId: string) => ({ PK: `USER#${userId}`, SK: 'RECORD' });

/** The partition of GSI1 that holds the open jobs of one board. */
export const openBoardKey = (campus: string) => `OPEN#${campus}`;
/** The partition of GSI2 and of GSI3 that holds what belongs to one person. */
export const userKey = (userId: string) => `USER#${userId}`;
/** The sort key of a job in GSI1, so a board reads newest first. */
export const feedSortKey = (job: { createdAt: string; jobId: string }) => `${job.createdAt}#${job.jobId}`;

const FEED_SORT_KEY = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z#([0-9A-HJKMNP-TV-Z]{26})$/;

/** The cursor of a feed page: the GSI1 sort key of its last job, as base64url. */
export const writeCursor = (sortKey: string) => Buffer.from(sortKey, 'utf8').toString('base64url');

/** The key of GSI1 that the page after `cursor` starts after. Rejects a cursor that `writeCursor` did not make. */
export function feedStartKey(campus: string, cursor: string): Record<string, string> {
  const sortKey = Buffer.from(cursor, 'base64url').toString('utf8');
  const jobId = FEED_SORT_KEY.exec(sortKey)?.[1];
  if (jobId === undefined) throw new BadCursor();
  return { GSI1PK: openBoardKey(campus), GSI1SK: sortKey, ...jobKey(jobId) };
}
