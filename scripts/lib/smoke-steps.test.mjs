import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runSteps, STEPS } from './smoke-steps.mjs';

const CODE = '4821';
const BOARD = 'smoke.oddjobs.test';
const MARKER = 'fixture-marker';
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

// An API in memory that follows sections 5.1 to 5.5 of docs/PLAN.md as far as
// the ten steps go, with who may do what. Each name in `faults` breaks one
// rule, or uses one freedom that the contract leaves. `sent` lists every
// request as `<method> <route> as <who>`, and `requests` adds its body.
function fakeApi(faults = {}) {
  const records = new Map();
  const sent = [];
  const requests = [];
  const feedReads = new Map();
  const now = () => new Date().toISOString();

  const refuse = (status, code, current) => {
    const res = refusal(status, code, status === 409 && faults.conflictsHaveNoCurrent ? undefined : current);
    if (faults.refusalsHaveNoRequestId) delete res.body.error.requestId;
    return res;
  };
  // `view` is a record, or what a record held before its last write.
  const seenBy = (view, sub) => {
    const { handoffCode, dropExact, ...open } = view.job;
    const shown = { ...open, ...(faults.answersHoldAPlace && { lat: 1, lon: 2 }) };
    if (sub === view.job.posterId) return { ...shown, dropExact, handoffCode };
    if (sub === view.job.runnerId) return { ...shown, dropExact };
    return {
      ...shown,
      ...(faults.strangerSeesDropExact && view.job.status !== 'OPEN' && { dropExact }),
      ...(faults.closedJobShowsTheCode && view.job.status === 'DONE' && { handoffCode }),
    };
  };
  const state = (thing) => ({ status: thing.status, version: thing.version });
  // Every write of a job goes through here, so that a read can lag it.
  const write = (record, change) => {
    record.old = { job: { ...record.job }, offers: new Map([...record.offers].map(([key, offer]) => [key, { ...offer }])) };
    record.lag = faults.detailReadsLag ?? 0;
    Object.assign(record.job, change, { version: record.job.version + 1, updatedAt: now() });
  };

  const call = async (route, { as, method = 'GET', body } = {}) => {
    sent.push(`${method} ${route} as ${as?.label ?? 'nobody'}`);
    requests.push(body === undefined ? [sent.at(-1)] : [sent.at(-1), body]);
    const [path, query] = route.split('?');
    if (method === 'GET' && path === '/health') return answer(200, { ok: !faults.healthSaysNotOk, stage: 'dev-fake' });
    if (as === undefined) return answer(401, faults.noTokenAnswerHoldsJobs ? { jobs: [] } : { message: 'Unauthorized' });
    const me = as.sub;

    if (path === '/v1/jobs' && method === 'POST') {
      const refused = body?.title?.includes('attendance') && !faults.acceptsTheRefusedText;
      if (refused && !faults.storesTheRefusedJob) return refuse(422, 'ITEM_BLOCKED');
      const problem = draftProblem(body);
      if (problem) return problem;
      const jobId = `01JFAKE${String(records.size + 1).padStart(19, '0')}`;
      const job = {
        jobId, campus: faults.postsOnTheOpenBoard ? 'open' : BOARD, ...body, status: 'OPEN', posterId: me, posterName: as.label,
        version: 1, handoffCode: CODE, createdAt: now(), updatedAt: now(),
      };
      const record = { job, offers: new Map(), wrongTries: 0 };
      records.set(jobId, record);
      return refused ? refuse(422, 'ITEM_BLOCKED') : answer(201, { job: seenBy(record, me) });
    }
    if (path === '/v1/jobs' && method === 'GET') {
      // The index lags each reader by itself.
      feedReads.set(me, (feedReads.get(me) ?? 0) + 1);
      if (faults.feedShowsNoJob || feedReads.get(me) <= (faults.feedLagsReads ?? 0)) return answer(200, { jobs: [], nextCursor: null });
      const jobs = [...records.values()]
        .filter((record) => record.job.status === 'OPEN' && record.job.campus === BOARD)
        .reverse()
        .map((record) => seenBy(record, faults.feedShowsDropExact ? record.job.posterId : me));
      if (faults.feedShowsACodeOnAnotherJob) jobs.push({ ...jobs[0], jobId: '01JFAKE0000000000000000009', dropExact: 'Room 9', handoffCode: CODE });
      if (faults.feedPutsTheJobOnPageTwo && query !== 'cursor=c2') {
        return answer(200, { jobs: [{ ...jobs[0], jobId: '01JFAKE0000000000000000009', title: 'Another job' }], nextCursor: 'c2' });
      }
      return answer(200, { jobs, nextCursor: null });
    }
    if (path === '/v1/jobs/mine' && method === 'GET') {
      const mine = (keep) => [...records.values()].filter(keep).map((record) => seenBy(record, me));
      return answer(200, {
        posted: mine((record) => record.job.posterId === me),
        running: mine((record) => record.job.runnerId === me),
        offered: mine((record) => record.offers.has(me)),
      });
    }

    const [, jobId, action, runnerId, move] =
      path.match(/^\/v1\/jobs\/([^/]+)(?:\/(claim|offers|handoff|cancel))?(?:\/([^/]+)\/(accept|counter))?$/) ?? [];
    const record = records.get(jobId);
    if (record === undefined) return refuse(404, 'NOT_FOUND');
    const { job, offers } = record;
    const isPoster = me === job.posterId;

    if (method === 'GET' && action === undefined) {
      const view = record.lag > 0 ? record.old : record;
      if (record.lag > 0) record.lag -= 1;
      const everyone = faults.strangerSeesOffers || (faults.closedJobShowsOffers && view.job.status === 'DONE');
      const shown = [...view.offers.values()].filter((offer) => isPoster || offer.runnerId === me || everyone);
      const seen = seenBy(view, me);
      if (record.secondHolder === me) Object.assign(seen, { runnerId: me, runnerName: as.label });
      return answer(200, { job: seen, offers: shown.map((offer) => ({ ...offer, history: [...offer.history] })) });
    }
    if (method !== 'POST') return refuse(404, 'NOT_FOUND');

    if (action === 'claim') {
      if (isPoster) return refuse(403, 'OWN_JOB');
      if (job.status !== 'OPEN' && !faults.everyClaimWins) {
        if (faults.secondHolder && as.label === 'runner-02') record.secondHolder = me;
        return refuse(409, 'JOB_NOT_OPEN', state(job));
      }
      write(record, { status: 'ASSIGNED', runnerId: me, runnerName: as.label, agreedPrice: job.listedPrice });
      return answer(200, { job: seenBy(record, me) });
    }
    if (action === 'offers' && runnerId === undefined) {
      if (isPoster) return refuse(403, 'OWN_JOB');
      if (job.status !== 'OPEN') return refuse(409, 'JOB_NOT_OPEN', state(job));
      if (offers.has(me)) return refuse(409, 'OFFER_EXISTS', state(offers.get(me)));
      const offer = {
        jobId, runnerId: me, runnerName: as.label, price: body.price, lastProposedBy: 'RUNNER', round: 1, status: 'PENDING',
        history: [{ by: 'RUNNER', price: body.price, note: body.note, at: now() }],
        version: faults.offerVersionsStartAtSeven ? 7 : 1, createdAt: now(), updatedAt: now(),
      };
      offers.set(me, offer);
      return answer(201, { offer: { ...offer } });
    }
    if (action === 'offers') {
      const offer = offers.get(runnerId);
      if (offer === undefined || (!isPoster && me !== runnerId)) return refuse(404, 'NOT_FOUND');
      const party = isPoster ? 'POSTER' : 'RUNNER';
      const ownTurn = offer.lastProposedBy === party;
      if (offer.status !== 'PENDING') return refuse(409, move === 'accept' ? 'JOB_NOT_OPEN' : 'OFFER_CLOSED', state(offer));
      if (ownTurn && !faults.ownAcceptWorks && !faults.ownAcceptWritesBehindA409) return refuse(409, 'NOT_YOUR_TURN', state(offer));
      if (body?.version !== offer.version) return refuse(409, 'OFFER_CHANGED', state(offer));
      if (move === 'counter') {
        Object.assign(offer, { price: body.price, lastProposedBy: party, round: offer.round + 1, version: offer.version + 1, updatedAt: now() });
        if (!faults.counterAppendsNoHistory) offer.history.push({ by: party, price: body.price, note: body.note, at: now() });
        return answer(200, { offer: { ...offer, ...(faults.counterAnswerShowsTheOldPrice && { price: 30 }) } });
      }
      write(record, { status: 'ASSIGNED', runnerId, runnerName: offer.runnerName, agreedPrice: offer.price });
      Object.assign(offer, { status: 'ACCEPTED', version: offer.version + 1, updatedAt: now() });
      if (ownTurn && faults.ownAcceptWritesBehindA409) return refuse(409, 'NOT_YOUR_TURN', state(offer));
      return answer(200, { job: seenBy(record, me), offer: { ...offer, ...(faults.acceptAnswerLeavesTheOfferPending && { status: 'PENDING' }) } });
    }
    if (action === 'handoff') {
      if (me !== job.runnerId) return refuse(403, 'FORBIDDEN');
      const right = body?.code === job.handoffCode;
      // The repeat of section 5.2: the runner who closed the job sends the right code again.
      if (job.status === 'DONE' && right) return answer(200, { job: seenBy(record, me) });
      if (!['ASSIGNED', 'PICKED_UP'].includes(job.status)) return refuse(409, 'BAD_STATE', state(job));
      if (!right && !faults.anyCodeCloses) {
        record.wrongTries += 1;
        if (faults.wrongCodeClosesBehindA422) write(record, { status: 'DONE' });
        return refuse(422, 'BAD_CODE', { triesLeft: 5 - record.wrongTries });
      }
      write(record, { status: 'DONE' });
      return answer(200, { job: seenBy(record, me) });
    }
    if (action === 'cancel') {
      if (!isPoster) return refuse(403, 'FORBIDDEN');
      if (!['OPEN', 'ASSIGNED'].includes(job.status) && !faults.cancelClosesADoneJob) return refuse(409, 'BAD_STATE', state(job));
      write(record, { status: 'CANCELLED' });
      return answer(200, { job: seenBy(record, me) });
    }
    return refuse(404, 'NOT_FOUND');
  };
  return { call, sent, requests };
}

