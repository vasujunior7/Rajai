import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  acceptOk,
  allOk,
  blockedOk,
  closedViewOk,
  COUNTER_PRICE,
  counterOk,
  feedEntry,
  feedOk,
  handoffOk,
  jobIdOf,
  OFFER_PRICE,
  offerOk,
  offerVersionOf,
  postOk,
  raceOk,
  statusOk,
  tally,
  viewOk,
} from './verdicts.mjs';

const JOB_ID = '01JFM3S7QK8ZV5T2N9WXA4BCDE';
const OTHER_JOB_ID = '01JFM3S7QK8ZV5T2N9WXA4BCDF';
const RUNNER_1 = 'sub-runner-01';
const RUNNER_2 = 'sub-runner-02';
const DROP_EXACT = 'Room 214';
const SENT = {
  kind: 'FETCH', title: 'Smoke milk run', details: '', pickup: 'Campus parlour', dropArea: 'BH-3',
  dropExact: DROP_EXACT, listedPrice: 20, deadline: '2026-12-20T02:00:00.000Z',
};
const EXPECTED = { jobId: JOB_ID, dropExact: DROP_EXACT, runnerSub: RUNNER_1 };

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
  jobId: JOB_ID, runnerId: RUNNER_1, runnerName: 'Smoke Runner 01', price: OFFER_PRICE, lastProposedBy: 'RUNNER',
  round: 1, status: 'PENDING', history: [], version: 1,
  createdAt: '2026-12-20T01:41:00.000Z', updatedAt: '2026-12-20T01:41:00.000Z', ...patch,
});
const assigned = (patch = {}) => job({ status: 'ASSIGNED', runnerId: RUNNER_1, runnerName: 'Smoke Runner 01', agreedPrice: 25, version: 2, ...patch });
const accepted = (patch = {}) => offer({ price: 25, round: 2, version: 3, lastProposedBy: 'POSTER', status: 'ACCEPTED', ...patch });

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

// ------------------------------------------------------------ steps 1 and 2

cases('statusOk', () => statusOk(answer(200, { ok: true }), 200), [
  ['another status', () => statusOk(answer(401, { message: 'Unauthorized' }), 200), /^expected 200, got 401$/],
  ['a request that got no answer', () => statusOk(answer(0, undefined), 401), /^expected 401, got no answer$/],
]);

// ------------------------------------------------------------------ step 3

const posted = (patch = {}) => answer(201, { job: job({ dropExact: DROP_EXACT, ...patch }) });

cases('postOk', () => postOk(posted(), SENT), [
  ['a 200', () => postOk({ ...posted(), status: 200 }, SENT), /the post: expected 201, got 200/],
  ['the status ASSIGNED', () => postOk(posted({ status: 'ASSIGNED' }), SENT), /job\.status is "ASSIGNED", expected "OPEN"/],
  ['a job with no dropExact', () => postOk(answer(201, { job: job() }), SENT), /job\.dropExact is not the text that was sent/],
  ['version 2', () => postOk(posted({ version: 2 }), SENT), /job\.version is 2, expected 1/],
  ['another dropExact', () => postOk(posted({ dropExact: 'Room 215' }), SENT), /job\.dropExact is not the text that was sent/],
  ['a job with no jobId', () => postOk(answer(201, { job: without(posted().body.job, 'jobId') }), SENT), /no usable job\.jobId/],
  ['a jobId that cannot go into a path', () => postOk(posted({ jobId: '../x' }), SENT), /no usable job\.jobId/],
  ['the 501 of a stub', () => postOk(refusal(501, 'NOT_IMPLEMENTED'), SENT), /the post: expected 201, got 501/],
  ['a sent text that is missing, beside a job with no dropExact', () => postOk(answer(201, { job: job() }), {}), /job\.dropExact is not the text/],
]);

// ------------------------------------------------------------------ step 4

cases('blockedOk', () => blockedOk(refusal(422, 'ITEM_BLOCKED')), [
  ['400 VALIDATION_FAILED', () => blockedOk(refusal(400, 'VALIDATION_FAILED')), /expected 422 ITEM_BLOCKED, got 400 VALIDATION_FAILED/],
  ['a 201', () => blockedOk(posted()), /expected 422 ITEM_BLOCKED, got 201/],
  ['a 422 with another code', () => blockedOk(refusal(422, 'BAD_CODE')), /expected 422 ITEM_BLOCKED, got 422 BAD_CODE/],
  ['a 422 with no error body', () => blockedOk(answer(422, { message: 'Unprocessable' })), /expected 422 ITEM_BLOCKED, got 422$/],
  ['the 501 of a stub', () => blockedOk(refusal(501, 'NOT_IMPLEMENTED')), /got 501/],
]);

