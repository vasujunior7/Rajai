import type { Job, Offer } from '@oddjobs/contracts';
import type { StoredJob } from '../src/store/store';

export const T0 = '2026-12-20T06:00:00.000Z';
export const JOB_ID = '01JFZZZZZZ0000000000000001';

/** An OPEN job on the college board with no place. `over` replaces fields of the job. */
export function aJob(over: Partial<Job> = {}, rest: Partial<Omit<StoredJob, 'job'>> = {}): StoredJob {
  return {
    job: {
      jobId: JOB_ID,
      campus: 'college.ac.in',
      kind: 'FETCH',
      title: 'Maggi from the night canteen',
      details: '',
      pickup: 'Night canteen',
      dropArea: 'Hostel 4',
      listedPrice: 30,
      deadline: '2026-12-20T08:00:00.000Z',
      status: 'OPEN',
      posterId: 'poster-1',
      posterName: 'Asha',
      version: 1,
      createdAt: T0,
      updatedAt: T0,
      ...over,
    },
    wrongTries: 0,
    ...rest,
  };
}

/** A PENDING first offer of 25 from `runner-a`. `over` replaces fields of the offer. */
export function anOffer(over: Partial<Offer> = {}): Offer {
  return {
    jobId: JOB_ID,
    runnerId: 'runner-a',
    runnerName: 'Bala',
    price: 25,
    lastProposedBy: 'RUNNER',
    round: 1,
    status: 'PENDING',
    history: [{ by: 'RUNNER', price: 25, note: '', at: T0 }],
    version: 1,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  };
}
