import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { JOB_ID } from '../../fixtures';
import { buildKit } from '../kit';

// Stands until the routes are built. Whoever builds `src/routes/lifecycle.ts` replaces this file.
describe('the lifecycle routes before they are built', () => {
  const calls: Array<[string, unknown?]> = [
    ['pickup'],
    ['handoff', { code: '4821' }],
    ['release'],
    ['cancel'],
  ];

  for (const [action, body] of calls) {
    it(`POST /v1/jobs/{jobId}/${action} answers 501 from api`, async () => {
      const res = await buildKit().send('runnerA', 'POST', `/v1/jobs/${JOB_ID}/${action}`, { body });
      expect(res.status).toBe(501);
      expect(ErrorBody.parse(res.body).error).toMatchObject({ code: 'INTERNAL', message: 'api: not implemented' });
    });
  }
});
