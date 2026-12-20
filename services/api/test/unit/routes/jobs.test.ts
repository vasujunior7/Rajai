import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { buildKit, jobIdAt } from '../kit';

// Stands until the routes are built. Whoever builds `src/routes/jobs.ts` replaces this file.
describe('the job routes before they are built', () => {
  const calls: Array<[string, string, unknown?]> = [
    ['POST', '/v1/jobs', {}],
    ['GET', '/v1/jobs'],
    ['GET', '/v1/jobs/mine'],
    ['GET', `/v1/jobs/${jobIdAt(1)}`],
  ];

  for (const [method, path, body] of calls) {
    it(`${method} ${path} answers 501 from api`, async () => {
      const res = await buildKit().send('poster', method, path, { body });
      expect(res.status).toBe(501);
      expect(ErrorBody.parse(res.body).error).toMatchObject({ code: 'INTERNAL', message: 'api: not implemented' });
    });
  }
});