// Runs the ten steps and returns the lines by step number.
async function run(call, { signedIn = true, people = PEOPLE } = {}) {
  const lines = [];
  const pauses = [];
  const passed = await runSteps({
    call,
    people: signedIn ? people : undefined,
    signInProblem: 'the sign-in gave no tokens (NotAuthorizedException)',
    stage: 'dev-fake',
    marker: MARKER,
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
  assert.deepEqual(lines.filter((line) => line.includes('rereads=')), []);
});

test('each request goes out as the user and with the body that the contract names for it', async () => {
  const api = fakeApi();
  const started = Date.now();
  await run(api.call);
  const job = '/v1/jobs/01JFAKE0000000000000000001';
  const race = '/v1/jobs/01JFAKE0000000000000000002';
  // Every text and number below is written here, and none comes from the script.
  const draft = {
    kind: 'FETCH', title: 'Smoke milk run', details: '', pickup: 'Campus parlour', dropArea: 'BH-3',
    dropExact: 'Room 214', listedPrice: 20, deadline: 'in 20 minutes',
  };
  const isClaim = ([line]) => line.includes('/claim as ');
  const isLoserRead = ([line]) => line.startsWith(`GET ${race} as runner-`);
  const requests = api.requests.map(([line, body]) => {
    if (body?.deadline === undefined) return body === undefined ? [line] : [line, body];
    const minutesAhead = (Date.parse(body.deadline) - started) / 60_000;
    assert.ok(minutesAhead > 19.9 && minutesAhead < 20.1, `a deadline ${minutesAhead} minutes ahead`);
    return [line, { ...body, deadline: 'in 20 minutes' }];
  });
  assert.deepEqual(requests.filter((entry) => !isClaim(entry) && !isLoserRead(entry)), [
    ['GET /health as nobody'],
    ['GET /v1/jobs as nobody'],
    ['POST /v1/jobs as poster', draft],
    ['POST /v1/jobs as poster', { ...draft, title: 'mark my attendance in the 9 am class', details: 'Smoke marker fixture-marker' }],
    ['GET /v1/jobs as poster'],
    ['GET /v1/jobs/mine as poster'],
    ['GET /v1/jobs as runner-01'],
    [`POST ${job}/offers as runner-01`, { price: 30, note: 'Smoke offer' }],
    [`POST ${job}/offers/sub-runner-01/accept as runner-01`, { version: 1 }],
    [`GET ${job} as poster`],
    [`POST ${job}/offers/sub-runner-01/counter as poster`, { price: 25, note: 'Smoke counter', version: 1 }],
    [`POST ${job}/offers/sub-runner-01/accept as runner-01`, { version: 2 }],
    ['POST /v1/jobs as poster', { ...draft, title: 'Smoke race' }],
    [`GET ${race} as poster`],
    [`GET ${job} as poster`],
    [`GET ${job} as runner-01`],
    [`GET ${job} as runner-02`],
    [`POST ${job}/handoff as runner-01`, { code: '4822' }],
    [`GET ${job} as poster`],
    [`POST ${job}/handoff as runner-01`, { code: '4821' }],
    [`POST ${job}/cancel as poster`],
    [`GET ${job} as poster`],
    [`GET ${job} as runner-02`],
    [`GET ${job} as poster`],
  ]);
  const runnerLabels = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((number) => `runner-${number}`);
  assert.deepEqual(requests.filter(isClaim).sort(), runnerLabels.map((label) => [`POST ${race}/claim as ${label}`]));
  // The first claim to arrive wins in this API, so runner 1 holds the race job.
  assert.deepEqual(requests.filter(isLoserRead).sort(), runnerLabels.slice(1).map((label) => [`GET ${race} as ${label}`]));
});

test('the ten claims are all on their way before the first of them is answered', async () => {
  const api = fakeApi();
  let arrived = 0;
  let allArrived;
  const tenArrived = new Promise((resolve) => { allArrived = resolve; });
  const arrivedAtAnswer = [];
  const held = async (route, options) => {
    if (!route.endsWith('/claim')) return api.call(route, options);
    arrived += 1;
    if (arrived === 10) allArrived();
    // A script that sends the claims one after another waits here for the timer.
    await Promise.race([tenArrived, new Promise((resolve) => { setTimeout(resolve, 200); })]);
    arrivedAtAnswer.push(arrived);
    return api.call(route, options);
  };
  const { passed } = await run(held);
  assert.deepEqual(arrivedAtAnswer, Array.from({ length: 10 }, () => 10));
  assert.equal(passed, STEPS);
});

test('a line holds the job ids, and never the code, a sub, the drop-off place or the marker', async () => {
  const { lines, line } = await run(fakeApi().call);
  assert.match(line(3), / jobId=01JFAKE0000000000000000001$/);
  assert.match(line(8), / jobId=01JFAKE0000000000000000002 claims=\[1 x 200, 9 x 409 JOB_NOT_OPEN\] spreadMs=\d+$/);
  const text = lines.join('\n');
  for (const hidden of [CODE, '4822', 'sub-', 'Room 214', '@', MARKER]) {
    assert.equal(text.includes(hidden), false, hidden);
  }
});

// What an answer may hold that no line may repeat: a code, a sub, an address, a token and a place.
const PRIVATE = ['4821', 'sub-runner-02', 'someone@college.example', 'eyJhbGciOiJSUzI1NiJ9', 'Room 214'];

test('a value that the API chose never reaches a line, whatever field holds it', async () => {
  for (const secret of PRIVATE) {
    const api = fakeApi();
    // Each answer carries the value where the script reads a status, an id, a version and an error code.
    const tainted = async (route, options) => {
      const res = await api.call(route, options);
      const body = structuredClone(res.body);
      if (body?.job) Object.assign(body.job, { status: secret, version: secret, agreedPrice: secret });
      if (body?.offer) Object.assign(body.offer, { status: secret, round: secret, price: secret });
      if (body?.error) Object.assign(body.error, { code: secret });
      if (route === '/health') Object.assign(body, { stage: secret });
      return { status: res.status, body };
    };
    const { lines } = await run(tainted);
    assert.equal(lines.length, STEPS);
    assert.equal(lines.join('\n').includes(secret), false, secret);
  }
});

test('a job id that is not a ULID is not printed and not sent', async () => {
  for (const secret of ['4821', 'sub-runner-02', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']) {
    const api = fakeApi();
    const tainted = async (route, options) => {
      const res = await api.call(route, options);
      return res.body?.job ? { status: res.status, body: { ...res.body, job: { ...res.body.job, jobId: secret } } } : res;
    };
    const { lines, line } = await run(tainted);
    assert.equal(lines.join('\n').includes(secret), false, secret);
    assert.match(line(3), /^FAIL 03 .*the post: the answer holds no usable job\.jobId$/);
    assert.match(line(5), /: blocked, step 3 gave no job$/);
  }
});

test('the red run: against a stub, steps 1 and 2 pass, 3, 4 and 8 name the 501, and the rest are blocked', async () => {
  const stub = async (route, { as } = {}) => {
    if (route === '/health') return answer(200, { ok: true, stage: 'dev-fake' });
    return as === undefined ? answer(401, { message: 'Unauthorized' }) : refusal(501, 'INTERNAL');
  };
  const { passed, lines, line } = await run(stub);
  assert.equal(passed, 2);
  assert.deepEqual(failed(lines), [3, 4, 5, 6, 7, 8, 9, 10]);
  for (const number of [1, 2]) assert.match(line(number), /^PASS/);
  for (const number of [3, 4, 8]) assert.match(line(number), /^FAIL .*got 501 INTERNAL$/);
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

// Eleven sign-ins that gave fewer than eleven people.
const CROWDS = {
  'two runners with one sub': { ...PEOPLE, runners: PEOPLE.runners.map((runner, i) => (i === 9 ? { ...runner, sub: 'sub-runner-01' } : runner)) },
  'a runner with the sub of the poster': { ...PEOPLE, runners: [{ ...PEOPLE.runners[0], sub: 'sub-poster' }, ...PEOPLE.runners.slice(1)] },
  'a runner with an empty sub': { ...PEOPLE, runners: [{ ...PEOPLE.runners[0], sub: '' }, ...PEOPLE.runners.slice(1)] },
  'a runner with no sub': { ...PEOPLE, runners: [{ label: 'runner-01' }, ...PEOPLE.runners.slice(1)] },
  'nine runners': { ...PEOPLE, runners: PEOPLE.runners.slice(1) },
};

for (const [what, people] of Object.entries(CROWDS)) {
  test(`with ${what}, steps 3 to 10 are blocked before any of them sends a request`, async () => {
    const api = fakeApi();
    const { passed, lines, line } = await run(api.call, { people });
    assert.equal(passed, 2);
    assert.deepEqual(failed(lines), [3, 4, 5, 6, 7, 8, 9, 10]);
    assert.match(line(3), /: blocked, the sign-in did not give eleven distinct user ids$/);
    assert.deepEqual(api.sent, ['GET /health as nobody', 'GET /v1/jobs as nobody']);
  });
}

test('a request that gets no answer fails its step, and no step throws', async () => {
  const { passed, lines } = await run(async () => answer(0, undefined));
  assert.equal(passed, 0);
  assert.equal(lines.length, STEPS);
  assert.match(lines[0], /^FAIL 01 GET \/health: the health answer: expected 200, got no answer$/);
});

test('a call that throws fails its step with the kind of the error, never its message, and the run goes on', async () => {
  const { passed, lines } = await run(async () => { throw new TypeError('no route for someone@college.example with the code 4821'); });
  assert.equal(passed, 0);
  assert.equal(lines.length, STEPS);
  assert.equal(lines[0], 'FAIL 01 GET /health: the step threw TypeError');
  const text = lines.join('\n');
  for (const hidden of ['no route', 'someone', '4821', 'message=']) assert.equal(text.includes(hidden), false, hidden);
});

test('an error with a name that the script does not know is called by no name', async () => {
  const odd = Object.assign(new Error('fixture'), { name: 'sub-runner-02' });
  const { lines } = await run(async () => { throw odd; });
  assert.equal(lines[0], 'FAIL 01 GET /health: the step threw UnlistedError');
});

test('step 5 waits for a feed that lags, and gives up after five reads', async () => {
  const lagging = await run(fakeApi({ feedLagsReads: 2 }).call);
  assert.match(lagging.line(5), /^PASS 05 .*after 3 feed reads.* rereads=2$/);
  assert.deepEqual(lagging.pauses, [500, 500]);
  assert.equal(lagging.passed, STEPS);

  const never = await run(fakeApi({ feedShowsNoJob: true }).call);
  assert.match(never.line(5), /^FAIL 05 .*the job is in none of the 5 feed reads rereads=4$/);
  assert.deepEqual(never.pauses, [500, 500, 500, 500]);
  assert.deepEqual(failed(never.lines), [5]);
});

test('step 5 follows the cursor of the feed to the page that holds the job', async () => {
  const api = fakeApi({ feedPutsTheJobOnPageTwo: true });
  const { passed, line, pauses } = await run(api.call);
  assert.match(line(5), /^PASS 05 .*after 2 feed reads/);
  assert.deepEqual(api.sent.filter((entry) => entry.endsWith('as runner-01') && entry.startsWith('GET /v1/jobs')).slice(0, 2), [
    'GET /v1/jobs as runner-01',
    'GET /v1/jobs?cursor=c2 as runner-01',
  ]);
  assert.deepEqual(pauses, []);
  assert.equal(passed, STEPS);
});

test('step 5 stops after five pages of one read of the feed', async () => {
  const api = fakeApi();
  // Every page names a next page, and none holds the job.
  const endless = async (route, options) => {
    const res = await api.call(route, options);
    return route.startsWith('/v1/jobs') && !route.startsWith('/v1/jobs/') && options?.method === undefined && options?.as?.label === 'runner-01'
      ? answer(200, { jobs: [], nextCursor: 'more' })
      : res;
  };
  const { line } = await run(endless);
  assert.match(line(5), /^FAIL 05 .*the job is in none of the 25 feed reads rereads=4$/);
  assert.equal(api.sent.filter((entry) => entry === 'GET /v1/jobs?cursor=more as runner-01').length, 20);
});

test('a read of a job that lags its write once is read again, in steps 8 and 9', async () => {
  const { passed, pauses, lines } = await run(fakeApi({ detailReadsLag: 1 }).call);
  assert.deepEqual(failed(lines), []);
  assert.equal(passed, STEPS);
  // The poster's read of the race job in step 8, and of the assigned job and
  // of the closed job in step 9.
  assert.deepEqual(pauses, [500, 500, 500]);
  // A line that read again says how many times, and no other line does.
  assert.deepEqual(lines.filter((line) => line.includes('rereads=')).map((line) => `${line.slice(5, 7)}${line.slice(line.lastIndexOf(' '))}`), ['08 rereads=1', '09 rereads=2']);
});

test('a read of a job that still lags after five reads fails its step', async () => {
  const { lines, line } = await run(fakeApi({ detailReadsLag: 5 }).call);
  assert.deepEqual(failed(lines), [8, 9, 10]);
  assert.match(line(9), /^FAIL 09 .*the poster's read: job\.status is not "ASSIGNED" rereads=4$/);
});

test('step 6 reads the job again when the read lags the offer', async () => {
  const api = fakeApi();
  let lagged = false;
  // The poster's first read that would show the offer shows none.
  const lagging = async (route, options) => {
    const res = await api.call(route, options);
    if (lagged || options?.as?.label !== 'poster' || options.method !== undefined || !res.body?.offers?.length) return res;
    lagged = true;
    return answer(200, { ...res.body, offers: [] });
  };
  const { passed, pauses, line } = await run(lagging);
  assert.equal(passed, STEPS);
  assert.deepEqual(pauses, [500]);
  assert.match(line(6), /^PASS 06 .* rereads=1$/);
});

test('a read that lags its write and shows a hidden key fails at once', async () => {
  const api = fakeApi();
  const job = '/v1/jobs/01JFAKE0000000000000000001';
  // Runner 2 reads the job as it was before the accept, with the drop-off place.
  const leaking = async (route, options) => {
    const res = await api.call(route, options);
    if (route !== job || options?.as?.label !== 'runner-02') return res;
    return answer(200, { job: { ...res.body.job, status: 'OPEN', dropExact: 'Room 214' }, offers: [] });
  };
  const { line } = await run(leaking);
  assert.match(line(9), /^FAIL 09 .*runner 2's read: the answer holds dropExact$/);
  // Step 9 stopped at the leak, so the poster's read of step 10 waits for a
  // close that never came.
  assert.match(line(10), /^FAIL 10 .*runner 2's read: the answer holds dropExact rereads=4$/);
  // One read in step 9 and one in step 10, and no second try of either.
  assert.equal(api.sent.filter((entry) => entry === `GET ${job} as runner-02`).length, 2);
});

test('a feed read that shows a hidden key ends the feed reads at once', async () => {
  const api = fakeApi();
  // Runner 1's feed holds another job with a handoff code, and not the job of step 3.
  const leaking = async (route, options) => {
    const res = await api.call(route, options);
    if (route !== '/v1/jobs' || options?.as?.label !== 'runner-01') return res;
    return answer(200, { jobs: [{ jobId: '01JFAKE0000000000000000099', status: 'ASSIGNED', handoffCode: CODE }], nextCursor: null });
  };
  const { line, pauses } = await run(leaking);
  assert.match(line(5), /^FAIL 05 .*a feed read holds handoffCode$/);
  assert.deepEqual(pauses, []);
  assert.equal(api.sent.filter((entry) => entry === 'GET /v1/jobs as runner-01').length, 1);
});

test('step 10 reads the closed job again when a read lags the close', async () => {
  const api = fakeApi();
  const job = '/v1/jobs/01JFAKE0000000000000000001';
  // What each reader saw while the job was assigned, and which read after the
  // cancel shows that again: runner 2's first, and the poster's second, because
  // the poster's first is the last read of step 9.
  const assigned = new Map();
  const lagAt = { 'runner-02': 1, poster: 2 };
  const readsAfterCancel = { 'runner-02': 0, poster: 0 };
  let cancelled = false;
  const lagging = async (route, options) => {
    const res = await api.call(route, options);
    if (route === `${job}/cancel`) cancelled = true;
    const reader = options?.as?.label;
    if (route !== job || options.method !== undefined || !(reader in lagAt)) return res;
    if (res.body?.job?.status === 'ASSIGNED') assigned.set(reader, res);
    if (!cancelled) return res;
    readsAfterCancel[reader] += 1;
    return readsAfterCancel[reader] === lagAt[reader] ? assigned.get(reader) : res;
  };
  const { passed, pauses, line } = await run(lagging);
  assert.match(line(10), /^PASS 10 .* rereads=2$/);
  assert.equal(passed, STEPS);
  assert.deepEqual(pauses, [500, 500]);
});

// The answer of a read that lags a write: the same job, still OPEN.
const stillOpen = (res) => answer(200, { ...res.body, job: { ...res.body.job, status: 'OPEN' } });

test('step 9 reads the job again when a runner\'s read lags the accept', async () => {
  const api = fakeApi();
  const job = '/v1/jobs/01JFAKE0000000000000000001';
  // The first read of the job by runner 1 and by runner 2 shows it as OPEN.
  const lagged = new Set();
  const lagging = async (route, options) => {
    const res = await api.call(route, options);
    const reader = options?.as?.label;
    if (route !== job || options.method !== undefined || !['runner-01', 'runner-02'].includes(reader) || lagged.has(reader)) return res;
    lagged.add(reader);
    return stillOpen(res);
  };
  const { passed, pauses, line } = await run(lagging);
  assert.match(line(9), /^PASS 09 .* rereads=2$/);
  assert.equal(passed, STEPS);
  assert.deepEqual(pauses, [500, 500]);
});

test('step 8 reads the job again when a loser\'s read lags the claim', async () => {
  const api = fakeApi();
  const firstJob = '/v1/jobs/01JFAKE0000000000000000001';
  // The first read of the race job by a runner shows it as OPEN.
  let lagged = false;
  const lagging = async (route, options) => {
    const res = await api.call(route, options);
    const aRead = /^\/v1\/jobs\/[0-9A-Z]{26}$/.test(route) && route !== firstJob && options?.method === undefined;
    if (lagged || !aRead || !options?.as?.label.startsWith('runner-')) return res;
    lagged = true;
    return stillOpen(res);
  };
  const { passed, pauses, line } = await run(lagging);
  assert.match(line(8), /^PASS 08 .* rereads=1$/);
  assert.equal(passed, STEPS);
  assert.deepEqual(pauses, [500]);
});

// An API that uses a freedom of sections 5.1 to 5.5, which must pass.
for (const freedom of ['offerVersionsStartAtSeven', 'feedPutsTheJobOnPageTwo']) {
  test(`an API with the freedom ${freedom} passes the ten steps`, async () => {
    const { passed, lines } = await run(fakeApi({ [freedom]: true }).call);
    assert.deepEqual(failed(lines), []);
    assert.equal(passed, STEPS);
  });
}

test('the counter and the accept send back the version that the API gave', async () => {
  const api = fakeApi({ offerVersionsStartAtSeven: true });
  await run(api.call);
  const versions = api.requests.filter(([, body]) => body?.version !== undefined).map(([line, body]) => [line.split(' as ')[1], body.version]);
  assert.deepEqual(versions, [['runner-01', 7], ['poster', 7], ['runner-01', 8]]);
});

// One broken rule of the API, the steps that must fail for it, and what the
// first of them says.
const BROKEN = [
  ['healthSaysNotOk', [1], /^FAIL 01 .*the health answer: body\.ok is not true$/],
  ['noTokenAnswerHoldsJobs', [2], /^FAIL 02 .*the answer with no token: the body is not \{"message":"Unauthorized"\}$/],
  // The job is on another board, so the feed of the smoke users lacks it.
  ['postsOnTheOpenBoard', [3, 5, 8, 9, 10], /^FAIL 03 .*the post: job\.campus is not the board of the smoke users jobId=/],
  ['answersHoldAPlace', [3, 5, 6, 7, 8, 9, 10], /^FAIL 03 .*the post: the answer holds lat jobId=/],
  // The draft is stored, so the feed of step 5 holds it too.
  ['acceptsTheRefusedText', [4, 5], /^FAIL 04 .*the refused post: expected 422 ITEM_BLOCKED, got 201$/],
  ['storesTheRefusedJob', [4, 5], /^FAIL 04 .*the feed holds the draft that the policy refused$/],
  ['refusalsHaveNoRequestId', [4, 6, 8, 9], /^FAIL 04 .*the refused post: error\.requestId is missing$/],
  ['feedShowsDropExact', [5], /^FAIL 05 .*a feed read holds dropExact$/],
  ['feedShowsACodeOnAnotherJob', [5], /^FAIL 05 .*a feed read holds dropExact$/],
  // The job is taken at the offer's price, so the counter comes too late.
  ['ownAcceptWorks', [6, 7, 9, 10], /^FAIL 06 .*the own accept: expected 409 NOT_YOUR_TURN, got 200$/],
  ['ownAcceptWritesBehindA409', [6, 7, 9, 10], /^FAIL 06 .*the read after the own accept: job\.status is not "OPEN"$/],
  ['conflictsHaveNoCurrent', [6, 8, 9], /^FAIL 06 .*the own accept: error\.current is missing$/],
  ['counterAppendsNoHistory', [7], /^FAIL 07 .*the counter: offer\.history does not end with the counter$/],
  ['counterAnswerShowsTheOldPrice', [7], /^FAIL 07 .*the counter: offer\.price is not 25$/],
  ['acceptAnswerLeavesTheOfferPending', [7], /^FAIL 07 .*the accept: offer\.status is not "ACCEPTED"$/],
  ['everyClaimWins', [8], /^FAIL 08 .*expected one 200 and nine 409 JOB_NOT_OPEN, got 10 x 200 /],
  ['secondHolder', [8], /^FAIL 08 .*a loser's read shows that loser as the holder /],
  // Step 9 stops at the reads and sends no code, so step 10 finds the job
  // still assigned.
  ['strangerSeesDropExact', [8, 9, 10], /^FAIL 08 .*a loser's read holds dropExact /],
  ['strangerSeesOffers', [9, 10], /^FAIL 09 .*runner 2's read: the answer holds an offer of another runner$/],
  ['anyCodeCloses', [9], /^FAIL 09 .*the wrong code: expected 422 BAD_CODE, got 200$/],
  ['wrongCodeClosesBehindA422', [9], /^FAIL 09 .*the read after the wrong code: job\.status is not "ASSIGNED"$/],
  ['cancelClosesADoneJob', [9, 10], /^FAIL 09 .*the cancel: expected 409 BAD_STATE, got 200$/],
  ['closedJobShowsTheCode', [10], /^FAIL 10 .*runner 2's read: the answer holds handoffCode$/],
  ['closedJobShowsOffers', [10], /^FAIL 10 .*runner 2's read: the answer holds an offer of another runner$/],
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
  assert.match(line(9), /the poster's read: job\.status is not "ASSIGNED" rereads=12$/);
});
