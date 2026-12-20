import { CreateJobInput, type Offer } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { BLOCKED_MESSAGE, blockedCategory, callerPlace, feedJobs, newJob, offersFor } from '../../src/domain/jobs';
import { ApiError } from '../../src/http';
import { aJob, anOffer, JOB_ID, T0 } from '../fixtures';

const NOW = new Date(T0);
const CALLER = { sub: 'poster-1', name: 'Asha', campus: 'college.ac.in' };
const id = (n: number) => `01JFZZZZZZ${String(n).padStart(16, '0')}`;
const minute = (n: number) => new Date(Date.UTC(2026, 11, 20, 5, n)).toISOString();

const draft = (over: Record<string, unknown> = {}) =>
  CreateJobInput.parse({
    kind: 'FETCH',
    title: 'Milk from the campus parlour',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: '2026-12-20T07:00:00.000Z',
    ...over,
  });

/** The fields of the 400 that `run` throws. */
function fieldsOf(run: () => unknown): Record<string, string> | undefined {
  try {
    run();
  } catch (err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') return err.detail.fields;
    throw err;
  }
  throw new Error('nothing was thrown');
}

describe('newJob', () => {
  it('makes an OPEN job of version 1 on the board of the caller, with the name of the caller', () => {
    expect(newJob(draft(), CALLER, NOW, JOB_ID)).toEqual({
      job: {
        jobId: JOB_ID,
        campus: 'college.ac.in',
        kind: 'FETCH',
        title: 'Milk from the campus parlour',
        details: '',
        pickup: 'Campus parlour',
        dropArea: 'BH-3',
        dropExact: 'Room 214',
        listedPrice: 20,
        deadline: '2026-12-20T07:00:00.000Z',
        status: 'OPEN',
        posterId: 'poster-1',
        posterName: 'Asha',
        version: 1,
        createdAt: T0,
        updatedAt: T0,
      },
      wrongTries: 0,
    });
  });

  it('gives a job with no place no place, and a job with no exact drop no dropExact', () => {
    const stored = newJob(draft({ dropExact: undefined }), CALLER, NOW, JOB_ID);
    expect(stored).not.toHaveProperty('place');
    expect(stored.job).not.toHaveProperty('dropExact');
  });

  it('rounds the place to two decimals and keeps it outside the job', () => {
    const stored = newJob(draft({ lat: 28.61394, lon: 77.20902 }), CALLER, NOW, JOB_ID);
    expect(stored.place).toEqual({ lat: 28.61, lon: 77.21 });
    expect(stored.job).not.toHaveProperty('lat');
    expect(stored.job).not.toHaveProperty('lon');
  });

  it('rounds a place just below zero to 0 and not to -0', () => {
    const stored = newJob(draft({ lat: -0.004, lon: -0.004 }), CALLER, NOW, JOB_ID);
    expect(Object.is(stored.place?.lat, 0)).toBe(true);
    expect(Object.is(stored.place?.lon, 0)).toBe(true);
  });
});

describe('blockedCategory', () => {
  it('lets a clean job through', () => {
    expect(blockedCategory(draft({ details: 'Two packets of toned milk' }))).toBeUndefined();
  });

  it.each([
    ['title', 'ganja from the gate', 'DRUGS'],
    ['details', 'bring a pistol', 'WEAPONS'],
    ['pickup', 'mark my attendance', 'PROXY'],
    ['dropArea', 'proxy in LT-1', 'PROXY'],
    ['dropExact', 'weed', 'DRUGS'],
  ] as const)('refuses a term in %s', (field, text, category) => {
    expect(blockedCategory(draft({ [field]: text }))).toBe(category);
  });

  it('reads each text alone, so a term cannot form across two fields', () => {
    expect(blockedCategory(draft({ title: 'Please mark my', details: 'attendance sheet photo' }))).toBeUndefined();
  });

  it('has one fixed sentence for each category', () => {
    expect(BLOCKED_MESSAGE).toEqual({
      DRUGS: 'Rajai does not post jobs for drugs.',
      WEAPONS: 'Rajai does not post jobs for weapons.',
      PROXY: "Rajai does not post jobs for marking someone's attendance.",
    });
  });
});

describe('callerPlace', () => {
  it('is nothing when the query names no place', () => {
    expect(callerPlace({})).toBeUndefined();
    expect(callerPlace({ cursor: 'abc' })).toBeUndefined();
  });

  it('reads two plain decimals', () => {
    expect(callerPlace({ lat: '28.61', lon: '77.21' })).toEqual({ lat: 28.61, lon: 77.21 });
    expect(callerPlace({ lat: '-33', lon: '-70.6' })).toEqual({ lat: -33, lon: -70.6 });
  });

  it('names the half that is missing', () => {
    expect(Object.keys(fieldsOf(() => callerPlace({ lat: '28.61' })) ?? {})).toEqual(['lon']);
    expect(Object.keys(fieldsOf(() => callerPlace({ lon: '77.21' })) ?? {})).toEqual(['lat']);
  });

  it.each([
    [{ lat: '90.01', lon: '77.21' }, ['lat']],
    [{ lat: '28.61', lon: '-180.5' }, ['lon']],
    [{ lat: 'north', lon: '77.21' }, ['lat']],
    [{ lat: '', lon: '77.21' }, ['lat']],
    [{ lat: '0x10', lon: '1e2' }, ['lat', 'lon']],
  ])('refuses %j and names %j', (query, names) => {
    expect(Object.keys(fieldsOf(() => callerPlace(query)) ?? {}).sort()).toEqual(names);
  });
});