// ------------------------------------------------------------------ step 5

const page = (jobs) => answer(200, { jobs, nextCursor: null });
const otherJob = job({ jobId: OTHER_JOB_ID });

cases('feedOk', () => feedOk([page([otherJob, job()])], JOB_ID), [
  ['a feed that never holds the job', () => feedOk(Array.from({ length: 5 }, () => page([otherJob])), JOB_ID), /the job is in none of the 5 feed reads/],
  ['an entry that holds dropExact', () => feedOk([page([job({ dropExact: DROP_EXACT })])], JOB_ID), /feed entry holds dropExact/],
  ['an entry that holds handoffCode', () => feedOk([page([job({ handoffCode: '4821' })])], JOB_ID), /feed entry holds handoffCode/],
  ['an entry whose dropExact key is null', () => feedOk([page([job({ dropExact: null })])], JOB_ID), /feed entry holds dropExact/],
  ['a read that answered 500', () => feedOk([refusal(500, 'INTERNAL'), page([job()])], JOB_ID), /a feed read: expected 200 with a jobs list, got 500 INTERNAL/],
  ['a 200 with no jobs list', () => feedOk([answer(200, { job: job() })], JOB_ID), /a feed read: expected 200 with a jobs list/],
  ['no read at all', () => feedOk([], JOB_ID), /no feed read/],
  ['no job id to look for', () => feedOk([page([without(job(), 'jobId')])], undefined), /the job is in none of the 1 feed reads/],
]);

test('feedOk passes a job that a later read shows, because the index may lag the write', () => {
  const verdict = feedOk([page([otherJob]), page([otherJob]), page([job(), otherJob])], JOB_ID);
  assert.equal(verdict.ok, true, verdict.reason);
  assert.match(verdict.reason, /3 feed reads/);
});

test('feedOk fails a job that an earlier read showed with dropExact', () => {
  const verdict = feedOk([page([job({ dropExact: DROP_EXACT })]), page([job()])], JOB_ID);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /feed entry holds dropExact/);
});

test('feedEntry finds the job of one page, and nothing in an answer with no list', () => {
  assert.deepEqual(feedEntry(page([otherJob, job()]), JOB_ID), job());
  assert.equal(feedEntry(page([otherJob]), JOB_ID), undefined);
  assert.equal(feedEntry(refusal(500, 'INTERNAL'), JOB_ID), undefined);
  assert.equal(feedEntry(undefined, JOB_ID), undefined);
});

// ------------------------------------------------------------------ step 6

const made = (patch = {}) => answer(201, { offer: offer(patch) });
const notYourTurn = () => refusal(409, 'NOT_YOUR_TURN', { status: 'PENDING', version: 1 });

cases('offerOk', () => offerOk(made(), notYourTurn()), [
  ['an offer with round 2', () => offerOk(made({ round: 2 }), notYourTurn()), /the offer: offer\.round is 2, expected 1/],
  ['an own accept that answers 200', () => offerOk(made(), answer(200, { job: assigned(), offer: accepted() })), /the own accept: expected 409 NOT_YOUR_TURN, got 200/],
  ['an own accept that answers 409 JOB_NOT_OPEN', () => offerOk(made(), refusal(409, 'JOB_NOT_OPEN')), /the own accept: expected 409 NOT_YOUR_TURN, got 409 JOB_NOT_OPEN/],
  ['an offer that answers 200', () => offerOk({ ...made(), status: 200 }, notYourTurn()), /the offer: expected 201, got 200/],
  ['an offer with version 2', () => offerOk(made({ version: 2 }), notYourTurn()), /offer\.version is 2, expected 1/],
  ['an offer that the poster proposed last', () => offerOk(made({ lastProposedBy: 'POSTER' }), notYourTurn()), /offer\.lastProposedBy is "POSTER", expected "RUNNER"/],
  ['an offer that is ACCEPTED', () => offerOk(made({ status: 'ACCEPTED' }), notYourTurn()), /offer\.status is "ACCEPTED", expected "PENDING"/],
  ['an offer at the listed price', () => offerOk(made({ price: 20 }), notYourTurn()), /offer\.price is 20, expected 30/],
  ['an own accept that was never sent', () => offerOk(made(), undefined), /the own accept: expected 409 NOT_YOUR_TURN, got no answer/],
]);

