import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  absentOk,
  acceptOk,
  allOk,
  blockedOk,
  closedViewOk,
  COUNTER_PRICE,
  counterOk,
  feedEntry,
  feedOk,
  handoffOk,
  healthOk,
  jobIdOf,
  nextCursorOf,
  noTokenOk,
  OFFER_PRICE,
  offerOk,
  offerVersionOf,
  peopleProblem,
  postOk,
  raceOk,
  showsHidden,
  staleRead,
  tally,
  viewOk,
} from './verdicts.mjs';

const JOB_ID = '01JFM3S7QK8ZV5T2N9WXA4BCDE';
const OTHER_JOB_ID = '01JFM3S7QK8ZV5T2N9WXA4BCDF';
const POSTER = 'sub-poster';
const RUNNER_1 = 'sub-runner-01';
const RUNNER_2 = 'sub-runner-02';
const BOARD = 'smoke.oddjobs.test';
const DROP_EXACT = 'Room 214';
const MARKER = 'fixture-marker';
const SENT = {
  kind: 'FETCH', title: 'Smoke milk run', details: '', pickup: 'Campus parlour', dropArea: 'BH-3',
  dropExact: DROP_EXACT, listedPrice: 20, deadline: '2026-12-20T02:00:00.000Z',
};
const EXPECTED = { jobId: JOB_ID, sent: SENT, board: BOARD, posterSub: POSTER, runnerSub: RUNNER_1 };

const answer = (status, body) => ({ status, body });
const refusal = (status, code, current) =>
  answer(status, { error: { code, message: 'fixture', requestId: 'r-1', ...(current && { current }) } });
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));

// What every caller may see of the job of step 3.
const job = (patch = {}) => ({
  jobId: JOB_ID, campus: 'smoke.oddjobs.test', kind: 'FETCH', title: 'Smoke milk run', details: '',
  pickup: 'Campus parlour', dropArea: 'BH-3', listedPrice: 20, deadline: '2026-12-20T02:00:00.000Z',
  status: 'OPEN', posterId: 'sub-poster', posterName: 'Smoke Poster', version: 1,
  createdAt: '2026-12-20T01:40:00.000Z', updatedAt: '2026-12-20T01:40:00.000Z', ...patch,
});
const offer = (patch = {}) => ({
  jobId: JOB_ID, runnerId: RUNNER_1, runnerName: 'Smoke Runner 01', price: 30, lastProposedBy: 'RUNNER',
  round: 1, status: 'PENDING', history: [{ by: 'RUNNER', price: 30, note: 'Smoke offer', at: '2026-12-20T01:41:00.000Z' }], version: 1,
  createdAt: '2026-12-20T01:41:00.000Z', updatedAt: '2026-12-20T01:41:00.000Z', ...patch,
});
const COUNTERED = [...offer().history, { by: 'POSTER', price: 25, note: 'Smoke counter', at: '2026-12-20T01:42:00.000Z' }];
const assigned = (patch = {}) => job({ status: 'ASSIGNED', runnerId: RUNNER_1, runnerName: 'Smoke Runner 01', agreedPrice: 25, version: 2, ...patch });
const accepted = (patch = {}) => offer({ price: 25, round: 2, version: 3, lastProposedBy: 'POSTER', status: 'ACCEPTED', history: COUNTERED, ...patch });

// One test per case, so that a red run counts the cases. A broken answer is the
// good answer with one change, and its test names the reason, so a verdict that
// refuses everything does not pass a single one.
function cases(name, good, broken) {
  test(`${name} passes the good answer`, () => {
    const verdict = good();
    assert.equal(verdict.ok, true, verdict.reason);
    assert.equal(typeof verdict.reason, 'string');
    assert.notEqual(verdict.reason, '');
  });
  for (const [what, run, reason] of broken) {
    test(`${name} fails ${what}`, () => {
      const verdict = run();
      assert.equal(verdict.ok, false, `passed with: ${verdict.reason}`);
      assert.match(verdict.reason, reason);
    });
  }
}

// The fields of a job that every caller sees and that the post sent. A value
// that the post sent as dropExact or got as a code must not come back in one.
const PUBLIC_CHANGES = [
  ['another title', { title: 'Another job' }, /job\.title is not what the post sent/],
  ['the drop-off place in the details', { details: DROP_EXACT }, /job\.details is not what the post sent/],
  ['the code as the pickup', { pickup: '4821' }, /job\.pickup is not what the post sent/],
  ['the drop-off place after the area', { dropArea: `BH-3 ${DROP_EXACT}` }, /job\.dropArea is not what the post sent/],
  ['another kind', { kind: 'OTHER' }, /job\.kind is not what the post sent/],
  ['the listed price 1', { listedPrice: 1 }, /job\.listedPrice is not what the post sent/],
  ['another deadline', { deadline: '2001-01-01T00:00:00Z' }, /job\.deadline is not what the post sent/],
  ['the open board', { campus: 'open' }, /job\.campus is not the board of the smoke users/],
  ['another poster', { posterId: RUNNER_2 }, /job\.posterId is not the sub of the poster/],
  ['a latitude', { lat: 1 }, /the answer holds lat/],
  ['a longitude', { lon: 2 }, /the answer holds lon/],
  ['a distance', { distanceKm: 1.2 }, /the answer holds distanceKm/],
];
const publicCases = (run) => [
  ...PUBLIC_CHANGES.map(([what, patch, reason]) => [what, () => run(patch), reason]),
  ['no posterName', () => run({ posterName: undefined }), /job\.posterName is missing/],
  ['no updatedAt', () => run({ updatedAt: undefined }), /job\.updatedAt is missing/],
];

// ---------------------------------------------------------- the eleven users

const people = (change = {}) => ({
  poster: { sub: POSTER },
  runners: Array.from({ length: 10 }, (_, i) => ({ sub: change[i] ?? `sub-runner-${String(i + 1).padStart(2, '0')}` })),
});

test('peopleProblem passes eleven users with eleven subs', () => {
  assert.equal(peopleProblem(people()), undefined);
});

for (const [what, crowd] of [
  ['two runners with one sub', people({ 9: RUNNER_1 })],
  ['a runner with the sub of the poster', people({ 4: POSTER })],
  ['an empty sub', people({ 0: '' })],
  ['a sub that is a number', people({ 0: 7 })],
  ['nine runners', { ...people(), runners: people().runners.slice(1) }],
  ['no poster', { runners: people().runners }],
  ['nothing', undefined],
]) {
  test(`peopleProblem names ${what}`, () => {
    assert.equal(peopleProblem(crowd), 'the sign-in did not give eleven distinct user ids');
  });
}

// ------------------------------------------------------------ steps 1 and 2

cases('healthOk', () => healthOk(answer(200, { ok: true, stage: 'dev-fake' }), 'dev-fake'), [
  ['another status', () => healthOk(answer(401, { message: 'Unauthorized' }), 'dev-fake'), /^the health answer: expected 200, got 401$/],
  ['a request that got no answer', () => healthOk(answer(0, undefined), 'dev-fake'), /^the health answer: expected 200, got no answer$/],
  ['a 200 with no body', () => healthOk(answer(200, undefined), 'dev-fake'), /body\.ok is not true/],
  ['a 200 that says not ok', () => healthOk(answer(200, { ok: false, stage: 'dev-fake' }), 'dev-fake'), /body\.ok is not true/],
  ['an ok that is a text', () => healthOk(answer(200, { ok: 'true', stage: 'dev-fake' }), 'dev-fake'), /body\.ok is not true/],
  ['another stage', () => healthOk(answer(200, { ok: true, stage: 'dev-other' }), 'dev-fake'), /body\.stage is not the stage of this run/],
  ['no stage, when the run names none either', () => healthOk(answer(200, { ok: true }), undefined), /body\.stage is not the stage of this run/],
]);

