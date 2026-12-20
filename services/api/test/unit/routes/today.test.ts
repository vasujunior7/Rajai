import { TodayResponse } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { istDay } from '../../../src/domain/day';
import { buildRoutes } from '../../../src/routes';
import { aJob, JOB_ID } from '../../fixtures';
import { buildKit } from '../kit';

const assigned = (over = {}) =>
  aJob({ status: 'ASSIGNED', runnerId: 'runner-a', runnerName: 'Bala', agreedPrice: 35, handoffCode: '4821', version: 2, ...over });
const handoff = (jobId = JOB_ID) => [`/v1/jobs/${jobId}/handoff`, { body: { code: '4821' } }] as const;

describe('the day of a board', () => {
  it('is the date in India, which runs 5 h 30 min ahead of UTC', () => {
    expect(istDay(new Date('2026-12-20T18:29:59.000Z'))).toBe('2026-12-20');
    expect(istDay(new Date('2026-12-20T18:30:00.000Z'))).toBe('2026-12-21');
  });
});

describe('GET /v1/board/today', () => {
  it('answers zero for a board where nothing was done today', async () => {
    const kit = buildKit();
    const res = await kit.send('runnerA', 'GET', '/v1/board/today');
    expect(res.status).toBe(200);
    expect(TodayResponse.parse(res.body)).toEqual({ day: istDay(kit.clock.now), done: 0, paid: 0 });
  });

  it('counts each handoff on the board once, with the agreed price, and not its repeat', async () => {
    const kit = buildKit();
    await kit.store.createJob(assigned());
    await kit.store.createJob(assigned({ jobId: '01JFZZZZZZ0000000000000002', agreedPrice: 20 }));
    expect((await kit.send('runnerA', 'POST', ...handoff())).status).toBe(200);
    // The right code again answers 200 and writes nothing, so it counts nothing.
    expect((await kit.send('runnerA', 'POST', ...handoff())).status).toBe(200);
    expect((await kit.send('runnerA', 'POST', ...handoff('01JFZZZZZZ0000000000000002'))).status).toBe(200);

    const res = await kit.send('runnerB', 'GET', '/v1/board/today');
    expect(TodayResponse.parse(res.body)).toMatchObject({ done: 2, paid: 55 });
  });

  it('counts nothing for a wrong code, a pickup or a cancel', async () => {
    const kit = buildKit();
    await kit.store.createJob(assigned());
    await kit.send('runnerA', 'POST', `/v1/jobs/${JOB_ID}/handoff`, { body: { code: '0000' } });
    await kit.send('runnerA', 'POST', `/v1/jobs/${JOB_ID}/pickup`);
    await kit.send('poster', 'POST', `/v1/jobs/${JOB_ID}/cancel`);
    expect(TodayResponse.parse((await kit.send('poster', 'GET', '/v1/board/today')).body)).toMatchObject({ done: 0, paid: 0 });
  });

  it('keeps each board to its own count', async () => {
    const kit = buildKit();
    await kit.store.createJob(assigned());
    await kit.send('runnerA', 'POST', ...handoff());
    expect(TodayResponse.parse((await kit.send('outsider', 'GET', '/v1/board/today')).body)).toMatchObject({ done: 0, paid: 0 });
  });

  it('starts a new count after midnight in India', async () => {
    const kit = buildKit();
    kit.clock.now = new Date('2026-12-20T18:00:00.000Z');
    await kit.store.createJob(assigned({ deadline: '2026-12-20T20:00:00.000Z' }));
    await kit.send('runnerA', 'POST', ...handoff());
    kit.clock.now = new Date('2026-12-20T18:31:00.000Z');
    expect(TodayResponse.parse((await kit.send('poster', 'GET', '/v1/board/today')).body)).toEqual({ day: '2026-12-21', done: 0, paid: 0 });
  });

  it('still closes the job when the count fails, and logs the failure without the job text', async () => {
    const kit = buildKit((deps) =>
      buildRoutes({
        ...deps,
        store: Object.assign(Object.create(Object.getPrototypeOf(deps.store)), deps.store, {
          countDone: async () => {
            throw new Error('the table is busy');
          },
        }),
      }),
    );
    await kit.store.createJob(assigned());
    const res = await kit.send('runnerA', 'POST', ...handoff());
    expect(res.status).toBe(200);
    expect((await kit.store.getJob(JOB_ID))?.job.status).toBe('DONE');
    expect(kit.lines.find((line) => line.event === 'board.count_failed')).toMatchObject({ jobId: JOB_ID, errorName: 'Error' });
  });
});