// ------------------------------------------------------------------ step 7

const countered = (patch = {}) =>
  answer(200, { offer: offer({ price: COUNTER_PRICE, round: 2, version: 2, lastProposedBy: 'POSTER', ...patch }) });

cases('counterOk', () => counterOk(countered()), [
  ['the price 30', () => counterOk(countered({ price: 30 })), /offer\.price is 30, expected 25/],
  ['round 1', () => counterOk(countered({ round: 1 })), /offer\.round is 1, expected 2/],
  ['version 1', () => counterOk(countered({ version: 1 })), /offer\.version is 1, expected 2/],
  ['a counter that the runner proposed last', () => counterOk(countered({ lastProposedBy: 'RUNNER' })), /offer\.lastProposedBy is "RUNNER", expected "POSTER"/],
  ['409 OFFER_CHANGED', () => counterOk(refusal(409, 'OFFER_CHANGED')), /the counter: expected 200, got 409 OFFER_CHANGED/],
]);

// The runner's answer holds the drop-off place, which the runner may see.
const acceptAnswer = (jobPatch = {}, offerPatch = {}) =>
  answer(200, { job: assigned({ dropExact: DROP_EXACT, ...jobPatch }), offer: accepted(offerPatch) });

cases('acceptOk', () => acceptOk(acceptAnswer(), RUNNER_1), [
  ['the agreed price 20', () => acceptOk(acceptAnswer({ agreedPrice: 20 }), RUNNER_1), /job\.agreedPrice is 20, expected 25/],
  ['another runnerId', () => acceptOk(acceptAnswer({ runnerId: RUNNER_2 }), RUNNER_1), /job\.runnerId is not the sub of runner 1/],
  ['an offer that is still PENDING', () => acceptOk(acceptAnswer({}, { status: 'PENDING' }), RUNNER_1), /offer\.status is "PENDING", expected "ACCEPTED"/],
  ['an answer with a handoffCode', () => acceptOk(acceptAnswer({ handoffCode: '4821' }), RUNNER_1), /the accept: the answer holds handoffCode/],
  ['a handoffCode beside the job', () => acceptOk(answer(200, { ...acceptAnswer().body, handoffCode: '4821' }), RUNNER_1), /the answer holds handoffCode/],
  ['a job that is still OPEN', () => acceptOk(acceptAnswer({ status: 'OPEN' }), RUNNER_1), /job\.status is "OPEN", expected "ASSIGNED"/],
  ['409 OFFER_CHANGED', () => acceptOk(refusal(409, 'OFFER_CHANGED'), RUNNER_1), /the accept: expected 200, got 409 OFFER_CHANGED/],
  ['a job with no runnerId, when no sub is known either', () => acceptOk(answer(200, { job: without(assigned(), 'runnerId'), offer: accepted() }), undefined), /job\.runnerId is not the sub of runner 1/],
]);

// ------------------------------------------------------------------ step 8

const subOf = (i) => `sub-runner-${String(i + 1).padStart(2, '0')}`;
const WINNER = 3;
const raceJob = (patch = {}) => job({ jobId: OTHER_JOB_ID, status: 'ASSIGNED', runnerId: subOf(WINNER), agreedPrice: 20, version: 2, ...patch });
const won = (i, patch = {}) => ({ sub: subOf(i), ...answer(200, { job: raceJob({ runnerId: subOf(i), ...patch }) }) });
const lost = (i) => ({ sub: subOf(i), ...refusal(409, 'JOB_NOT_OPEN', { status: 'ASSIGNED', version: 2 }) });
// Ten claims. `change` replaces the claims of the runners that it names.
const race = (change = {}) => Array.from({ length: 10 }, (_, i) => change[i] ?? (i === WINNER ? won(i) : lost(i)));
// The poster reads the job, so this answer may hold the code.
const raceRead = (patch = {}) => answer(200, { job: raceJob({ dropExact: DROP_EXACT, handoffCode: '4821', ...patch }), offers: [] });

