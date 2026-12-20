import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runSteps, STEPS } from './smoke-steps.mjs';

const CODE = '4821';
// The steps read only the sub of a user. The token is the business of `call`.
const user = (label) => ({ label, sub: `sub-${label}` });
const PEOPLE = {
  poster: user('poster'),
  runners: Array.from({ length: 10 }, (_, i) => user(`runner-${String(i + 1).padStart(2, '0')}`)),
};

const answer = (status, body) => ({ status, body });
const refusal = (status, code, current) =>
  answer(status, { error: { code, message: 'fake', requestId: 'r-1', ...(current && { current }) } });

// What section 5.1 of docs/PLAN.md allows in the body of a post. The smoke
// users send no place.
function draftProblem(body) {
  const minutesAhead = (Date.parse(body?.deadline) - Date.now()) / 60_000;
  const textOf = (key, min, max) => typeof body?.[key] === 'string' && body[key].length >= min && body[key].length <= max;
  const right =
    ['FETCH', 'BORROW', 'OTHER'].includes(body?.kind) && textOf('title', 3, 80) && textOf('details', 0, 280) &&
    textOf('pickup', 2, 60) && textOf('dropArea', 2, 40) && textOf('dropExact', 0, 60) &&
    Number.isInteger(body.listedPrice) && body.listedPrice >= 0 && body.listedPrice <= 500 &&
    minutesAhead >= 10 && minutesAhead <= 24 * 60 &&
    Object.keys(body).sort().join() === 'deadline,details,dropArea,dropExact,kind,listedPrice,pickup,title';
  return right ? undefined : refusal(400, 'VALIDATION_FAILED');
}

