import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { aJob, JOB_ID } from '../../fixtures';
import { buildKit } from '../kit';

// Stands until the route is built. Whoever builds `src/routes/claim.ts` replaces this file.
describe('the claim route before it is built', () => {
  it('POST /v1/jobs/{jobId}/claim answers 501 from api and leaves the job as it was', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    const res = await kit.send('runnerA', 'POST', `/v1/jobs/${JOB_ID}/claim`);
    expect(res.status).toBe(501);
    expect(ErrorBody.parse(res.body).error).toMatchObject({ code: 'INTERNAL', message: 'api: not implemented' });
    expect(await kit.store.getJob(JOB_ID)).toEqual(aJob());
  });
});
