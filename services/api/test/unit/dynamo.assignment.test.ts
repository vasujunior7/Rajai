import { expect, it } from 'vitest';
import { assignJob } from '../../src/domain/assign';
import { jobItem, storedFromItem } from '../../src/store/items';
import { aJob, T0 } from '../fixtures';

it('stores the version that opened an assignment separately from the job version', () => {
  const assigned = assignJob(aJob(), { id: 'runner-a', name: 'Bala' }, 30, new Date(T0), '4821');
  const pickedUp = { ...assigned, job: { ...assigned.job, status: 'PICKED_UP' as const, version: 3 } };
  const read = storedFromItem(jobItem(pickedUp));

  expect(read).toMatchObject({ assignmentVersion: 2, job: { status: 'PICKED_UP', version: 3 } });
  expect(read.job).not.toHaveProperty('assignmentVersion');
});