// An API in memory that follows sections 5.2 to 5.5 of docs/PLAN.md as far as
// the ten steps go, with who may do what. Each name in `faults` breaks one
// rule. `sent` lists every request as `<method> <route> as <who>`.
function fakeApi(faults = {}) {
  const records = new Map();
  const sent = [];
  let feedReads = 0;

  const seenBy = (record, sub) => {
    const { handoffCode, dropExact, ...open } = record.job;
    if (sub === record.job.posterId) return { ...open, dropExact, handoffCode };
    if (sub === record.job.runnerId) return { ...open, dropExact };
    return {
      ...open,
      ...(faults.strangerSeesDropExact && record.job.status !== 'OPEN' && { dropExact }),
      ...(faults.closedJobShowsTheCode && record.job.status === 'DONE' && { handoffCode }),
    };
  };
  const state = (job) => ({ status: job.status, version: job.version });

  const call = async (route, { as, method = 'GET', body } = {}) => {
    sent.push(`${method} ${route} as ${as?.label ?? 'nobody'}`);
    if (method === 'GET' && route === '/health') return answer(200, { ok: true, stage: 'dev-fake' });
    if (as === undefined) return answer(401, { message: 'Unauthorized' });
    const me = as.sub;

    if (route === '/v1/jobs' && method === 'POST') {
      if (body?.title?.includes('attendance') && !faults.acceptsTheRefusedText) return refusal(422, 'ITEM_BLOCKED');
      const problem = draftProblem(body);
      if (problem) return problem;
      const jobId = `01JFAKE${String(records.size + 1).padStart(19, '0')}`;
      const record = { job: { jobId, ...body, status: 'OPEN', posterId: me, version: 1, handoffCode: CODE }, offers: new Map(), wrongTries: 0 };
      records.set(jobId, record);
      return answer(201, { job: seenBy(record, me) });
    }
    if (route === '/v1/jobs' && method === 'GET') {
      feedReads += 1;
      if (faults.feedShowsNoJob || feedReads <= (faults.feedLagsReads ?? 0)) return answer(200, { jobs: [], nextCursor: null });
      const open = [...records.values()].filter((record) => record.job.status === 'OPEN').reverse();
      return answer(200, { jobs: open.map((record) => seenBy(record, faults.feedShowsDropExact ? record.job.posterId : me)), nextCursor: null });
    }

    const [, jobId, action, runnerId, move] =
      route.match(/^\/v1\/jobs\/([^/]+)(?:\/(claim|offers|handoff|cancel))?(?:\/([^/]+)\/(accept|counter))?$/) ?? [];
    const record = records.get(jobId);
    if (record === undefined) return refusal(404, 'NOT_FOUND');
    const { job, offers } = record;
    const isPoster = me === job.posterId;

    if (method === 'GET' && action === undefined) {
      const shown = [...offers.values()].filter((offer) => isPoster || offer.runnerId === me || faults.strangerSeesOffers);
      return answer(200, { job: seenBy(record, me), offers: shown.map((offer) => ({ ...offer })) });
    }
    if (method !== 'POST') return refusal(404, 'NOT_FOUND');

    if (action === 'claim') {
      if (isPoster) return refusal(403, 'OWN_JOB');
      if (job.status !== 'OPEN' && !faults.everyClaimWins) return refusal(409, 'JOB_NOT_OPEN', state(job));
      Object.assign(job, { status: 'ASSIGNED', runnerId: me, agreedPrice: job.listedPrice, version: job.version + 1 });
      return answer(200, { job: seenBy(record, me) });
    }
    if (action === 'offers' && runnerId === undefined) {
      if (isPoster) return refusal(403, 'OWN_JOB');
      if (job.status !== 'OPEN') return refusal(409, 'JOB_NOT_OPEN', state(job));
      if (offers.has(me)) return refusal(409, 'OFFER_EXISTS');
      const offer = { jobId, runnerId: me, runnerName: as.label, price: body.price, lastProposedBy: 'RUNNER', round: 1, status: 'PENDING', history: [], version: 1 };
      offers.set(me, offer);
      return answer(201, { offer: { ...offer } });
    }
    if (action === 'offers') {
      const offer = offers.get(runnerId);
      if (offer === undefined || (!isPoster && me !== runnerId)) return refusal(404, 'NOT_FOUND');
      const party = isPoster ? 'POSTER' : 'RUNNER';
      if (offer.status !== 'PENDING') return refusal(409, move === 'accept' ? 'JOB_NOT_OPEN' : 'OFFER_CLOSED', state(offer));
      if (offer.lastProposedBy === party && !faults.ownAcceptWorks) return refusal(409, 'NOT_YOUR_TURN', state(offer));
      if (body?.version !== offer.version) return refusal(409, 'OFFER_CHANGED', state(offer));
      if (move === 'counter') {
        Object.assign(offer, { price: body.price, lastProposedBy: party, round: offer.round + 1, version: offer.version + 1 });
        return answer(200, { offer: { ...offer } });
      }
      Object.assign(offer, { status: 'ACCEPTED', version: offer.version + 1 });
      Object.assign(job, { status: 'ASSIGNED', runnerId, agreedPrice: offer.price, version: job.version + 1 });
      return answer(200, { job: seenBy(record, me), offer: { ...offer } });
    }
    if (action === 'handoff') {
      if (me !== job.runnerId) return refusal(403, 'FORBIDDEN');
      if (!['ASSIGNED', 'PICKED_UP'].includes(job.status)) return refusal(409, 'BAD_STATE', state(job));
      if (body?.code !== job.handoffCode && !faults.anyCodeCloses) {
        record.wrongTries += 1;
        return refusal(422, 'BAD_CODE', { triesLeft: 5 - record.wrongTries });
      }
      Object.assign(job, { status: 'DONE', version: job.version + 1 });
      return answer(200, { job: seenBy(record, me) });
    }
    if (action === 'cancel') {
      if (!isPoster) return refusal(403, 'FORBIDDEN');
      if (!['OPEN', 'ASSIGNED'].includes(job.status) && !faults.cancelClosesADoneJob) return refusal(409, 'BAD_STATE', state(job));
      Object.assign(job, { status: 'CANCELLED', version: job.version + 1 });
      return answer(200, { job: seenBy(record, me) });
    }
    return refusal(404, 'NOT_FOUND');
  };
  return { call, sent };
}

// Runs the ten steps and returns the lines by step number.
async function run(call, { signedIn = true } = {}) {
  const lines = [];
  const pauses = [];
  const passed = await runSteps({
    call,
    people: signedIn ? PEOPLE : undefined,
    signInProblem: 'the sign-in gave no tokens (NotAuthorizedException)',
    print: (line) => lines.push(line),
    pause: async (ms) => pauses.push(ms),
  });
  return { passed, lines, pauses, line: (number) => lines.find((entry) => entry.slice(5, 7) === String(number).padStart(2, '0')) };
}

