// A job and an offer as items of the table, and back. Both schemas drop the key attributes on the way out.
import { Job, Offer, Point } from '@oddjobs/contracts';
import { z } from 'zod';
import { feedSortKey, jobKey, offerKey, openBoardKey, userKey } from './keys';
import type { StoredJob } from './store';

export type Item = Record<string, unknown>;

const StoredFields = z.object({
  wrongTries: z.number().int().min(0),
  assignmentVersion: z.number().int().positive().optional(),
});

/**
 * The whole item of a job. A Put replaces the stored item with it, so an index key that is left
 * out here leaves its index: GSI1 holds the job only while it is OPEN, and GSI3 only while it has
 * a runner. `lat` and `lon` are plain numbers and are in no key.
 */
export function jobItem({ job, place, wrongTries, assignmentVersion }: StoredJob): Item {
  return {
    ...job,
    ...jobKey(job.jobId),
    ...(job.status === 'OPEN' ? { GSI1PK: openBoardKey(job.campus), GSI1SK: feedSortKey(job) } : {}),
    GSI2PK: userKey(job.posterId),
    GSI2SK: `${job.createdAt}#JOB#${job.jobId}`,
    ...(job.runnerId === undefined ? {} : { GSI3PK: userKey(job.runnerId), GSI3SK: `${job.updatedAt}#JOB#${job.jobId}` }),
    ...(place ? { lat: place.lat, lon: place.lon } : {}),
    wrongTries,
    ...(assignmentVersion === undefined ? {} : { assignmentVersion }),
  };
}

export function storedFromItem(item: Item): StoredJob {
  const hasPlace = item.lat !== undefined || item.lon !== undefined;
  return {
    job: Job.parse(item),
    ...(hasPlace ? { place: Point.parse(item) } : {}),
    ...StoredFields.parse(item),
  };
}

export function offerItem(offer: Offer): Item {
  return {
    ...offer,
    ...offerKey(offer.jobId, offer.runnerId),
    GSI2PK: userKey(offer.runnerId),
    GSI2SK: `${offer.createdAt}#OFFER#${offer.jobId}`,
  };
}

export const offerFromItem = (item: Item): Offer => Offer.parse(item);
