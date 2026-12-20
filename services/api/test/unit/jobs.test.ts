import { ErrorBody } from '@oddjobs/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createHandler } from '../../src/app';
import { createRoutes } from '../../src/routes';
import type { PolicyVerdict } from '../../src/services';
import type { Store } from '../../src/store';
import { toJob } from '../../src/store';
import { apiEvent } from './event';

const NOW = new Date('2026-12-20T18:00:00.000Z');
const valid = {
  kind: 'FETCH',
  title: 'Milk from the parlour',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 20,
  deadline: '2026-12-20T19:00:00.000Z',
};

function setup(verdict: PolicyVerdict = { allowed: true }) {
  const putNew = vi.fn(async () => {});
  const lines: Array<Record<string, unknown>> = [];
  const checkPolicy = vi.fn(() => verdict);
  const handler = createHandler(
    { stage: 'test', write: (l) => lines.push(JSON.parse(l)) },
    createRoutes({
      store: { putNew } as unknown as Store,
      now: () => NOW,
      newId: () => 'JOB1',
      newCode: () => '0427',
      checkPolicy,
    }),
  );
  return { handler, putNew, lines, checkPolicy };
}

const errorOf = (body: string) => ErrorBody.parse(JSON.parse(body)).error;

describe('POST /v1/jobs, without a database', () => {
  it('answers 400 naming each bad field, and writes nothing', async () => {
    const { handler, putNew } = setup();
    const res = await handler(apiEvent('POST', '/v1/jobs', { body: { ...valid, title: 'ab', listedPrice: 501 } }));
    expect(res.statusCode).toBe(400);
    expect(Object.keys(errorOf(res.body).fields ?? {}).sort()).toEqual(['listedPrice', 'title']);
    expect(putNew).not.toHaveBeenCalled();
  });

  it('answers 400 for a missing body, naming the required fields', async () => {
    const { handler } = setup();
    const res = await handler(apiEvent('POST', '/v1/jobs'));
    expect(res.statusCode).toBe(400);
    expect(Object.keys(errorOf(res.body).fields ?? {})).toEqual(
      expect.arrayContaining(['kind', 'title', 'pickup', 'dropArea', 'listedPrice', 'deadline']),
    );
  });

  it('answers 400 for a deadline under 10 minutes or over 24 hours ahead', async () => {
    const { handler, putNew } = setup();
    for (const deadline of ['2026-12-20T18:05:00.000Z', '2026-12-21T19:00:00.000Z']) {
      const res = await handler(apiEvent('POST', '/v1/jobs', { body: { ...valid, deadline } }));
      expect(res.statusCode).toBe(400);
      expect(Object.keys(errorOf(res.body).fields ?? {})).toEqual(['deadline']);
    }
    expect(putNew).not.toHaveBeenCalled();
  });

  it('answers 422 ITEM_BLOCKED for refused text, logs only the category, and writes nothing', async () => {
    const { handler, putNew, lines, checkPolicy } = setup({ allowed: false, category: 'DRUGS', matched: 'ganja' });
    const res = await handler(apiEvent('POST', '/v1/jobs', { body: { ...valid, title: 'some ganja please' } }));
    expect(res.statusCode).toBe(422);
    expect(errorOf(res.body)).toMatchObject({ code: 'ITEM_BLOCKED', message: "We can't post jobs for drugs." });
    expect(putNew).not.toHaveBeenCalled();
    expect(checkPolicy).toHaveBeenCalledWith(expect.stringContaining('some ganja please'));
    expect(lines.find((l) => l.event === 'policy.blocked')).toEqual({
      event: 'policy.blocked',
      category: 'DRUGS',
      requestId: 'req-123',
      stage: 'test',
    });
    expect(JSON.stringify(lines)).not.toContain('ganja');
  });

  it('writes the item with the 5.6 keys and answers 201 with the poster view', async () => {
    const { handler, putNew, lines } = setup();
    const res = await handler(apiEvent('POST', '/v1/jobs', { body: { ...valid, dropExact: 'Room 214', status: 'DONE' } }));
    expect(res.statusCode).toBe(201);
    const item = (putNew.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(item).toMatchObject({
      PK: 'JOB#JOB1',
      SK: 'META',
      GSI1PK: 'OPEN#college.ac.in',
      GSI1SK: '2026-12-20T18:00:00.000Z#JOB1',
      GSI2PK: 'USER#poster-1',
      GSI2SK: '2026-12-20T18:00:00.000Z#JOB#JOB1',
      status: 'OPEN',
      version: 1,
      wrongTries: 0,
      dropExact: 'Room 214',
      posterId: 'poster-1',
      campus: 'college.ac.in',
    });
    expect(item).not.toHaveProperty('GSI3PK');
    expect(JSON.parse(res.body).job).toEqual(toJob(item));
    expect(lines[0]).toMatchObject({ event: 'job.transition', jobId: 'JOB1', action: 'post', to: 'OPEN', actorId: 'poster-1' });
    expect(JSON.stringify(lines)).not.toContain('Room 214');
  });
});

describe('toJob', () => {
  it('drops the keys and internal fields', () => {
    const job = toJob({
      PK: 'JOB#J',
      SK: 'META',
      GSI1PK: 'x',
      GSI1SK: 'y',
      wrongTries: 2,
      jobId: 'J',
      campus: 'c',
      kind: 'OTHER',
      title: 'abc',
      details: '',
      pickup: 'pp',
      dropArea: 'dd',
      listedPrice: 0,
      deadline: '2026-12-20T19:00:00.000Z',
      status: 'OPEN',
      posterId: 'p',
      posterName: 'P',
      version: 1,
      createdAt: '2026-12-20T18:00:00.000Z',
      updatedAt: '2026-12-20T18:00:00.000Z',
    });
    for (const k of ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'wrongTries']) expect(job).not.toHaveProperty(k);
  });
});