const failed = (lines) => lines.filter((line) => line.startsWith('FAIL')).map((line) => Number(line.slice(5, 7)));

test('an API that follows the contract passes the ten steps', async () => {
  const api = fakeApi();
  const { passed, lines, pauses } = await run(api.call);
  assert.deepEqual(lines.filter((line) => !line.startsWith('PASS')), []);
  assert.equal(lines.length, STEPS);
  assert.equal(passed, STEPS);
  assert.deepEqual(lines.map((line) => line.slice(0, 7)), Array.from({ length: STEPS }, (_, i) => `PASS ${String(i + 1).padStart(2, '0')}`));
  assert.deepEqual(pauses, []);
});

test('each request goes out as the user that the contract names for it', async () => {
  const api = fakeApi();
  await run(api.call);
  const job = '/v1/jobs/01JFAKE0000000000000000001';
  const race = '/v1/jobs/01JFAKE0000000000000000002';
  const claims = api.sent.filter((entry) => entry.includes('/claim'));
  assert.deepEqual(api.sent.filter((entry) => !entry.includes('/claim')), [
    'GET /health as nobody',
    'GET /v1/jobs as nobody',
    'POST /v1/jobs as poster',
    'POST /v1/jobs as poster',
    'GET /v1/jobs as runner-01',
    `POST ${job}/offers as runner-01`,
    `POST ${job}/offers/sub-runner-01/accept as runner-01`,
    `POST ${job}/offers/sub-runner-01/counter as poster`,
    `POST ${job}/offers/sub-runner-01/accept as runner-01`,
    'POST /v1/jobs as poster',
    `GET ${race} as poster`,
    `GET ${job} as poster`,
    `GET ${job} as runner-01`,
    `GET ${job} as runner-02`,
    `POST ${job}/handoff as runner-01`,
    `POST ${job}/handoff as runner-01`,
    `POST ${job}/cancel as poster`,
    `GET ${job} as poster`,
    `GET ${job} as runner-02`,
    `GET ${job} as poster`,
  ]);
  assert.deepEqual(claims.sort(), PEOPLE.runners.map((runner) => `POST ${race}/claim as ${runner.label}`));
});

test('a line holds the job ids, and never the code, a sub or the drop-off place', async () => {
  const { lines, line } = await run(fakeApi().call);
  assert.match(line(3), / jobId=01JFAKE0000000000000000001$/);
  assert.match(line(8), / jobId=01JFAKE0000000000000000002 claims=\[1 x 200, 9 x 409 JOB_NOT_OPEN\] spreadMs=\d+$/);
  const text = lines.join('\n');
  for (const hidden of [CODE, '4822', 'sub-', 'Room 214', '@']) {
    assert.equal(text.includes(hidden), false, hidden);
  }
});

test('the red run: against a stub, steps 1 and 2 pass, 3, 4 and 8 name the 501, and the rest are blocked', async () => {
  const stub = async (route, { as } = {}) => {
    if (route === '/health') return answer(200, { ok: true });
    return as === undefined ? answer(401, { message: 'Unauthorized' }) : refusal(501, 'NOT_IMPLEMENTED');
  };
  const { passed, lines, line } = await run(stub);
  assert.equal(passed, 2);
  assert.deepEqual(failed(lines), [3, 4, 5, 6, 7, 8, 9, 10]);
  for (const number of [1, 2]) assert.match(line(number), /^PASS/);
  for (const number of [3, 4, 8]) assert.match(line(number), /^FAIL .*got 501/);
  for (const number of [5, 6, 7, 9, 10]) assert.match(line(number), /^FAIL .*: blocked, step 3 gave no job$/);
});

test('with no tokens, steps 3 to 10 are blocked and send nothing', async () => {
  const api = fakeApi();
  const { passed, lines, line } = await run(api.call, { signedIn: false });
  assert.equal(passed, 2);
  assert.deepEqual(failed(lines), [3, 4, 5, 6, 7, 8, 9, 10]);
  for (const number of [3, 4, 5, 6, 7, 8, 9, 10]) {
    assert.match(line(number), /: blocked, the sign-in gave no tokens \(NotAuthorizedException\)$/);
  }
  assert.deepEqual(api.sent, ['GET /health as nobody', 'GET /v1/jobs as nobody']);
});

