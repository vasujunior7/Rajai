import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { refreshSamples, sampleJobs } from './samples.mjs';

const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const POSTER = { sub: 'sample-poster' };
const PRIVATE_TEXT = 'person@example.test token-for-test password-for-test drop-off-for-test';

const jobId = (number) => '01' + String(number).padStart(24, '0');
const deadline = (hours) => new Date(NOW + hours * HOUR).toISOString();

function openJob(number, fields = {}) {
  return {
    jobId: jobId(number),
    campus: 'open',
    posterId: POSTER.sub,
    title: 'Existing job ' + number,
    status: 'OPEN',
    deadline: deadline(20),
    ...fields,
  };
}

function fakeBoard(initialJobs = [], { pageSize = 3, staleReads = 0 } = {}) {
  const jobs = [...initialJobs];
  const sent = [];
  const lines = [];
  let rejectedPost;

  const call = async (route, { as, method = 'GET', body }) => {
    assert.equal(as, POSTER);
    const url = new URL(route, 'https://fake-board.test');
    assert.equal(url.pathname, '/v1/jobs');

    if (method === 'POST') {
      assert.equal(url.search, '');
      sent.push(body);
      if (rejectedPost === sent.length) return { status: 503, body: { message: PRIVATE_TEXT } };
      const job = openJob(100 + sent.length, body);
      jobs.unshift(job);
      return { status: 201, body: { job } };
    }

    assert.equal(method, 'GET');
    const cursor = url.searchParams.get('cursor');
    if (staleReads > 0 && sent.length > 0 && cursor === null) {
      staleReads -= 1;
      return { status: 200, body: { jobs: [], nextCursor: null } };
    }
    const offset = cursor === null ? 0 : Number(cursor.slice('page/'.length));
    const next = offset + pageSize;
    return {
      status: 200,
      body: { jobs: jobs.slice(offset, next), nextCursor: next < jobs.length ? 'page/' + next : null },
    };
  };

  return {
    jobs,
    sent,
    lines,
    rejectPost: (number) => { rejectedPost = number; },
    run: () => refreshSamples({
      call,
      poster: POSTER,
      now: () => NOW,
      pause: async () => {},
      log: (step, fields) => lines.push({ step, ...fields }),
    }),
  };
}

// The API lane owns this schema and may be in a separate checkout until integration.
test('all eight sample jobs parse unchanged with CreateJobInput', async () => {
  const contractsDir = process.env.RAJAI_CONTRACTS_DIR;
  const schema = contractsDir
    ? pathToFileURL(resolve(contractsDir, 'src/schemas.ts'))
    : new URL('../packages/contracts/src/schemas.ts', import.meta.url);
  const { CreateJobInput } = await import(schema.href);
  const jobs = sampleJobs(NOW);

  assert.equal(jobs.length, 8);
  assert.equal(new Set(jobs.map((job) => job.title)).size, 8);
  for (const job of jobs) {
    assert.deepEqual(CreateJobInput.parse(job), job);
    assert.ok(job.listedPrice >= 20 && job.listedPrice <= 80);
    assert.equal(job.deadline, deadline(23));
  }
});

test('an empty board gets eight jobs', async () => {
  const board = fakeBoard();
  const result = await board.run();

  assert.equal(result.before, 0);
  assert.equal(result.postedJobIds.length, 8);
  assert.equal(board.sent.length, 8);
  assert.equal(new Set(board.sent.map((job) => job.title)).size, 8);
  assert.ok(board.sent.every((job) => job.deadline === deadline(23)));
});

test('the refill counts unique fresh open-board jobs from the poster across pages', async () => {
  const first = openJob(1, { title: 'Photocopy my lecture notes' });
  const board = fakeBoard([
    first,
    openJob(2, { posterId: 'different-poster' }),
    openJob(3, { deadline: deadline(12) }),
    openJob(4, { deadline: deadline(1) }),
    openJob(5, { status: 'ASSIGNED' }),
    openJob(6, { campus: 'college.test' }),
    first,
    openJob(7),
    openJob(8),
  ]);
  const result = await board.run();

  assert.equal(result.before, 3);
  assert.equal(result.postedJobIds.length, 5);
  assert.equal(board.sent.length, 5);
  assert.ok(board.sent.every((job) => job.title !== first.title));
});

test('six qualifying jobs across several pages means zero posts', async () => {
  const board = fakeBoard(Array.from({ length: 6 }, (_, i) => openJob(i + 1)), { pageSize: 2 });
  const result = await board.run();

  assert.equal(result.before, 6);
  assert.deepEqual(result.postedJobIds, []);
  assert.deepEqual(board.sent, []);
});

test('the first run confirms visibility before returning and the second run posts nothing', async () => {
  const board = fakeBoard([], { staleReads: 1 });

  const first = await board.run();
  assert.equal(first.postedJobIds.length, 8);
  assert.ok(board.lines.some((line) => line.step === 'verify' && line.fresh === 0));
  assert.ok(board.lines.some((line) => line.step === 'verify' && line.fresh === 8));

  const second = await board.run();
  assert.equal(second.before, 8);
  assert.deepEqual(second.postedJobIds, []);
  assert.equal(board.sent.length, 8);
});

test('a failed feed read stops without posting or exposing the response', async () => {
  const calls = [];
  const call = async (route, { method = 'GET' }) => {
    calls.push([route, method]);
    return { status: 503, body: { message: PRIVATE_TEXT } };
  };

  await assert.rejects(
    refreshSamples({ call, poster: POSTER, now: () => NOW }),
    (error) => /feed.*503/i.test(error.message) && !error.message.includes(PRIVATE_TEXT),
  );
  assert.deepEqual(calls, [['/v1/jobs', 'GET']]);
});

test('a rejected post stops the run and a retry fills only the missing jobs', async () => {
  const board = fakeBoard();
  board.rejectPost(4);

  await assert.rejects(
    board.run(),
    (error) => /post.*503/i.test(error.message) && !error.message.includes(PRIVATE_TEXT),
  );
  assert.equal(board.jobs.length, 3);
  assert.equal(board.sent.length, 4);
  assert.equal(board.lines.filter((line) => line.step === 'post' && line.jobId).length, 3);
  assert.ok(!JSON.stringify(board.lines).includes(PRIVATE_TEXT));

  const retry = await board.run();
  assert.equal(retry.before, 3);
  assert.equal(retry.postedJobIds.length, 5);
  assert.equal(board.jobs.length, 8);
  assert.equal(new Set(board.jobs.map((job) => job.title)).size, 8);
});

test('a repeating feed cursor stops before posting', async () => {
  let calls = 0;
  const call = async (_route, { method = 'GET' }) => {
    assert.equal(method, 'GET');
    assert.ok(++calls <= 2, 'a repeated cursor must stop the read');
    return { status: 200, body: { jobs: [], nextCursor: 'repeated-cursor' } };
  };

  await assert.rejects(refreshSamples({ call, poster: POSTER }), /feed.*repeated cursor/i);
});