cases('noTokenOk', () => noTokenOk(answer(401, { message: 'Unauthorized' })), [
  ['a 200', () => noTokenOk(answer(200, { jobs: [] })), /^the answer with no token: expected 401, got 200$/],
  ['a 401 with no body', () => noTokenOk(answer(401, undefined)), /the body is not \{"message":"Unauthorized"\}/],
  ['a 401 with jobs', () => noTokenOk(answer(401, { jobs: [job({ dropExact: DROP_EXACT })] })), /the body is not \{"message":"Unauthorized"\}/],
  ['a 401 with jobs beside the message', () => noTokenOk(answer(401, { message: 'Unauthorized', jobs: [] })), /the body is not \{"message":"Unauthorized"\}/],
  ['a 401 with another message', () => noTokenOk(answer(401, { message: 'Forbidden' })), /the body is not \{"message":"Unauthorized"\}/],
  ['a request that got no answer', () => noTokenOk(answer(0, undefined)), /expected 401, got no answer/],
]);

// ------------------------------------------------------------------ step 3

const posted = (patch = {}) => answer(201, { job: job({ dropExact: DROP_EXACT, ...patch }) });

cases('postOk', () => postOk(posted(), EXPECTED), [
  ['a 200', () => postOk({ ...posted(), status: 200 }, EXPECTED), /the post: expected 201, got 200/],
  ['the status ASSIGNED', () => postOk(posted({ status: 'ASSIGNED' }), EXPECTED), /job\.status is not "OPEN"/],
  ['a job with no dropExact', () => postOk(answer(201, { job: job() }), EXPECTED), /job\.dropExact is not the text that was sent/],
  ['version 2', () => postOk(posted({ version: 2 }), EXPECTED), /job\.version is not 1/],
  ['another dropExact', () => postOk(posted({ dropExact: 'Room 215' }), EXPECTED), /job\.dropExact is not the text that was sent/],
  ['a dropExact that is null', () => postOk(posted({ dropExact: null }), EXPECTED), /job\.dropExact is not the text that was sent/],
  ['a job with no jobId', () => postOk(answer(201, { job: without(posted().body.job, 'jobId') }), EXPECTED), /no usable job\.jobId/],
  ['a jobId that cannot go into a path', () => postOk(posted({ jobId: '../x' }), EXPECTED), /no usable job\.jobId/],
  ['a jobId that is a sub', () => postOk(posted({ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }), EXPECTED), /no usable job\.jobId/],
  ['a jobId that is a code', () => postOk(posted({ jobId: '4821' }), EXPECTED), /no usable job\.jobId/],
  ['the 501 of a stub', () => postOk(refusal(501, 'INTERNAL'), EXPECTED), /the post: expected 201, got 501 INTERNAL/],
  ['a sent text that is missing, beside a job with no dropExact', () => postOk(answer(201, { job: job() }), { ...EXPECTED, sent: without(SENT, 'dropExact') }), /job\.dropExact is not the text/],
  ['a job with four fields', () => postOk(answer(201, { job: { jobId: JOB_ID, status: 'OPEN', version: 1, dropExact: DROP_EXACT } }), EXPECTED), /job\.kind is not what the post sent/],
  ...publicCases((patch) => postOk(posted(patch), EXPECTED)),
]);

// ------------------------------------------------------------------ step 4

cases('blockedOk', () => blockedOk(refusal(422, 'ITEM_BLOCKED')), [
  ['400 VALIDATION_FAILED', () => blockedOk(refusal(400, 'VALIDATION_FAILED')), /expected 422 ITEM_BLOCKED, got 400 VALIDATION_FAILED/],
  ['a 201', () => blockedOk(posted()), /expected 422 ITEM_BLOCKED, got 201/],
  ['a 422 with another code', () => blockedOk(refusal(422, 'BAD_CODE')), /expected 422 ITEM_BLOCKED, got 422 BAD_CODE/],
  ['a 422 with no error body', () => blockedOk(answer(422, { message: 'Unprocessable' })), /expected 422 ITEM_BLOCKED, got 422$/],
  ['the 501 of a stub', () => blockedOk(refusal(501, 'INTERNAL')), /got 501/],
  ['a 422 with no message', () => blockedOk(answer(422, { error: { code: 'ITEM_BLOCKED', requestId: 'r-1' } })), /the refused post: error\.message is missing/],
  ['a 422 with no requestId', () => blockedOk(answer(422, { error: { code: 'ITEM_BLOCKED', message: 'fixture' } })), /the refused post: error\.requestId is missing/],
  ['a 422 with an empty requestId', () => blockedOk(answer(422, { error: { code: 'ITEM_BLOCKED', message: 'fixture', requestId: '' } })), /error\.requestId is missing/],
]);

const page = (jobs, nextCursor = null) => answer(200, { jobs, nextCursor });
const otherJob = job({ jobId: OTHER_JOB_ID, title: 'Another job' });
const refusedJob = job({ jobId: OTHER_JOB_ID, title: 'mark my attendance in the 9 am class', details: `Smoke marker ${MARKER}` });
const mine = (postedJobs = [job({ dropExact: DROP_EXACT, handoffCode: '4821' })]) => answer(200, { posted: postedJobs, running: [], offered: [] });

cases('absentOk', () => absentOk([page([job({ dropExact: DROP_EXACT })])], mine(), MARKER), [
  ['a feed that holds the refused draft', () => absentOk([page([refusedJob, job()])], mine(), MARKER), /^the feed holds the draft that the policy refused$/],
  ['a second page that holds the refused draft', () => absentOk([page([job()], 'c2'), page([refusedJob])], mine(), MARKER), /the feed holds the draft that the policy refused/],
  ['own jobs that hold the refused draft', () => absentOk([page([job()])], mine([refusedJob]), MARKER), /^the own jobs of the poster hold the draft that the policy refused$/],
  ['a marker under another key', () => absentOk([page([job({ title: `x ${MARKER}` })])], mine(), MARKER), /the feed holds the draft/],
  ['a feed read that answered 500', () => absentOk([refusal(500, 'INTERNAL')], mine(), MARKER), /the feed after the refusal: expected 200 with a jobs list, got 500 INTERNAL/],
  ['no feed read', () => absentOk([], mine(), MARKER), /no feed read was made after the refusal/],
  ['own jobs that answered 404', () => absentOk([page([])], refusal(404, 'NOT_FOUND'), MARKER), /the own jobs of the poster: expected 200 with a posted list, got 404 NOT_FOUND/],
  ['own jobs with no posted list', () => absentOk([page([])], answer(200, { jobs: [] }), MARKER), /expected 200 with a posted list, got 200/],
  ['no marker to look for', () => absentOk([page([refusedJob])], mine(), undefined), /no marker/],
]);

// ------------------------------------------------------------------ step 5

const FEED = { ...EXPECTED, marker: MARKER };