describe('feedJobs', () => {
  const HERE = { lat: 28.61, lon: 77.21 };
  // One degree of latitude is 111.195 km on the sphere that `distanceKm` uses.
  const north = (km: number) => ({ lat: HERE.lat + km / 111.195, lon: HERE.lon });
  const viewer = 'runner-a';

  it('leaves out an expired job', () => {
    const live = aJob({ jobId: id(1) });
    const expired = aJob({ jobId: id(2), deadline: '2026-12-20T05:59:59.000Z' });
    const atTheDeadline = aJob({ jobId: id(3), deadline: T0 });
    expect(feedJobs([expired, live, atTheDeadline], viewer, NOW, undefined).map((job) => job.jobId)).toEqual([id(1)]);
  });

  it('keeps the order of the page and adds no distance for a caller with no place', () => {
    const page = [aJob({ jobId: id(3) }, { place: north(1) }), aJob({ jobId: id(2) }), aJob({ jobId: id(1) }, { place: north(9) })];
    const jobs = feedJobs(page, viewer, NOW, undefined);
    expect(jobs.map((job) => job.jobId)).toEqual([id(3), id(2), id(1)]);
    for (const job of jobs) expect(job).not.toHaveProperty('distanceKm');
  });

  it('keeps a job 3.9 km away with its distance, leaves out a job 4.1 km away, and keeps a job with no place', () => {
    const near = aJob({ jobId: id(3) }, { place: north(3.9) });
    const far = aJob({ jobId: id(2) }, { place: north(4.1) });
    const nowhere = aJob({ jobId: id(1) });
    const jobs = feedJobs([near, far, nowhere], viewer, NOW, HERE);
    expect(jobs.map((job) => job.jobId)).toEqual([id(3), id(1)]);
    expect(jobs[0]?.distanceKm).toBe(3.9);
    expect(jobs[1]).not.toHaveProperty('distanceKm');
  });

  it('compares the unrounded distance with the radius', () => {
    const justInside = aJob({ jobId: id(2) }, { place: north(3.999) });
    const justOutside = aJob({ jobId: id(1) }, { place: north(4.001) });
    const jobs = feedJobs([justInside, justOutside], viewer, NOW, HERE);
    expect(jobs.map((job) => job.jobId)).toEqual([id(2)]);
    expect(jobs[0]?.distanceKm).toBe(4);
  });

  it('puts the jobs with a distance first, nearest first, then the others newest first', () => {
    const page = [
      aJob({ jobId: id(6), createdAt: minute(6) }),
      aJob({ jobId: id(5), createdAt: minute(5) }, { place: north(2.52) }),
      aJob({ jobId: id(4), createdAt: minute(4) }, { place: north(0.3) }),
      aJob({ jobId: id(3), createdAt: minute(3) }),
      aJob({ jobId: id(2), createdAt: minute(2) }, { place: north(2.48) }),
      aJob({ jobId: id(1), createdAt: minute(1) }, { place: north(0) }),
    ];
    const jobs = feedJobs(page, viewer, NOW, HERE);
    // 2.52 km and 2.48 km both round to 2.5, so the newer of the two comes first.
    expect(jobs.map((job) => [job.jobId, job.distanceKm])).toEqual([
      [id(1), 0],
      [id(4), 0.3],
      [id(5), 2.5],
      [id(2), 2.5],
      [id(6), undefined],
      [id(3), undefined],
    ]);
  });

  it('shows no exact drop-off place, no code and no place to a person who is not the poster', () => {
    const page = [aJob({ dropExact: 'Room 12', handoffCode: '4821' }, { place: north(1) })];
    const [job] = feedJobs(page, viewer, NOW, HERE);
    expect(job).not.toHaveProperty('dropExact');
    expect(job).not.toHaveProperty('handoffCode');
    expect(job).not.toHaveProperty('lat');
    expect(job).not.toHaveProperty('lon');
    expect(job).not.toHaveProperty('place');
  });

  it('drops a field that the Job schema does not know', () => {
    const stored = aJob();
    const [job] = feedJobs([{ ...stored, job: { ...stored.job, lat: 28.61 } as typeof stored.job }], viewer, NOW, undefined);
    expect(job).not.toHaveProperty('lat');
  });
});

describe('offersFor', () => {
  const job = aJob().job;
  const early = anOffer({ runnerId: 'runner-b', createdAt: minute(1) });
  const late = anOffer({ runnerId: 'runner-a', createdAt: minute(2) });
  const offers: Offer[] = [late, early];

  it('shows the poster every offer, oldest first', () => {
    expect(offersFor(job, offers, 'poster-1')).toEqual([early, late]);
  });

  it('shows a runner only their own offer', () => {
    expect(offersFor(job, offers, 'runner-a')).toEqual([late]);
  });

  it('shows anyone else an empty list', () => {
    expect(offersFor(job, offers, 'runner-c')).toEqual([]);
  });
});