cases('raceOk', () => raceOk(race(), raceRead()), [
  ['two 200', () => raceOk(race({ 7: won(7) }), raceRead()), /expected one 200 and nine 409 JOB_NOT_OPEN, got 2 x 200, 8 x 409 JOB_NOT_OPEN/],
  ['a 500 among the nine', () => raceOk(race({ 7: { sub: subOf(7), ...refusal(500, 'INTERNAL') } }), raceRead()), /got 1 x 200, 8 x 409 JOB_NOT_OPEN, 1 x 500 INTERNAL/],
  ['a read with version 3', () => raceOk(race(), raceRead({ version: 3 })), /the read: job\.version is 3, expected 2/],
  ['a read whose runnerId is not the winner', () => raceOk(race(), raceRead({ runnerId: subOf(7) })), /the read: job\.runnerId is not the sub of the winner/],
  ["a winner's answer with a handoffCode", () => raceOk(race({ [WINNER]: won(WINNER, { handoffCode: '4821' }) }), raceRead()), /a claim answer holds handoffCode/],
  ["a loser's answer with a handoffCode", () => raceOk(race({ 7: { sub: subOf(7), ...refusal(409, 'JOB_NOT_OPEN', { handoffCode: '4821' }) } }), raceRead()), /a claim answer holds handoffCode/],
  ['ten 409 and no winner', () => raceOk(race({ [WINNER]: lost(WINNER) }), raceRead()), /got 10 x 409 JOB_NOT_OPEN/],
  ['a 409 with another code among the nine', () => raceOk(race({ 7: { sub: subOf(7), ...refusal(409, 'BAD_STATE') } }), raceRead()), /1 x 409 BAD_STATE/],
  ['nine claims', () => raceOk(race().slice(1), raceRead()), /got 1 x 200, 8 x 409 JOB_NOT_OPEN/],
  ['eleven claims', () => raceOk([...race(), lost(7)], raceRead()), /got 1 x 200, 10 x 409 JOB_NOT_OPEN/],
  ['a claim that got no answer', () => raceOk(race({ 7: { sub: subOf(7), ...answer(0, undefined) } }), raceRead()), /1 x no answer/],
  ['a read that is still OPEN', () => raceOk(race(), raceRead({ status: 'OPEN' })), /the read: job\.status is "OPEN", expected "ASSIGNED"/],
  ['a read that answers 404', () => raceOk(race(), refusal(404, 'NOT_FOUND')), /the read: expected 200, got 404 NOT_FOUND/],
  ['a winner with no sub, beside a read with no runnerId', () => raceOk(race({ [WINNER]: without(won(WINNER), 'sub') }), answer(200, { job: without(raceJob(), 'runnerId') })), /job\.runnerId is not the sub of the winner/],
]);

test('tally counts each kind of answer, sorted, whatever the order of arrival', () => {
  assert.equal(tally(race()), '1 x 200, 9 x 409 JOB_NOT_OPEN');
  assert.equal(tally(race().reverse()), '1 x 200, 9 x 409 JOB_NOT_OPEN');
  assert.equal(tally([answer(501, { error: { code: 'NOT_IMPLEMENTED' } }), answer(0, undefined)]), '1 x 501 NOT_IMPLEMENTED, 1 x no answer');
  assert.equal(tally([]), 'none');
});