test('a request that gets no answer fails its step, and no step throws', async () => {
  const { passed, lines } = await run(async () => answer(0, undefined));
  assert.equal(passed, 0);
  assert.equal(lines.length, STEPS);
  assert.match(lines[0], /^FAIL 01 GET \/health: expected 200, got no answer$/);
});

test('a call that throws fails its step and the run goes on', async () => {
  const { passed, lines } = await run(async () => { throw new TypeError('fixture'); });
  assert.equal(passed, 0);
  assert.equal(lines.length, STEPS);
  assert.match(lines[0], /^FAIL 01 GET \/health: error=TypeError message=fixture$/);
});

test('the text of an error goes through the mask before it reaches a line', async () => {
  const { lines } = await run(async () => { throw new Error('no route for someone@college.example'); });
  assert.match(lines[0], /message=no route for <email>$/);
});

test('step 5 waits for a feed that lags, and gives up after five reads', async () => {
  const lagging = await run(fakeApi({ feedLagsReads: 2 }).call);
  assert.match(lagging.line(5), /^PASS 05 .*after 3 feed reads/);
  assert.deepEqual(lagging.pauses, [500, 500]);
  assert.equal(lagging.passed, STEPS);

  const never = await run(fakeApi({ feedShowsNoJob: true }).call);
  assert.match(never.line(5), /^FAIL 05 .*the job is in none of the 5 feed reads$/);
  assert.deepEqual(never.pauses, [500, 500, 500, 500]);
  assert.deepEqual(failed(never.lines), [5]);
});

// One broken rule of the API, the steps that must fail for it, and what the
// first of them says.
const BROKEN = [
  ['acceptsTheRefusedText', [4], /^FAIL 04 .*the refused post: expected 422 ITEM_BLOCKED, got 201$/],
  ['feedShowsDropExact', [5], /^FAIL 05 .*the job's feed entry holds dropExact$/],
  // The job is taken at the offer's price, so the counter comes too late.
  ['ownAcceptWorks', [6, 7], /^FAIL 06 .*the own accept: expected 409 NOT_YOUR_TURN, got 200$/],
  ['everyClaimWins', [8], /^FAIL 08 .*expected one 200 and nine 409 JOB_NOT_OPEN, got 10 x 200 /],
  // Step 9 stops at the reads and sends no code, so step 10 finds the job
  // still assigned.
  ['strangerSeesDropExact', [9, 10], /^FAIL 09 .*runner 2's read: the answer holds dropExact$/],
  ['strangerSeesOffers', [9, 10], /^FAIL 09 .*runner 2's read: the answer holds an offer of another runner$/],
  ['anyCodeCloses', [9], /^FAIL 09 .*the wrong code: expected 422 BAD_CODE, got 200$/],
  ['cancelClosesADoneJob', [9, 10], /^FAIL 09 .*the cancel: expected 409 BAD_STATE, got 200$/],
  ['closedJobShowsTheCode', [10], /^FAIL 10 .*runner 2's read: the answer holds handoffCode$/],
];

for (const [fault, steps, reason] of BROKEN) {
  test(`an API with the fault ${fault} fails step ${steps.join(' and ')}`, async () => {
    const { passed, lines, line } = await run(fakeApi({ [fault]: true }).call);
    assert.deepEqual(failed(lines), steps);
    assert.equal(passed, STEPS - steps.length);
    assert.match(line(steps[0]), reason);
  });
}

test('step 7 is blocked when step 6 gave no offer', async () => {
  const api = fakeApi();
  const noOffers = (route, options) => (route.endsWith('/offers') ? refusal(500, 'INTERNAL') : api.call(route, options));
  const { lines, line } = await run(noOffers);
  assert.match(line(6), /^FAIL 06 .*the offer: expected 201, got 500 INTERNAL$/);
  assert.match(line(7), /^FAIL 07 .*: blocked, step 6 gave no offer$/);
  // The job was never assigned, so the reads of step 9 and step 10 say so.
  assert.deepEqual(failed(lines), [6, 7, 9, 10]);
  assert.match(line(9), /the poster's read: job\.status is "OPEN", expected "ASSIGNED"$/);
});
