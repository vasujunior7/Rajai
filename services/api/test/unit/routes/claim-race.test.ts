import { describe, it } from 'vitest';
import { MemoryStore } from '../../../src/store/memory';
import { claimRace, raceApp } from '../../races/claim-race';

// The store in memory has no step between a read and a write, so this proves the route's use of
// the version. `test/integration/claim-race.int.test.ts` runs the same race on the table.
describe('20 people claim one job at the same moment, on the store in memory', () => {
  for (let run = 1; run <= 5; run += 1) {
    it(`run ${run}: one gets the job and 19 get JOB_NOT_OPEN`, () => claimRace(raceApp(new MemoryStore())));
  }
});
