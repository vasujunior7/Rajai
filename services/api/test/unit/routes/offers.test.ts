import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { JOB_ID } from '../../fixtures';
import { buildKit } from '../kit';

// Stands until the routes are built. Whoever builds `src/routes/offers.ts` replaces this file.
describe('the offer routes before they are built', () => {
  const offer = `/v1/jobs/${JOB_ID}/offers/runner-a`;
  const calls: Array<[string, unknown?]> = [
    [`/v1/jobs/${JOB_ID}/offers`, { price: 25, note: '' }],
    [`${offer}/counter`, { price: 28, note: '', version: 1 }],
    [`${offer}/accept`, { version: 1 }],
    [`${offer}/decline`],
    [`${offer}/withdraw`],
  ];

  for (const [path, body] of calls) {
    it(`POST ${path} answers 501 from api`, async () => {
      const res = await buildKit().send('runnerA', 'POST', path, { body });
      expect(res.status).toBe(501);
      expect(ErrorBody.parse(res.body).error).toMatchObject({ code: 'INTERNAL', message: 'api: not implemented' });
    });
  }
});
