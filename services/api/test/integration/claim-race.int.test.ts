import { describe, it } from 'vitest';
import { DynamoStore } from '../../src/store/dynamo';
import { claimRace, raceApp } from '../races/claim-race';

describe('20 people claim one job at the same moment, on DynamoDB', () => {
  for (let run = 1; run <= 5; run += 1) {
    it(`run ${run}: one gets the job and 19 get JOB_NOT_OPEN`, () =>
      claimRace(raceApp(new DynamoStore(process.env.TABLE_NAME ?? ''))));
  }
});