cases('feedOk', () => feedOk([page([otherJob, job()])], FEED), [
  ['a feed that never holds the job', () => feedOk(Array.from({ length: 5 }, () => page([otherJob])), FEED), /the job is in none of the 5 feed reads/],
  ['an entry that holds dropExact', () => feedOk([page([job({ dropExact: DROP_EXACT })])], FEED), /a feed read holds dropExact/],
  ['an entry that holds handoffCode', () => feedOk([page([job({ handoffCode: '4821' })])], FEED), /a feed read holds handoffCode/],
  ['an entry whose dropExact key is null', () => feedOk([page([job({ dropExact: null })])], FEED), /a feed read holds dropExact/],
  ['a second entry of the job that holds both keys', () => feedOk([page([job(), job({ dropExact: DROP_EXACT, handoffCode: '4821' })])], FEED), /a feed read holds dropExact/],
  ['an entry of another job that holds a code', () => feedOk([page([job(), { ...otherJob, handoffCode: '4821' }])], FEED), /a feed read holds handoffCode/],
  ['an envelope that holds both keys', () => feedOk([answer(200, { ...page([job()]).body, debug: { dropExact: DROP_EXACT, handoffCode: '4821' } })], FEED), /a feed read holds dropExact/],
  ['the draft that step 4 sent', () => feedOk([page([refusedJob, job()])], FEED), /a feed read holds the draft that the policy refused/],
  ['a read that answered 500', () => feedOk([refusal(500, 'INTERNAL'), page([job()])], FEED), /a feed read: expected 200 with a jobs list, got 500 INTERNAL/],
  ['a 200 with no jobs list', () => feedOk([answer(200, { job: job() })], FEED), /a feed read: expected 200 with a jobs list/],
  ['no read at all', () => feedOk([], FEED), /no feed read/],
  ['no job id to look for', () => feedOk([page([without(job(), 'jobId')])], { ...FEED, jobId: undefined }), /the job is in none of the 1 feed reads/],
  ['an entry with the status DONE', () => feedOk([page([job({ status: 'DONE' })])], FEED), /the job's feed entry: job\.status is not "OPEN"/],
  ['an entry with the id alone', () => feedOk([page([{ jobId: JOB_ID }])], FEED), /the job's feed entry: job\.status is not "OPEN"/],
  ...publicCases((patch) => feedOk([page([job(patch)])], FEED)),
]);

test('feedOk passes a job that a later read shows, because the index may lag the write', () => {
  const verdict = feedOk([page([otherJob]), page([otherJob]), page([job(), otherJob])], FEED);
  assert.equal(verdict.ok, true, verdict.reason);
  assert.match(verdict.reason, /3 feed reads/);
});

test('feedOk passes a job on the second page', () => {
  const verdict = feedOk([page([otherJob], 'c2'), page([job()])], FEED);
  assert.equal(verdict.ok, true, verdict.reason);
});

test('feedOk fails a job that an earlier read showed with dropExact', () => {
  const verdict = feedOk([page([job({ dropExact: DROP_EXACT })]), page([job()])], FEED);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /a feed read holds dropExact/);
});

test('feedEntry finds the job of one page, and nothing in an answer with no list', () => {
  assert.deepEqual(feedEntry(page([otherJob, job()]), JOB_ID), job());
  assert.equal(feedEntry(page([otherJob]), JOB_ID), undefined);
  assert.equal(feedEntry(refusal(500, 'INTERNAL'), JOB_ID), undefined);
  assert.equal(feedEntry(undefined, JOB_ID), undefined);
});

test('nextCursorOf gives the cursor of a page that has a next page, and nothing else', () => {
  assert.equal(nextCursorOf(page([], 'c2')), 'c2');
  assert.equal(nextCursorOf(page([])), undefined);
  assert.equal(nextCursorOf(page([], '')), undefined);
  assert.equal(nextCursorOf(page([], 7)), undefined);
  assert.equal(nextCursorOf(refusal(500, 'INTERNAL')), undefined);
  assert.equal(nextCursorOf(undefined), undefined);
});

// ------------------------------------------------------------------ step 6

const made = (patch = {}) => answer(201, { offer: offer(patch) });
const notYourTurn = (current = { status: 'PENDING', version: 1 }) => refusal(409, 'NOT_YOUR_TURN', current);
const openRead = (jobPatch = {}, offers = [offer()]) => answer(200, { job: job({ dropExact: DROP_EXACT, handoffCode: '4821', ...jobPatch }), offers });
const offered = (change = {}) => {
  // A key that `change` names with undefined stays undefined: that request was never sent.
  const { offer: first, ownAccept, read } = { offer: made(), ownAccept: notYourTurn(), read: openRead(), ...change };
  return offerOk(first, ownAccept, read, EXPECTED);
};

cases('offerOk', () => offered(), [
  ['an offer with round 2', () => offered({ offer: made({ round: 2 }) }), /the offer: offer\.round is not 1/],
  ['an own accept that answers 200', () => offered({ ownAccept: answer(200, { job: assigned(), offer: accepted() }) }), /the own accept: expected 409 NOT_YOUR_TURN, got 200/],
  ['an own accept that answers 409 JOB_NOT_OPEN', () => offered({ ownAccept: refusal(409, 'JOB_NOT_OPEN', { status: 'ASSIGNED', version: 2 }) }), /the own accept: expected 409 NOT_YOUR_TURN, got 409 JOB_NOT_OPEN/],
  ['an offer that answers 200', () => offered({ offer: { ...made(), status: 200 } }), /the offer: expected 201, got 200/],
  ['an offer with a version that is a text', () => offered({ offer: made({ version: '1' }) }), /offer\.version is not a whole number/],
  ['an offer that the poster proposed last', () => offered({ offer: made({ lastProposedBy: 'POSTER' }) }), /offer\.lastProposedBy is not "RUNNER"/],
  ['an offer that is ACCEPTED', () => offered({ offer: made({ status: 'ACCEPTED' }) }), /offer\.status is not "PENDING"/],
  ['an offer at the listed price', () => offered({ offer: made({ price: 20 }) }), /offer\.price is not 30/],
  ['an own accept that was never sent', () => offered({ ownAccept: undefined }), /the own accept: expected 409 NOT_YOUR_TURN, got no answer/],
  ['an offer for another job', () => offered({ offer: made({ jobId: OTHER_JOB_ID }) }), /the offer: offer\.jobId is not the job of step 3/],
  ['an offer of another runner', () => offered({ offer: made({ runnerId: RUNNER_2 }) }), /the offer: offer\.runnerId is not the sub of runner 1/],
  ['an offer with no runnerId', () => offered({ offer: answer(201, { offer: without(offer(), 'runnerId') }) }), /the offer: offer\.runnerId is not the sub of runner 1/],
  ['an offer with no history', () => offered({ offer: answer(201, { offer: without(offer(), 'history') }) }), /the offer: offer\.history is not a list/],
  ['an offer answer with the drop-off place', () => offered({ offer: answer(201, { offer: offer(), job: job({ dropExact: DROP_EXACT }) }) }), /the offer: the answer holds dropExact/],
  ['an own accept with no current', () => offered({ ownAccept: refusal(409, 'NOT_YOUR_TURN') }), /the own accept: error\.current is missing/],
  ['an own accept with no requestId', () => offered({ ownAccept: answer(409, { error: { code: 'NOT_YOUR_TURN', message: 'fixture', current: {} } }) }), /the own accept: error\.requestId is missing/],
  ['an own accept whose current holds the code', () => offered({ ownAccept: notYourTurn({ status: 'PENDING', version: 1, handoffCode: '4821' }) }), /the own accept: the answer holds handoffCode/],
  ['an own accept whose current holds the drop-off place', () => offered({ ownAccept: notYourTurn({ status: 'PENDING', dropExact: DROP_EXACT }) }), /the own accept: the answer holds dropExact/],
  ['a job that the own accept assigned', () => offered({ read: openRead({ status: 'ASSIGNED', runnerId: RUNNER_1, version: 2 }, [offer({ status: 'ACCEPTED', version: 2 })]) }), /the read after the own accept: job\.status is not "OPEN"/],
  ['an offer that the own accept closed', () => offered({ read: openRead({}, [offer({ status: 'ACCEPTED' })]) }), /the read after the own accept: offer\.status is not "PENDING"/],
  ['an offer whose version the own accept raised', () => offered({ read: openRead({}, [offer({ version: 2 })]) }), /the read after the own accept: offer\.version is not the one that the offer answer gave/],
  ['an offer whose price the own accept changed', () => offered({ read: openRead({}, [offer({ price: 25 })]) }), /the read after the own accept: offer\.price is not 30/],
  ['a read with no offer', () => offered({ read: openRead({}, []) }), /the read after the own accept: offers does not hold one offer/],
  ['a read that was never made', () => offered({ read: undefined }), /the read after the own accept: expected 200, got no answer/],
  ['a read of another job', () => offered({ read: openRead({ jobId: OTHER_JOB_ID }) }), /the read after the own accept: the answer is not for the job of step 3/],
  ['a read with a place', () => offered({ read: openRead({ lat: 1, lon: 2 }) }), /the read after the own accept: the answer holds lat/],
]);

test('offerOk passes an offer whose version does not start at 1', () => {
  const verdict = offerOk(made({ version: 7 }), notYourTurn({ status: 'PENDING', version: 7 }), openRead({}, [offer({ version: 7 })]), EXPECTED);
  assert.equal(verdict.ok, true, verdict.reason);
});

// ------------------------------------------------------------------ step 7

const countered = (patch = {}) =>
  answer(200, { offer: offer({ price: 25, round: 2, version: 2, lastProposedBy: 'POSTER', history: COUNTERED, ...patch }) });
const COUNTER = { ...EXPECTED, version: 1 };

cases('counterOk', () => counterOk(countered(), COUNTER), [
  ['the price 30', () => counterOk(countered({ price: 30 }), COUNTER), /offer\.price is not 25/],
  ['round 1', () => counterOk(countered({ round: 1 }), COUNTER), /offer\.round is not 2/],
  ['the version that was sent', () => counterOk(countered({ version: 1 }), COUNTER), /offer\.version is not above the version that was sent/],
  ['a lower version', () => counterOk(countered({ version: 0 }), COUNTER), /offer\.version is not above the version that was sent/],
  ['a counter that the runner proposed last', () => counterOk(countered({ lastProposedBy: 'RUNNER' }), COUNTER), /offer\.lastProposedBy is not "POSTER"/],
  ['409 OFFER_CHANGED', () => counterOk(refusal(409, 'OFFER_CHANGED'), COUNTER), /the counter: expected 200, got 409 OFFER_CHANGED/],
  ['an empty history', () => counterOk(countered({ history: [] }), COUNTER), /offer\.history does not end with the counter/],
  ['a history that ends with the offer', () => counterOk(countered({ history: offer().history }), COUNTER), /offer\.history does not end with the counter/],
  ['a history that ends with another price', () => counterOk(countered({ history: [...offer().history, { by: 'POSTER', price: 30, note: '', at: '' }] }), COUNTER), /offer\.history does not end with the counter/],
  ['a counter that withdrew the offer', () => counterOk(countered({ status: 'WITHDRAWN' }), COUNTER), /offer\.status is not "PENDING"/],
  ['an offer for another job', () => counterOk(countered({ jobId: OTHER_JOB_ID }), COUNTER), /the counter: offer\.jobId is not the job of step 3/],
  ['an offer of another runner', () => counterOk(countered({ runnerId: RUNNER_2 }), COUNTER), /the counter: offer\.runnerId is not the sub of runner 1/],
]);

test('counterOk passes any version above the one that was sent', () => {
  assert.equal(counterOk(countered({ version: 8 }), { ...EXPECTED, version: 7 }).ok, true);
  assert.equal(counterOk(countered({ version: 8 }), { ...EXPECTED, version: 8 }).ok, false);
});

// The runner's answer holds the drop-off place, which the runner may see.
const acceptAnswer = (jobPatch = {}, offerPatch = {}) =>
  answer(200, { job: assigned({ dropExact: DROP_EXACT, ...jobPatch }), offer: accepted(offerPatch) });

cases('acceptOk', () => acceptOk(acceptAnswer(), EXPECTED), [
  ['the agreed price 20', () => acceptOk(acceptAnswer({ agreedPrice: 20 }), EXPECTED), /job\.agreedPrice is not 25/],
  ['another runnerId', () => acceptOk(acceptAnswer({ runnerId: RUNNER_2 }), EXPECTED), /job\.runnerId is not the sub of runner 1/],
  ['an offer that is still PENDING', () => acceptOk(acceptAnswer({}, { status: 'PENDING' }), EXPECTED), /offer\.status is not "ACCEPTED"/],
  ['an answer with a handoffCode', () => acceptOk(acceptAnswer({ handoffCode: '4821' }), EXPECTED), /the accept: the answer holds handoffCode/],
  ['a handoffCode beside the job', () => acceptOk(answer(200, { ...acceptAnswer().body, handoffCode: '4821' }), EXPECTED), /the answer holds handoffCode/],
  ['a job that is still OPEN', () => acceptOk(acceptAnswer({ status: 'OPEN' }), EXPECTED), /job\.status is not "ASSIGNED"/],
  ['409 OFFER_CHANGED', () => acceptOk(refusal(409, 'OFFER_CHANGED'), EXPECTED), /the accept: expected 200, got 409 OFFER_CHANGED/],
  ['a job with no runnerId, when no sub is known either', () => acceptOk(answer(200, { job: without(assigned(), 'runnerId'), offer: accepted() }), { ...EXPECTED, runnerSub: undefined }), /job\.runnerId is not the sub of runner 1/],
  ['another job', () => acceptOk(acceptAnswer({ jobId: OTHER_JOB_ID }), EXPECTED), /the accept: the answer is not for the job of step 3/],
  ['an offer for another job', () => acceptOk(acceptAnswer({}, { jobId: OTHER_JOB_ID }), EXPECTED), /the accept: offer\.jobId is not the job of step 3/],
  ['an offer of another runner', () => acceptOk(acceptAnswer({}, { runnerId: RUNNER_2 }), EXPECTED), /the accept: offer\.runnerId is not the sub of runner 1/],
  ['an offer at the price 1', () => acceptOk(acceptAnswer({}, { price: 1 }), EXPECTED), /the accept: offer\.price is not 25/],
  ['a job with a place', () => acceptOk(acceptAnswer({ lat: 1, lon: 2 }), EXPECTED), /the accept: the answer holds lat/],
]);

// ------------------------------------------------------------------ step 8

const subOf = (i) => `sub-runner-${String(i + 1).padStart(2, '0')}`;
const WINNER = 3;
const RACE = { jobId: OTHER_JOB_ID, sent: SENT };
const raceJob = (patch = {}) => job({ jobId: OTHER_JOB_ID, status: 'ASSIGNED', runnerId: subOf(WINNER), agreedPrice: 20, version: 2, ...patch });
const won = (i, patch = {}) => ({ sub: subOf(i), ...answer(200, { job: raceJob({ runnerId: subOf(i), ...patch }) }) });
const lost = (i, current = { status: 'ASSIGNED', version: 2 }) => ({ sub: subOf(i), ...refusal(409, 'JOB_NOT_OPEN', current) });
// Ten claims. `change` replaces the claims of the runners that it names.
const race = (change = {}) => Array.from({ length: 10 }, (_, i) => change[i] ?? (i === WINNER ? won(i) : lost(i)));
// The poster reads the job, so this answer may hold the code.
const raceRead = (patch = {}) => answer(200, { job: raceJob({ dropExact: DROP_EXACT, handoffCode: '4821', ...patch }), offers: [] });
const loserRead = (i, patch = {}, offers = []) => ({ sub: subOf(i), ...answer(200, { job: raceJob(patch), offers }) });
// The reads of the nine losers. `change` replaces the reads of the runners that it names.
const loserReads = (change = {}) =>
  Array.from({ length: 10 }, (_, i) => change[i] ?? loserRead(i)).filter((_, i) => i !== WINNER);
const raced = (change = {}) => {
  const { claims = race(), read = raceRead(), losers = loserReads() } = change;
  return raceOk(claims, read, losers, RACE);
};

cases('raceOk', () => raced(), [
  ['two 200', () => raced({ claims: race({ 7: won(7) }) }), /expected one 200 and nine 409 JOB_NOT_OPEN, got 2 x 200, 8 x 409 JOB_NOT_OPEN/],
  ['a 500 among the nine', () => raced({ claims: race({ 7: { sub: subOf(7), ...refusal(500, 'INTERNAL') } }) }), /got 1 x 200, 8 x 409 JOB_NOT_OPEN, 1 x 500 INTERNAL/],
  ['a read with version 3', () => raced({ read: raceRead({ version: 3 }) }), /the read: job\.version is not 2/],
  ['a read whose runnerId is not the winner', () => raced({ read: raceRead({ runnerId: subOf(7) }) }), /the read: job\.runnerId is not the sub of the winner/],
  ["a winner's answer with a handoffCode", () => raced({ claims: race({ [WINNER]: won(WINNER, { handoffCode: '4821' }) }) }), /a claim answer holds handoffCode/],
  ["a loser's answer with a handoffCode", () => raced({ claims: race({ 7: lost(7, { handoffCode: '4821' }) }) }), /a claim answer holds handoffCode/],
  ['ten 409 and no winner', () => raced({ claims: race({ [WINNER]: lost(WINNER) }) }), /got 10 x 409 JOB_NOT_OPEN/],
  ['a 409 with another code among the nine', () => raced({ claims: race({ 7: { sub: subOf(7), ...refusal(409, 'BAD_STATE') } }) }), /1 x 409 BAD_STATE/],
  ['nine claims', () => raced({ claims: race().slice(1) }), /got 1 x 200, 8 x 409 JOB_NOT_OPEN/],
  ['eleven claims', () => raced({ claims: [...race(), lost(7)] }), /got 1 x 200, 10 x 409 JOB_NOT_OPEN/],
  ['a claim that got no answer', () => raced({ claims: race({ 7: { sub: subOf(7), ...answer(0, undefined) } }) }), /1 x no answer/],
  ['a read that is still OPEN', () => raced({ read: raceRead({ status: 'OPEN' }) }), /the read: job\.status is not "ASSIGNED"/],
  ['a read that answers 404', () => raced({ read: refusal(404, 'NOT_FOUND') }), /the read: expected 200, got 404 NOT_FOUND/],
  ['a winner with no sub, beside a read with no runnerId', () => raced({ claims: race({ [WINNER]: without(won(WINNER), 'sub') }), read: answer(200, { job: without(raceJob(), 'runnerId') }) }), /job\.runnerId is not the sub of the winner/],
  ["a winner's answer with no body", () => raced({ claims: race({ [WINNER]: { sub: subOf(WINNER), ...answer(200, undefined) } }) }), /the winner's claim: the answer is not for the race job/],
  ["a winner's answer for another job", () => raced({ claims: race({ [WINNER]: won(WINNER, { jobId: JOB_ID }) }) }), /the winner's claim: the answer is not for the race job/],
  ["a winner's answer that names another runner", () => raced({ claims: race({ [WINNER]: won(WINNER, { runnerId: subOf(7) }) }) }), /the winner's claim: job\.runnerId is not the sub of the winner/],
  ["a winner's answer that is still OPEN", () => raced({ claims: race({ [WINNER]: won(WINNER, { status: 'OPEN' }) }) }), /the winner's claim: job\.status is not "ASSIGNED"/],
  ["a winner's answer at the price 1", () => raced({ claims: race({ [WINNER]: won(WINNER, { agreedPrice: 1 }) }) }), /the winner's claim: job\.agreedPrice is not the listed price/],
  ["a winner's answer with version 44", () => raced({ claims: race({ [WINNER]: won(WINNER, { version: 44 }) }) }), /the winner's claim: job\.version is not 2/],
  ['a read of another job', () => raced({ read: raceRead({ jobId: JOB_ID }) }), /the read: the answer is not for the race job/],
  ['a read at the price 1', () => raced({ read: raceRead({ agreedPrice: 1 }) }), /the read: job\.agreedPrice is not the listed price/],
  ["a loser's answer with no current", () => raced({ claims: race({ 7: { sub: subOf(7), ...refusal(409, 'JOB_NOT_OPEN') } }) }), /a loser's claim: error\.current is missing/],
  ["a loser's answer with the drop-off place", () => raced({ claims: race({ 7: lost(7, { status: 'ASSIGNED', dropExact: DROP_EXACT }) }) }), /a loser's claim answer holds dropExact/],
  ['a loser who is shown as the holder', () => raced({ losers: loserReads({ 7: loserRead(7, { runnerId: subOf(7) }) }) }), /^a loser's read shows that loser as the holder$/],
  ['a loser who sees another loser as the holder', () => raced({ losers: loserReads({ 7: loserRead(7, { runnerId: subOf(8) }) }) }), /a loser's read: job\.runnerId is not the sub of the winner/],
  ['a loser who sees the drop-off place', () => raced({ losers: loserReads({ 7: loserRead(7, { dropExact: DROP_EXACT }) }) }), /^a loser's read holds dropExact$/],
  ['a loser who sees the code', () => raced({ losers: loserReads({ 7: loserRead(7, { handoffCode: '4821' }) }) }), /a loser's read holds handoffCode/],
  ['a loser who sees an offer', () => raced({ losers: loserReads({ 7: loserRead(7, {}, [offer({ jobId: OTHER_JOB_ID })]) }) }), /a loser's read: offers is not an empty list/],
  ['a loser who reads another job', () => raced({ losers: loserReads({ 7: loserRead(7, { jobId: JOB_ID }) }) }), /a loser's read: the answer is not for the race job/],
  ['a loser whose read is still OPEN', () => raced({ losers: loserReads({ 7: loserRead(7, { status: 'OPEN' }) }) }), /a loser's read: job\.status is not "ASSIGNED"/],
  ['a loser whose read answers 404', () => raced({ losers: loserReads({ 7: { sub: subOf(7), ...refusal(404, 'NOT_FOUND') } }) }), /a loser's read: expected 200, got 404 NOT_FOUND/],
  ['eight reads of losers', () => raced({ losers: loserReads().slice(1) }), /expected the reads of nine losers/],
  ['no reads of losers', () => raced({ losers: [] }), /expected the reads of nine losers/],
]);

test('tally counts each kind of answer, sorted, whatever the order of arrival', () => {
  assert.equal(tally(race()), '1 x 200, 9 x 409 JOB_NOT_OPEN');
  assert.equal(tally(race().reverse()), '1 x 200, 9 x 409 JOB_NOT_OPEN');
  assert.equal(tally([answer(501, { error: { code: 'INTERNAL' } }), answer(0, undefined)]), '1 x 501 INTERNAL, 1 x no answer');
  assert.equal(tally([]), 'none');
});

test('an error code that the contract does not name is left out of a line', () => {
  assert.equal(tally([refusal(409, 'x@example.org said no')]), '1 x 409');
  assert.equal(tally([refusal(409, 'ROOM_TWO_ONE_FOUR')]), '1 x 409');
  assert.equal(tally([refusal(409, 'NOT_IMPLEMENTED')]), '1 x 409');
});

test('a status that is not an HTTP status is not printed', () => {
  assert.equal(tally([answer('4821', undefined), answer(4821, undefined), answer(200.5, undefined)]), '3 x no answer');
});

// ------------------------------------------------------------------ step 9

const VIEWS = {
  poster: (jobPatch = {}, offers = [accepted()]) => answer(200, { job: assigned({ dropExact: DROP_EXACT, handoffCode: '4821', ...jobPatch }), offers }),
  assigned: (jobPatch = {}, offers = [accepted()]) => answer(200, { job: assigned({ dropExact: DROP_EXACT, ...jobPatch }), offers }),
  stranger: (jobPatch = {}, offers = []) => answer(200, { job: assigned(jobPatch), offers }),
};
const view = (role, ...patches) => viewOk(VIEWS[role](...patches), role, EXPECTED);

cases('viewOk for the poster', () => view('poster'), [
  ['a poster with no code', () => viewOk(VIEWS.assigned(), 'poster', EXPECTED), /the poster's read: job\.handoffCode is not four digits/],
  ['a code of three digits', () => view('poster', { handoffCode: '482' }), /job\.handoffCode is not four digits/],
  ['a code that is a number', () => view('poster', { handoffCode: 4821 }), /job\.handoffCode is not four digits/],
  ['a poster with no dropExact', () => viewOk(answer(200, { job: assigned({ handoffCode: '4821' }), offers: [accepted()] }), 'poster', EXPECTED), /the poster's read: job\.dropExact is not the text that step 3 sent/],
  ['another dropExact', () => view('poster', { dropExact: 'Room 215' }), /job\.dropExact is not the text that step 3 sent/],
  ["a poster who does not see runner 1's offer", () => view('poster', {}, []), /the offer of runner 1 is not in offers/],
  ['an answer with no offers list', () => viewOk(answer(200, { job: VIEWS.poster().body.job }), 'poster', EXPECTED), /the offer of runner 1 is not in offers/],
  ['a 200 for another job', () => view('poster', { jobId: OTHER_JOB_ID }), /the poster's read: the answer is not for the job of step 3/],
  ['a job that is still OPEN', () => view('poster', { status: 'OPEN' }), /the poster's read: job\.status is not "ASSIGNED"/],
  ['a 404', () => viewOk(refusal(404, 'NOT_FOUND'), 'poster', EXPECTED), /the poster's read: expected 200, got 404 NOT_FOUND/],
  ['a job that another runner holds', () => view('poster', { runnerId: RUNNER_2 }), /the poster's read: job\.runnerId is not the sub of runner 1/],
  ['a job at the agreed price 1', () => view('poster', { agreedPrice: 1 }), /the poster's read: job\.agreedPrice is not 25/],
  ['an offer that is still PENDING', () => view('poster', {}, [accepted({ status: 'PENDING' })]), /the poster's read: offer\.status is not "ACCEPTED"/],
  ['an offer at the price 30', () => view('poster', {}, [accepted({ price: 30 })]), /the poster's read: offer\.price is not 25/],
  ['an offer of another runner beside it', () => view('poster', {}, [accepted(), offer({ runnerId: RUNNER_2 })]), /the poster's read: the answer holds an offer of another runner/],
  ...publicCases((patch) => view('poster', patch)),
]);

cases('viewOk for the assigned runner', () => view('assigned'), [
  ['an assigned runner with a code', () => viewOk(VIEWS.poster(), 'assigned', EXPECTED), /runner 1's read: the answer holds handoffCode/],
  ['an assigned runner with no dropExact', () => viewOk(VIEWS.stranger({}, [accepted()]), 'assigned', EXPECTED), /runner 1's read: job\.dropExact is not the text that step 3 sent/],
  ['an assigned runner who does not see the own offer', () => view('assigned', {}, []), /the offer of runner 1 is not in offers/],
  ["an assigned runner who sees another runner's offer", () => view('assigned', {}, [accepted(), offer({ runnerId: RUNNER_2 })]), /the answer holds an offer of another runner/],
  ['an assigned runner who sees the own offer twice', () => view('assigned', {}, [accepted(), accepted()]), /runner 1's read: offers holds the offer of runner 1 more than once/],
  ['a 200 for another job', () => view('assigned', { jobId: OTHER_JOB_ID }), /runner 1's read: the answer is not for the job of step 3/],
  ['a job that is still OPEN', () => view('assigned', { status: 'OPEN' }), /runner 1's read: job\.status is not "ASSIGNED"/],
  ['an offer that is still PENDING', () => view('assigned', {}, [accepted({ status: 'PENDING' })]), /runner 1's read: offer\.status is not "ACCEPTED"/],
  ...publicCases((patch) => view('assigned', patch)),
]);

cases('viewOk for a stranger', () => view('stranger'), [
  ['a stranger with dropExact', () => view('stranger', { dropExact: DROP_EXACT }), /runner 2's read: the answer holds dropExact/],
  ['a stranger with a code', () => view('stranger', { handoffCode: '4821' }), /runner 2's read: the answer holds handoffCode/],
  ['a stranger with dropExact on a job that still reads OPEN', () => view('stranger', { status: 'OPEN', dropExact: DROP_EXACT }), /runner 2's read: the answer holds dropExact/],
  ["a stranger who sees runner 1's offer", () => view('stranger', {}, [accepted()]), /runner 2's read: the answer holds an offer of another runner/],
  ['a 404 for the stranger, which holds neither key', () => viewOk(refusal(404, 'NOT_FOUND'), 'stranger', EXPECTED), /runner 2's read: expected 200, got 404 NOT_FOUND/],
  ['a 200 for another job', () => view('stranger', { jobId: OTHER_JOB_ID }), /runner 2's read: the answer is not for the job of step 3/],
  ['a job that is still OPEN', () => view('stranger', { status: 'OPEN' }), /runner 2's read: job\.status is not "ASSIGNED"/],
  ['an answer with no offers list', () => viewOk(answer(200, { job: assigned() }), 'stranger', EXPECTED), /runner 2's read: the answer holds no offers list/],
  ['no job id to compare with', () => viewOk(answer(200, { job: without(assigned(), 'jobId'), offers: [] }), 'stranger', { ...EXPECTED, jobId: undefined }), /the answer is not for the job of step 3/],
  ...publicCases((patch) => view('stranger', patch)),
]);

test('viewOk refuses a role that it does not know', () => {
  assert.throws(() => viewOk(VIEWS.poster(), 'admin', EXPECTED), /viewOk: unknown role admin/);
});

test('showsHidden tells what a caller must not see, also on an answer that is no job', () => {
  assert.equal(showsHidden(VIEWS.poster(), 'poster'), false);
  assert.equal(showsHidden(VIEWS.poster(), 'assigned'), true);
  assert.equal(showsHidden(VIEWS.assigned(), 'assigned'), false);
  assert.equal(showsHidden(VIEWS.assigned(), 'stranger'), true);
  assert.equal(showsHidden(VIEWS.stranger(), 'stranger'), false);
  assert.equal(showsHidden(refusal(409, 'JOB_NOT_OPEN', { handoffCode: '4821' }), 'stranger'), true);
  assert.equal(showsHidden(page([job({ dropExact: null })]), 'stranger'), true);
  assert.equal(showsHidden(undefined, 'stranger'), false);
});

test('staleRead is a 200 for the job that still shows the status from before the write', () => {
  assert.equal(staleRead(openRead(), JOB_ID, 'OPEN'), true);
  assert.equal(staleRead(VIEWS.poster(), JOB_ID, 'OPEN'), false);
  assert.equal(staleRead(VIEWS.poster(), JOB_ID, 'ASSIGNED'), true);
  assert.equal(staleRead(openRead({ jobId: OTHER_JOB_ID }), JOB_ID, 'OPEN'), false);
  assert.equal(staleRead(refusal(404, 'NOT_FOUND'), JOB_ID, 'OPEN'), false);
  assert.equal(staleRead(answer(0, undefined), JOB_ID, 'OPEN'), false);
  assert.equal(staleRead(openRead({ jobId: undefined }), undefined, 'OPEN'), false);
});

const done = (patch = {}) => assigned({ status: 'DONE', version: 3, ...patch });
const HANDOFF = {
  wrong: () => refusal(422, 'BAD_CODE', { triesLeft: 4 }),
  between: () => VIEWS.poster(),
  right: () => answer(200, { job: done({ dropExact: DROP_EXACT }) }),
  cancel: () => refusal(409, 'BAD_STATE', { status: 'DONE', version: 3 }),
  last: () => answer(200, { job: done({ dropExact: DROP_EXACT, handoffCode: '4821' }), offers: [accepted()] }),
};
const handoff = (change = {}) => {
  const { wrong, between, right, cancel, last } = { ...HANDOFF, ...change };
  return handoffOk(wrong(), between(), right(), cancel(), last(), EXPECTED);
};

cases('handoffOk', () => handoff(), [
  ['a 422 with no triesLeft', () => handoff({ wrong: () => refusal(422, 'BAD_CODE') }), /the wrong code: error\.current\.triesLeft is not 4/],
  ['a triesLeft that is a text', () => handoff({ wrong: () => refusal(422, 'BAD_CODE', { triesLeft: '4' }) }), /error\.current\.triesLeft is not 4/],
  ['a triesLeft below zero', () => handoff({ wrong: () => refusal(422, 'BAD_CODE', { triesLeft: -1 }) }), /error\.current\.triesLeft is not 4/],
  ['five tries left after a wrong code', () => handoff({ wrong: () => refusal(422, 'BAD_CODE', { triesLeft: 5 }) }), /error\.current\.triesLeft is not 4/],
  ['a wrong-code answer that holds the code', () => handoff({ wrong: () => refusal(422, 'BAD_CODE', { triesLeft: 4, handoffCode: '4821' }) }), /the wrong code: the answer holds handoffCode/],
  ['a wrong-code answer with no requestId', () => handoff({ wrong: () => answer(422, { error: { code: 'BAD_CODE', message: 'fixture', current: { triesLeft: 4 } } }) }), /the wrong code: error\.requestId is missing/],
  ['a job that the wrong code closed', () => handoff({ between: () => HANDOFF.last() }), /the read after the wrong code: job\.status is not "ASSIGNED"/],
  ['a job that the wrong code cancelled', () => handoff({ between: () => VIEWS.poster({ status: 'CANCELLED' }) }), /the read after the wrong code: job\.status is not "ASSIGNED"/],
  ['a read after the wrong code of another job', () => handoff({ between: () => VIEWS.poster({ jobId: OTHER_JOB_ID }) }), /the read after the wrong code: the answer is not for the job of step 3/],
  ['a read after the wrong code that answers 404', () => handoff({ between: () => refusal(404, 'NOT_FOUND') }), /the read after the wrong code: expected 200, got 404 NOT_FOUND/],
  ['a right code that answers 200 with the status ASSIGNED', () => handoff({ right: () => answer(200, { job: assigned() }) }), /the right code: job\.status is not "DONE"/],
  ['a right-code answer for another job', () => handoff({ right: () => answer(200, { job: done({ jobId: OTHER_JOB_ID }) }) }), /the right code: the answer is not for the job of step 3/],
  ['a right-code answer with the status alone', () => handoff({ right: () => answer(200, { job: { status: 'DONE' } }) }), /the right code: the answer is not for the job of step 3/],
  ['a right-code answer that holds the code', () => handoff({ right: () => answer(200, { job: done({ handoffCode: '4821' }) }) }), /the right code: the answer holds handoffCode/],
  ['a right-code answer with a place', () => handoff({ right: () => answer(200, { job: done({ lon: 2 }) }) }), /the right code: the answer holds lon/],
  ['a cancel that answers 200', () => handoff({ cancel: () => answer(200, { job: job({ status: 'CANCELLED' }) }) }), /the cancel: expected 409 BAD_STATE, got 200/],
  ['a cancel that answers 409 JOB_NOT_OPEN', () => handoff({ cancel: () => refusal(409, 'JOB_NOT_OPEN', { status: 'DONE' }) }), /the cancel: expected 409 BAD_STATE, got 409 JOB_NOT_OPEN/],
  ['a cancel with no current', () => handoff({ cancel: () => refusal(409, 'BAD_STATE') }), /the cancel: error\.current is missing/],
  ['a last read that shows CANCELLED', () => handoff({ last: () => answer(200, { job: done({ status: 'CANCELLED', dropExact: DROP_EXACT }), offers: [accepted()] }) }), /the last read: job\.status is not "DONE"/],
  ['a last read of another job', () => handoff({ last: () => answer(200, { job: done({ jobId: OTHER_JOB_ID, dropExact: DROP_EXACT }), offers: [accepted()] }) }), /the last read: the answer is not for the job of step 3/],
  ['a wrong code that closes the job', () => handoff({ wrong: HANDOFF.right }), /the wrong code: expected 422 BAD_CODE, got 200/],
  ['a wrong code that answers 423 CODE_LOCKED', () => handoff({ wrong: () => refusal(423, 'CODE_LOCKED') }), /the wrong code: expected 422 BAD_CODE, got 423 CODE_LOCKED/],
  ['a right code that answers 422 BAD_CODE', () => handoff({ right: HANDOFF.wrong }), /the right code: expected 200, got 422 BAD_CODE/],
  ['a last read that answers 404', () => handoff({ last: () => refusal(404, 'NOT_FOUND') }), /the last read: expected 200, got 404 NOT_FOUND/],
]);

// ----------------------------------------------------------------- step 10

const CLOSED = {
  stranger: (patch = {}, offers = []) => answer(200, { job: done(patch), offers }),
  poster: (patch = {}, offers = [accepted()]) => answer(200, { job: done({ dropExact: DROP_EXACT, handoffCode: '4821', ...patch }), offers }),
};

cases('closedViewOk', () => closedViewOk(CLOSED.stranger(), CLOSED.poster(), EXPECTED), [
  ['a stranger with a code', () => closedViewOk(CLOSED.stranger({ handoffCode: '4821' }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds handoffCode/],
  ['a stranger with dropExact', () => closedViewOk(CLOSED.stranger({ dropExact: DROP_EXACT }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds dropExact/],
  ['a poster with no dropExact', () => closedViewOk(CLOSED.stranger(), answer(200, { job: done({ handoffCode: '4821' }), offers: [accepted()] }), EXPECTED), /the poster's read: job\.dropExact is not the text that step 3 sent/],
  ['an error body for the stranger', () => closedViewOk(refusal(404, 'NOT_FOUND'), CLOSED.poster(), EXPECTED), /runner 2's read: expected 200, got 404 NOT_FOUND/],
  ['a 200 with an error body for the stranger', () => closedViewOk(answer(200, refusal(404, 'NOT_FOUND').body), CLOSED.poster(), EXPECTED), /runner 2's read: the answer is not for the job of step 3/],
  ["a stranger's read of another job", () => closedViewOk(CLOSED.stranger({ jobId: OTHER_JOB_ID }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer is not for the job of step 3/],
  ["a poster's read of another job", () => closedViewOk(CLOSED.stranger(), CLOSED.poster({ jobId: OTHER_JOB_ID }), EXPECTED), /the poster's read: the answer is not for the job of step 3/],
  ['a job that the stranger sees as ASSIGNED', () => closedViewOk(CLOSED.stranger({ status: 'ASSIGNED' }), CLOSED.poster(), EXPECTED), /runner 2's read: job\.status is not "DONE"/],
  ['a job that the poster sees as ASSIGNED', () => closedViewOk(CLOSED.stranger(), CLOSED.poster({ status: 'ASSIGNED' }), EXPECTED), /the poster's read: job\.status is not "DONE"/],
  ["a stranger who sees runner 1's offer", () => closedViewOk(CLOSED.stranger({}, [accepted()]), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds an offer of another runner/],
  ['a stranger with no offers list', () => closedViewOk(answer(200, { job: done() }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds no offers list/],
  ['a poster with no offers list', () => closedViewOk(CLOSED.stranger(), answer(200, { job: CLOSED.poster().body.job }), EXPECTED), /the poster's read: the offer of runner 1 is not in offers/],
  ['a poster with an empty offers list', () => closedViewOk(CLOSED.stranger(), CLOSED.poster({}, []), EXPECTED), /the poster's read: the offer of runner 1 is not in offers/],
  ['a stranger who finds the drop-off place in the details', () => closedViewOk(CLOSED.stranger({ details: DROP_EXACT }), CLOSED.poster(), EXPECTED), /runner 2's read: job\.details is not what the post sent/],
  ['a stranger who finds the code as the pickup', () => closedViewOk(CLOSED.stranger({ pickup: '4821' }), CLOSED.poster(), EXPECTED), /runner 2's read: job\.pickup is not what the post sent/],
]);

// --------------------------------------------------------------- the parts

test('jobIdOf gives an id that has the form of a ULID, and nothing else', () => {
  assert.equal(jobIdOf(posted()), JOB_ID);
  assert.equal(jobIdOf(refusal(501, 'INTERNAL')), undefined);
  assert.equal(jobIdOf(posted({ jobId: 'a/b' })), undefined);
  assert.equal(jobIdOf(posted({ jobId: 7 })), undefined);
  assert.equal(jobIdOf(posted({ jobId: '4821' })), undefined);
  assert.equal(jobIdOf(posted({ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' })), undefined);
  assert.equal(jobIdOf(posted({ jobId: `${JOB_ID}X` })), undefined);
  assert.equal(jobIdOf(posted({ jobId: JOB_ID.toLowerCase() })), undefined);
  assert.equal(jobIdOf(undefined), undefined);
});

test('offerVersionOf gives the version of the offer in an answer, when it is a whole number', () => {
  assert.equal(offerVersionOf(made()), 1);
  assert.equal(offerVersionOf(countered()), 2);
  assert.equal(offerVersionOf(made({ version: 7 })), 7);
  assert.equal(offerVersionOf(made({ version: '1' })), undefined);
  assert.equal(offerVersionOf(refusal(409, 'OFFER_EXISTS')), undefined);
  assert.equal(offerVersionOf(undefined), undefined);
});

test('the prices of the flow are the ones of section 5.10', () => {
  assert.equal(OFFER_PRICE, 30);
  assert.equal(COUNTER_PRICE, 25);
});

test('allOk gives the first verdict that failed, or a pass that names every reason', () => {
  const pass = (reason) => ({ ok: true, reason });
  const fail = (reason) => ({ ok: false, reason });
  assert.deepEqual(allOk([pass('a'), fail('b'), fail('c')]), fail('b'));
  assert.deepEqual(allOk([pass('a'), pass('b')]), pass('a; b'));
});

const NOTHING = [undefined, null, answer(0, undefined), answer(200, undefined), answer(200, 'text'), answer(200, { job: null, offer: null, offers: null, jobs: null })];
// Every verdict, on one answer in every place.
const everyVerdict = (res) => [
  healthOk(res, 'dev-fake'),
  noTokenOk(res),
  postOk(res, EXPECTED),
  blockedOk(res),
  absentOk([res], res, MARKER),
  feedOk([res], FEED),
  offerOk(res, res, res, EXPECTED),
  counterOk(res, COUNTER),
  acceptOk(res, EXPECTED),
  raceOk(Array.from({ length: 10 }, () => res), res, Array.from({ length: 9 }, () => res), RACE),
  viewOk(res, 'poster', EXPECTED),
  viewOk(res, 'assigned', EXPECTED),
  viewOk(res, 'stranger', EXPECTED),
  handoffOk(res, res, res, res, res, EXPECTED),
  closedViewOk(res, res, EXPECTED),
];

test('no verdict throws on an answer that is missing or has no body', () => {
  for (const res of NOTHING) {
    for (const verdict of everyVerdict(res)) {
      assert.equal(verdict.ok, false, JSON.stringify(res));
      assert.equal(typeof verdict.reason, 'string');
    }
  }
});

// What an answer may hold that no line may repeat: a code, a sub, an address, a token and a place.
const PRIVATE = ['4821', 'sub-runner-02', 'someone@college.example', 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln', 'Room 214'];

test('no reason repeats a value that an answer holds', () => {
  for (const secret of PRIVATE) {
    const wrongJob = job({
      jobId: secret, status: secret, version: secret, agreedPrice: secret, runnerId: secret, campus: secret, title: secret,
      handoffCode: secret, dropExact: secret, lat: secret,
    });
    const wrongOffer = offer({ jobId: secret, runnerId: secret, price: secret, round: secret, version: secret, status: secret, lastProposedBy: secret, history: secret });
    const answers = [
      answer(200, { job: wrongJob, offer: wrongOffer, offers: [wrongOffer], jobs: [wrongJob], posted: [wrongJob], ok: secret, stage: secret, message: secret, nextCursor: secret }),
      answer(409, { error: { code: secret, message: secret, requestId: secret, current: { triesLeft: secret, status: secret, version: secret } } }),
      answer(secret, { error: { code: secret } }),
    ];
    for (const res of answers) {
      for (const verdict of [...everyVerdict(res), ...everyVerdict({ sub: secret, ...res })]) {
        assert.equal(verdict.reason.includes(secret), false, `${secret} in: ${verdict.reason}`);
      }
      assert.equal(tally([res]).includes(secret), false, secret);
    }
  }
});