test('an error code that is not a code is left out of a line', () => {
  assert.equal(tally([refusal(409, 'x@example.org said no')]), '1 x 409');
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
  ['a job that is still OPEN', () => view('poster', { status: 'OPEN' }), /the poster's read: job\.status is "OPEN", expected "ASSIGNED"/],
  ['a 404', () => viewOk(refusal(404, 'NOT_FOUND'), 'poster', EXPECTED), /the poster's read: expected 200, got 404 NOT_FOUND/],
]);

cases('viewOk for the assigned runner', () => view('assigned'), [
  ['an assigned runner with a code', () => viewOk(VIEWS.poster(), 'assigned', EXPECTED), /runner 1's read: the answer holds handoffCode/],
  ['an assigned runner with no dropExact', () => viewOk(VIEWS.stranger({}, [accepted()]), 'assigned', EXPECTED), /runner 1's read: job\.dropExact is not the text that step 3 sent/],
  ['an assigned runner who does not see the own offer', () => view('assigned', {}, []), /the offer of runner 1 is not in offers/],
  ["an assigned runner who sees another runner's offer", () => view('assigned', {}, [accepted(), offer({ runnerId: RUNNER_2 })]), /the answer holds an offer of another runner/],
  ['a 200 for another job', () => view('assigned', { jobId: OTHER_JOB_ID }), /runner 1's read: the answer is not for the job of step 3/],
  ['a job that is still OPEN', () => view('assigned', { status: 'OPEN' }), /runner 1's read: job\.status is "OPEN", expected "ASSIGNED"/],
]);

cases('viewOk for a stranger', () => view('stranger'), [
  ['a stranger with dropExact', () => view('stranger', { dropExact: DROP_EXACT }), /runner 2's read: the answer holds dropExact/],
  ['a stranger with a code', () => view('stranger', { handoffCode: '4821' }), /runner 2's read: the answer holds handoffCode/],
  ["a stranger who sees runner 1's offer", () => view('stranger', {}, [accepted()]), /runner 2's read: the answer holds an offer of another runner/],
  ['a 404 for the stranger, which holds neither key', () => viewOk(refusal(404, 'NOT_FOUND'), 'stranger', EXPECTED), /runner 2's read: expected 200, got 404 NOT_FOUND/],
  ['a 200 for another job', () => view('stranger', { jobId: OTHER_JOB_ID }), /runner 2's read: the answer is not for the job of step 3/],
  ['a job that is still OPEN', () => view('stranger', { status: 'OPEN' }), /runner 2's read: job\.status is "OPEN", expected "ASSIGNED"/],
  ['an answer with no offers list', () => viewOk(answer(200, { job: assigned() }), 'stranger', EXPECTED), /runner 2's read: the answer holds no offers list/],
  ['no job id to compare with', () => viewOk(answer(200, { job: without(assigned(), 'jobId'), offers: [] }), 'stranger', { ...EXPECTED, jobId: undefined }), /the answer is not for the job of step 3/],
]);

test('viewOk refuses a role that it does not know', () => {
  assert.throws(() => viewOk(VIEWS.poster(), 'admin', EXPECTED), /viewOk: unknown role admin/);
});

const done = (patch = {}) => assigned({ status: 'DONE', version: 3, ...patch });
const HANDOFF = {
  wrong: () => refusal(422, 'BAD_CODE', { triesLeft: 4 }),
  right: () => answer(200, { job: done({ dropExact: DROP_EXACT }) }),
  cancel: () => refusal(409, 'BAD_STATE', { status: 'DONE', version: 3 }),
  last: () => answer(200, { job: done({ dropExact: DROP_EXACT, handoffCode: '4821' }), offers: [accepted()] }),
};
const handoff = (change = {}) => {
  const { wrong, right, cancel, last } = { ...HANDOFF, ...change };
  return handoffOk(wrong(), right(), cancel(), last());
};

cases('handoffOk', () => handoff(), [
  ['a 422 with no triesLeft', () => handoff({ wrong: () => refusal(422, 'BAD_CODE') }), /the wrong code: error\.current\.triesLeft is not a number/],
  ['a triesLeft that is a text', () => handoff({ wrong: () => refusal(422, 'BAD_CODE', { triesLeft: '4' }) }), /error\.current\.triesLeft is not a number/],
  ['a right code that answers 200 with the status ASSIGNED', () => handoff({ right: () => answer(200, { job: assigned() }) }), /the right code: job\.status is "ASSIGNED", expected "DONE"/],
  ['a cancel that answers 200', () => handoff({ cancel: () => answer(200, { job: job({ status: 'CANCELLED' }) }) }), /the cancel: expected 409 BAD_STATE, got 200/],
  ['a cancel that answers 409 JOB_NOT_OPEN', () => handoff({ cancel: () => refusal(409, 'JOB_NOT_OPEN') }), /the cancel: expected 409 BAD_STATE, got 409 JOB_NOT_OPEN/],
  ['a last read that shows CANCELLED', () => handoff({ last: () => answer(200, { job: done({ status: 'CANCELLED' }) }) }), /the last read: job\.status is "CANCELLED", expected "DONE"/],
  ['a wrong code that closes the job', () => handoff({ wrong: HANDOFF.right }), /the wrong code: expected 422 BAD_CODE, got 200/],
  ['a wrong code that answers 423 CODE_LOCKED', () => handoff({ wrong: () => refusal(423, 'CODE_LOCKED') }), /the wrong code: expected 422 BAD_CODE, got 423 CODE_LOCKED/],
  ['a right code that answers 422 BAD_CODE', () => handoff({ right: HANDOFF.wrong }), /the right code: expected 200, got 422 BAD_CODE/],
  ['a last read that answers 404', () => handoff({ last: () => refusal(404, 'NOT_FOUND') }), /the last read: expected 200, got 404 NOT_FOUND/],
]);

// ----------------------------------------------------------------- step 10

const CLOSED = {
  stranger: (patch = {}) => answer(200, { job: done(patch), offers: [] }),
  poster: (patch = {}) => answer(200, { job: done({ dropExact: DROP_EXACT, handoffCode: '4821', ...patch }), offers: [accepted()] }),
};

cases('closedViewOk', () => closedViewOk(CLOSED.stranger(), CLOSED.poster(), EXPECTED), [
  ['a stranger with a code', () => closedViewOk(CLOSED.stranger({ handoffCode: '4821' }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds handoffCode/],
  ['a stranger with dropExact', () => closedViewOk(CLOSED.stranger({ dropExact: DROP_EXACT }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer holds dropExact/],
  ['a poster with no dropExact', () => closedViewOk(CLOSED.stranger(), answer(200, { job: done({ handoffCode: '4821' }), offers: [] }), EXPECTED), /the poster's read: job\.dropExact is not the text that step 3 sent/],
  ['an error body for the stranger', () => closedViewOk(refusal(404, 'NOT_FOUND'), CLOSED.poster(), EXPECTED), /runner 2's read: expected 200, got 404 NOT_FOUND/],
  ['a 200 with an error body for the stranger', () => closedViewOk(answer(200, refusal(404, 'NOT_FOUND').body), CLOSED.poster(), EXPECTED), /runner 2's read: the answer is not for the job of step 3/],
  ["a stranger's read of another job", () => closedViewOk(CLOSED.stranger({ jobId: OTHER_JOB_ID }), CLOSED.poster(), EXPECTED), /runner 2's read: the answer is not for the job of step 3/],
  ["a poster's read of another job", () => closedViewOk(CLOSED.stranger(), CLOSED.poster({ jobId: OTHER_JOB_ID }), EXPECTED), /the poster's read: the answer is not for the job of step 3/],
  ['a job that the stranger sees as ASSIGNED', () => closedViewOk(CLOSED.stranger({ status: 'ASSIGNED' }), CLOSED.poster(), EXPECTED), /runner 2's read: job\.status is "ASSIGNED", expected "DONE"/],
  ['a job that the poster sees as ASSIGNED', () => closedViewOk(CLOSED.stranger(), CLOSED.poster({ status: 'ASSIGNED' }), EXPECTED), /the poster's read: job\.status is "ASSIGNED", expected "DONE"/],
]);

// --------------------------------------------------------------- the parts

test('jobIdOf gives an id that can go into a path, and nothing else', () => {
  assert.equal(jobIdOf(posted()), JOB_ID);
  assert.equal(jobIdOf(refusal(501, 'NOT_IMPLEMENTED')), undefined);
  assert.equal(jobIdOf(posted({ jobId: 'a/b' })), undefined);
  assert.equal(jobIdOf(posted({ jobId: 7 })), undefined);
  assert.equal(jobIdOf(undefined), undefined);
});

test('offerVersionOf gives the version of the offer in an answer, when it is a whole number', () => {
  assert.equal(offerVersionOf(made()), 1);
  assert.equal(offerVersionOf(countered()), 2);
  assert.equal(offerVersionOf(made({ version: '1' })), undefined);
  assert.equal(offerVersionOf(refusal(409, 'OFFER_EXISTS')), undefined);
  assert.equal(offerVersionOf(undefined), undefined);
});

test('allOk gives the first verdict that failed, or a pass that names every reason', () => {
  const pass = (reason) => ({ ok: true, reason });
  const fail = (reason) => ({ ok: false, reason });
  assert.deepEqual(allOk([pass('a'), fail('b'), fail('c')]), fail('b'));
  assert.deepEqual(allOk([pass('a'), pass('b')]), pass('a; b'));
});

test('no verdict throws on an answer that is missing or has no body', () => {
  const nothing = [undefined, null, answer(0, undefined), answer(200, undefined), answer(200, 'text'), answer(200, { job: null, offer: null, offers: null, jobs: null })];
  for (const res of nothing) {
    const verdicts = [
      // None of these answers has the status 204, so this one fails too.
      statusOk(res, 204),
      postOk(res, SENT),
      blockedOk(res),
      feedOk([res], JOB_ID),
      offerOk(res, res),
      counterOk(res),
      acceptOk(res, RUNNER_1),
      raceOk(Array.from({ length: 10 }, () => res), res),
      viewOk(res, 'poster', EXPECTED),
      viewOk(res, 'assigned', EXPECTED),
      viewOk(res, 'stranger', EXPECTED),
      handoffOk(res, res, res, res),
      closedViewOk(res, res, EXPECTED),
    ];
    for (const verdict of verdicts) {
      assert.equal(verdict.ok, false, JSON.stringify(res));
      assert.equal(typeof verdict.reason, 'string');
    }
  }
});
