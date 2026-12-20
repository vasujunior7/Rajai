// The pass rule of each smoke step, as a pure function. A verdict takes answers
// of the form { status, body } and returns { ok, reason }. scripts/smoke.mjs
// sends the requests and prints the reason.
//
// A status of 0, or no answer object at all, means that no answer came. No
// verdict throws on an answer, whatever it holds. A reason is made of fixed
// texts, field names and the error codes of section 5.5 of docs/PLAN.md. It
// never repeats a value that an answer holds, because that value may be a
// handoff code, a drop-off place, a token or a user's sub.

// What runner 1 offers on the job, and what the poster counters with.
export const OFFER_PRICE = 30;
export const COUNTER_PRICE = 25;

const RUNNERS = 10;
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const FOUR_DIGITS = /^\d{4}$/;
// The error codes of sections 5.4 and 5.5.
const ERROR_CODES = new Set([
  'VALIDATION_FAILED', 'ITEM_BLOCKED', 'NOT_FOUND', 'OWN_JOB', 'JOB_NOT_OPEN', 'OFFER_EXISTS', 'NOT_YOUR_TURN', 'OFFER_CHANGED',
  'OFFER_CLOSED', 'ROUND_LIMIT', 'BAD_STATE', 'BAD_CODE', 'CODE_LOCKED', 'UPSTREAM_DOWN', 'UNAUTHENTICATED', 'FORBIDDEN',
  'RATE_LIMITED', 'INTERNAL',
]);
// What a caller must not find in an answer: the poster sees all, the runner
// who holds the job sees no code, and anyone else sees neither.
const HIDDEN = { poster: [], assigned: ['handoffCode'], stranger: ['dropExact', 'handoffCode'] };
// The smoke users post no place and send none, so no answer holds one.
const PLACE = ['lat', 'lon', 'distanceKm'];
// The fields of a job that every caller sees with the value that the post sent.
const AS_SENT = ['kind', 'title', 'details', 'pickup', 'dropArea', 'listedPrice'];

const pass = (reason) => ({ ok: true, reason });
const fail = (reason) => ({ ok: false, reason });

// A failed verdict with the first problem, or a pass. Every entry of
// `problems` is a text or undefined.
function verdict(problems, passed) {
  const problem = problems.find((entry) => entry !== undefined);
  return problem === undefined ? pass(passed) : fail(problem);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value !== '';
// Two missing values are not a match.
const sameText = (actual, expected) => isText(expected) && actual === expected;

// The status and the error code of an answer, for a line: `409 JOB_NOT_OPEN`.
function describe(res) {
  if (!Number.isInteger(res?.status) || res.status < 100 || res.status > 599) return 'no answer';
  const code = res.body?.error?.code;
  return ERROR_CODES.has(code) ? `${res.status} ${code}` : String(res.status);
}

function statusProblem(what, res, status) {
  return res?.status === status ? undefined : `${what}: expected ${status}, got ${describe(res)}`;
}

// A refusal has the status, the code and the body of section 5.5, where
// `current` appears on 409.
function refusalProblems(what, res, status, code) {
  const error = res?.body?.error;
  return [
    res?.status === status && error?.code === code ? undefined : `${what}: expected ${status} ${code}, got ${describe(res)}`,
    ...['message', 'requestId'].map((key) => (isText(error?.[key]) ? undefined : `${what}: error.${key} is missing`)),
    status !== 409 || isObject(error?.current) ? undefined : `${what}: error.current is missing`,
  ];
}

// `name` is how the line calls `object`, for example job or offer. `expected`
// is a value that this file or the caller wrote, never one from an answer.
function fieldProblem(what, name, object, key, expected) {
  return object?.[key] === expected ? undefined : `${what}: ${name}.${key} is not ${JSON.stringify(expected)}`;
}

// True when `key` is a key of `value` or of anything inside it. A key whose
// value is null still shows that the field exists for this caller.
function holdsKey(value, key) {
  if (value === null || typeof value !== 'object') return false;
  if (!Array.isArray(value) && Object.hasOwn(value, key)) return true;
  return Object.values(value).some((inner) => holdsKey(inner, key));
}

const keyProblems = (what, res, keys) => keys.map((key) => (holdsKey(res?.body, key) ? `${what}: the answer holds ${key}` : undefined));

// True when `text` is anywhere in `value`, under any key.
const holdsText = (value, text) => isText(text) && JSON.stringify(value ?? null).includes(text);

// What every caller sees of a job that the smoke flow posted. `expected` is
// { sent, board, posterSub } with the body of the post, the board of the smoke
// users and the sub of the poster. A field that came back changed may hold
// what another field hides.
function jobProblems(what, job, expected) {
  const { sent } = expected;
  return [
    ...AS_SENT.map((key) => (job?.[key] === sent[key] ? undefined : `${what}: job.${key} is not what the post sent`)),
    Date.parse(job?.deadline) === Date.parse(sent.deadline) ? undefined : `${what}: job.deadline is not what the post sent`,
    sameText(job?.campus, expected.board) ? undefined : `${what}: job.campus is not the board of the smoke users`,
    sameText(job?.posterId, expected.posterSub) ? undefined : `${what}: job.posterId is not the sub of the poster`,
    ...['posterName', 'createdAt', 'updatedAt'].map((key) => (isText(job?.[key]) ? undefined : `${what}: job.${key} is missing`)),
  ];
}

// An offer of runner 1 on the job of step 3 with the values of `fields`.
function offerProblems(what, offer, expected, fields) {
  return [
    sameText(offer?.jobId, expected.jobId) ? undefined : `${what}: offer.jobId is not the job of step 3`,
    sameText(offer?.runnerId, expected.runnerSub) ? undefined : `${what}: offer.runnerId is not the sub of runner 1`,
    ...Object.entries(fields).map(([key, value]) => fieldProblem(what, 'offer', offer, key, value)),
    Number.isInteger(offer?.version) ? undefined : `${what}: offer.version is not a whole number`,
    Array.isArray(offer?.history) ? undefined : `${what}: offer.history is not a list`,
  ];
}

// Counts each kind of answer: `1 x 200, 9 x 409 JOB_NOT_OPEN`. The kinds are
// sorted, because ten claims at once come back in a new order on every run.
export function tally(answers) {
  const counts = new Map();
  for (const res of answers) counts.set(describe(res), (counts.get(describe(res)) ?? 0) + 1);
  return counts.size === 0 ? 'none' : [...counts].sort().map(([kind, count]) => `${count} x ${kind}`).join(', ');
}

// One verdict for several: the first that failed, or a pass with every reason.
export function allOk(verdicts) {
  return verdicts.find((entry) => !entry.ok) ?? pass(verdicts.map((entry) => entry.reason).join('; '));
}

// The id of the job in an answer, when it has the form of a ULID. Only such an
// id goes into a request path and into a printed line.
export function jobIdOf(res) {
  const id = res?.body?.job?.jobId;
  return typeof id === 'string' && ULID.test(id) ? id : undefined;
}

// The version of the offer in an answer, which the next move on it must send.
export function offerVersionOf(res) {
  const version = res?.body?.offer?.version;
  return Number.isInteger(version) ? version : undefined;
}

// The job's entry in one answer of the feed.
export function feedEntry(page, jobId) {
  const jobs = page?.body?.jobs;
  return Array.isArray(jobs) && typeof jobId === 'string' ? jobs.find((entry) => entry?.jobId === jobId) : undefined;
}

// The cursor of the page after this one, when the feed has one.
export function nextCursorOf(page) {
  const cursor = page?.body?.nextCursor;
  return isText(cursor) ? cursor : undefined;
}

// True when an answer holds a key that `role` must not see. A step that waits
// for a write stops at such an answer, because no later read can undo it.
export function showsHidden(res, role) {
  return HIDDEN[role].some((key) => holdsKey(res?.body, key));
}

// True when a read is a 200 for the job `jobId` that still shows `status`, the
// status from before a write. Only such a read is worth reading again.
export function staleRead(res, jobId, status) {
  return res?.status === 200 && sameText(res.body?.job?.jobId, jobId) && res.body.job.status === status;
}

// The eleven sign-ins must give eleven people. Ten claims of two people would
// pass the race with fewer than ten claimants.
export function peopleProblem(people) {
  const subs = [people?.poster, ...(Array.isArray(people?.runners) ? people.runners : [])].map((user) => user?.sub);
  const distinct = new Set(subs.filter(isText));
  return subs.length === RUNNERS + 1 && distinct.size === RUNNERS + 1 ? undefined : 'the sign-in did not give eleven distinct user ids';
}

// Step 1. `stage` is the stage that the run names.
export function healthOk(res, stage) {
  return verdict([
    statusProblem('the health answer', res, 200),
    res?.body?.ok === true ? undefined : 'the health answer: body.ok is not true',
    sameText(res?.body?.stage, stage) ? undefined : 'the health answer: body.stage is not the stage of this run',
  ], '200, ok, and the stage of this run');
}

// Step 2. API Gateway answers a missing token itself, with this body and no more.
export function noTokenOk(res) {
  const body = res?.body;
  return verdict([
    statusProblem('the answer with no token', res, 401),
    isObject(body) && Object.keys(body).join() === 'message' && body.message === 'Unauthorized'
      ? undefined
      : 'the answer with no token: the body is not {"message":"Unauthorized"}',
  ], '401 with the body {"message":"Unauthorized"}');
}

// Step 3, and the post of the race job in step 8. `expected` is as for jobProblems.
export function postOk(res, expected) {
  const job = res?.body?.job;
  return verdict([
    statusProblem('the post', res, 201),
    jobIdOf(res) === undefined ? 'the post: the answer holds no usable job.jobId' : undefined,
    fieldProblem('the post', 'job', job, 'status', 'OPEN'),
    fieldProblem('the post', 'job', job, 'version', 1),
    sameText(job?.dropExact, expected.sent.dropExact) ? undefined : 'the post: job.dropExact is not the text that was sent',
    ...jobProblems('the post', job, expected),
    ...keyProblems('the post', res, PLACE),
  ], '201, OPEN, version 1, on the board of the smoke users, every field as sent and no place');
}

// A page may be undefined, so a caller looks for its index and not for the page.
const isNoFeedPage = (page) => page?.status !== 200 || !Array.isArray(page.body?.jobs);

// Step 4, the answer to the post.
export function blockedOk(res) {
  return verdict(refusalProblems('the refused post', res, 422, 'ITEM_BLOCKED'), '422 ITEM_BLOCKED');
}

// Step 4, after the refusal. `feedPages` holds the pages of the poster's feed
// and `mine` the poster's own jobs. `marker` is a text that only the refused
// draft of this run holds. A refusal that stored the draft shows it here.
export function absentOk(feedPages, mine, marker) {
  if (!isText(marker)) return fail('the step has no marker to look for');
  if (!Array.isArray(feedPages) || feedPages.length === 0) return fail('no feed read was made after the refusal');
  const unread = feedPages.findIndex(isNoFeedPage);
  if (unread !== -1) return fail(`the feed after the refusal: expected 200 with a jobs list, got ${describe(feedPages[unread])}`);
  if (mine?.status !== 200 || !Array.isArray(mine.body?.posted)) {
    return fail(`the own jobs of the poster: expected 200 with a posted list, got ${describe(mine)}`);
  }
  if (feedPages.some((page) => holdsText(page.body, marker))) return fail('the feed holds the draft that the policy refused');
  if (holdsText(mine.body, marker)) return fail('the own jobs of the poster hold the draft that the policy refused');
  return pass('the draft is not in the feed and not in the own jobs of the poster');
}

// Step 5. `pages` holds every page of the feed that the step read, as runner
// 1. The index behind the feed may lag the write, and the job may be on a
// later page, so the job may be in a later read only. `expected` is as for
// jobProblems, with the `jobId` of step 3 and the `marker` of step 4.
//
// Runner 1 posted nothing and holds no open job, so no entry of any page and
// nothing beside the entries may hold a hidden key. A read that held one fails
// the step, also when a later read does not.
export function feedOk(pages, expected) {
  if (!Array.isArray(pages) || pages.length === 0) return fail('no feed read was made');
  const unread = pages.findIndex(isNoFeedPage);
  if (unread !== -1) return fail(`a feed read: expected 200 with a jobs list, got ${describe(pages[unread])}`);
  const shown = HIDDEN.stranger.find((key) => pages.some((page) => holdsKey(page.body, key)));
  if (shown !== undefined) return fail(`a feed read holds ${shown}`);
  if (pages.some((page) => holdsText(page.body, expected.marker))) return fail('a feed read holds the draft that the policy refused');
  const entries = pages.map((page) => feedEntry(page, expected.jobId)).filter((entry) => entry !== undefined);
  if (entries.length === 0) return fail(`the job is in none of the ${pages.length} feed reads`);
  const what = "the job's feed entry";
  return verdict([
    ...entries.flatMap((entry) => [fieldProblem(what, 'job', entry, 'status', 'OPEN'), ...jobProblems(what, entry, expected)]),
    ...pages.flatMap((page) => keyProblems('a feed read', page, PLACE)),
  ], `in the feed after ${pages.length} feed reads, OPEN, every field as sent, with no dropExact and no handoffCode in any entry`);
}

// Step 6. `ownAccept` is the answer to runner 1's accept of the own offer, and
// `read` the poster's read of the job after it. A refusal that wrote the
// accept shows in that read. `expected` is { jobId, runnerSub }.
//
// The contract gives an offer a version and no first value, so any whole
// number passes, and the read must show the same one.
export function offerOk(offer, ownAccept, read, expected) {
  const made = offer?.body?.offer;
  const asMade = { price: OFFER_PRICE, round: 1, lastProposedBy: 'RUNNER', status: 'PENDING' };
  const after = 'the read after the own accept';
  const offers = read?.body?.offers;
  const kept = Array.isArray(offers) && offers.length === 1 ? offers[0] : undefined;
  return verdict([
    statusProblem('the offer', offer, 201),
    ...offerProblems('the offer', made, expected, asMade),
    ...keyProblems('the offer', offer, HIDDEN.stranger),
    ...refusalProblems('the own accept', ownAccept, 409, 'NOT_YOUR_TURN'),
    ...keyProblems('the own accept', ownAccept, HIDDEN.stranger),
    ...sameJobProblems(after, read, expected.jobId, 'OPEN'),
    ...keyProblems(after, read, PLACE),
    kept === undefined ? `${after}: offers does not hold one offer` : undefined,
    ...offerProblems(after, kept, expected, asMade),
    kept?.version === made?.version ? undefined : `${after}: offer.version is not the one that the offer answer gave`,
  ], `offer 201 at ${OFFER_PRICE}, round 1, PENDING, the own accept 409 NOT_YOUR_TURN, and the job still OPEN with the offer unchanged`);
}

// Step 7, the poster's counter. `expected` is { jobId, runnerSub, version },
// where `version` is the one that the counter sent.
export function counterOk(res, expected) {
  const offer = res?.body?.offer;
  const last = Array.isArray(offer?.history) ? offer.history.at(-1) : undefined;
  return verdict([
    statusProblem('the counter', res, 200),
    ...offerProblems('the counter', offer, expected, { price: COUNTER_PRICE, round: 2, lastProposedBy: 'POSTER', status: 'PENDING' }),
    offer?.version > expected.version ? undefined : 'the counter: offer.version is not above the version that was sent',
    last?.by === 'POSTER' && last.price === COUNTER_PRICE ? undefined : 'the counter: offer.history does not end with the counter',
  ], `counter 200 at ${COUNTER_PRICE}, round 2, a higher version, and the counter at the end of history`);
}

// Step 7, runner 1's accept. The answer goes to the runner, who never sees the
// handoff code. `expected` is { jobId, runnerSub }.
export function acceptOk(res, expected) {
  const job = res?.body?.job;
  return verdict([
    statusProblem('the accept', res, 200),
    ...keyProblems('the accept', res, [...HIDDEN.assigned, ...PLACE]),
    sameText(job?.jobId, expected.jobId) ? undefined : 'the accept: the answer is not for the job of step 3',
    fieldProblem('the accept', 'job', job, 'status', 'ASSIGNED'),
    fieldProblem('the accept', 'job', job, 'agreedPrice', COUNTER_PRICE),
    sameText(job?.runnerId, expected.runnerSub) ? undefined : 'the accept: job.runnerId is not the sub of runner 1',
    ...offerProblems('the accept', res?.body?.offer, expected, { status: 'ACCEPTED', price: COUNTER_PRICE }),
  ], `accept 200, ASSIGNED to runner 1 at ${COUNTER_PRICE}, offer ACCEPTED, no handoffCode`);
}

// Step 8. Each claim is { sub, status, body }, where `sub` is the runner who
// sent it. `read` is the poster's read of the job after the claims, and
// `loserReads` holds the read of each runner whose claim was refused, in the
// same form as a claim. `expected` is { jobId, sent } of the race job.
//
// Nine refusals do not prove one holder. A loser who reads the job as the own
// one holds it too, so each loser's read must name the winner.
export function raceOk(claims, read, loserReads, expected) {
  const winners = claims.filter((claim) => claim?.status === 200);
  const refused = claims.filter((claim) => claim?.status === 409 && claim.body?.error?.code === 'JOB_NOT_OPEN');
  if (claims.length !== RUNNERS || winners.length !== 1 || refused.length !== RUNNERS - 1) {
    return fail(`expected one 200 and nine 409 JOB_NOT_OPEN, got ${tally(claims)}`);
  }
  const [winner] = winners;
  const listedPrice = expected.sent.listedPrice;
  // What the winner's answer and every read must say of the race job.
  const heldProblems = (what, job) => [
    sameText(job?.jobId, expected.jobId) ? undefined : `${what}: the answer is not for the race job`,
    sameText(job?.runnerId, winner.sub) ? undefined : `${what}: job.runnerId is not the sub of the winner`,
    fieldProblem(what, 'job', job, 'status', 'ASSIGNED'),
  ];
  const termsProblems = (what, job) => [
    job?.agreedPrice === listedPrice ? undefined : `${what}: job.agreedPrice is not the listed price`,
    fieldProblem(what, 'job', job, 'version', 2),
  ];
  const loserProblems = (res) => [
    ...HIDDEN.stranger.map((key) => (holdsKey(res?.body, key) ? `a loser's read holds ${key}` : undefined)),
    statusProblem("a loser's read", res, 200),
    sameText(res?.body?.job?.runnerId, res?.sub) ? "a loser's read shows that loser as the holder" : undefined,
    ...heldProblems("a loser's read", res?.body?.job),
    Array.isArray(res?.body?.offers) && res.body.offers.length === 0 ? undefined : "a loser's read: offers is not an empty list",
  ];
  return verdict([
    claims.some((claim) => holdsKey(claim.body, 'handoffCode')) ? 'a claim answer holds handoffCode' : undefined,
    refused.some((claim) => holdsKey(claim.body, 'dropExact')) ? "a loser's claim answer holds dropExact" : undefined,
    ...refused.flatMap((claim) => refusalProblems("a loser's claim", claim, 409, 'JOB_NOT_OPEN')),
    ...heldProblems("the winner's claim", winner.body?.job),
    ...termsProblems("the winner's claim", winner.body?.job),
    statusProblem('the read', read, 200),
    ...heldProblems('the read', read?.body?.job),
    ...termsProblems('the read', read?.body?.job),
    Array.isArray(loserReads) && loserReads.length === RUNNERS - 1 ? undefined : 'expected the reads of nine losers',
    ...(Array.isArray(loserReads) ? loserReads.flatMap(loserProblems) : []),
  ], 'one 200 and nine 409 JOB_NOT_OPEN, no handoffCode, the winner ASSIGNED at the listed price with version 2, and every loser reads the winner as the holder');
}

const VIEWERS = { poster: "the poster's read", assigned: "runner 1's read", stranger: "runner 2's read" };

// What every answer for the job of step 3 must hold while it has the status `status`.
function sameJobProblems(who, res, jobId, status) {
  const job = res?.body?.job;
  return [
    statusProblem(who, res, 200),
    sameText(job?.jobId, jobId) ? undefined : `${who}: the answer is not for the job of step 3`,
    fieldProblem(who, 'job', job, 'status', status),
  ];
}

// The offers that a read of the job of step 3 holds after the accept. Runner 1
// made the only offer. The poster and runner 1 see it once, ACCEPTED at the
// counter's price. Runner 2 made none and sees an empty list.
function offersProblems(who, role, offers, expected) {
  if (role === 'stranger') {
    return [
      Array.isArray(offers) ? undefined : `${who}: the answer holds no offers list`,
      offers?.length === 0 ? undefined : `${who}: the answer holds an offer of another runner`,
    ];
  }
  const own = Array.isArray(offers) ? offers.filter((offer) => sameText(offer?.runnerId, expected.runnerSub)) : [];
  return [
    own.length === 0 ? `${who}: the offer of runner 1 is not in offers` : undefined,
    own.length === offers?.length ? undefined : `${who}: the answer holds an offer of another runner`,
    own.length === 1 ? undefined : `${who}: offers holds the offer of runner 1 more than once`,
    ...offerProblems(who, own[0], expected, { status: 'ACCEPTED', price: COUNTER_PRICE }),
  ];
}

// One read of the job of step 3 after the accept, while it has the status
// `status`. `who` is how the line calls the read, and `role` says who reads:
// `poster`, `assigned` for runner 1 or `stranger` for runner 2, who made no
// offer. `expected` is { jobId, sent, board, posterSub, runnerSub }.
//
// A hidden key comes first, so that a read which lags a write and leaks is
// named for the leak.
function readProblems(who, role, res, expected, status) {
  const job = res?.body?.job;
  return [
    ...keyProblems(who, res, [...HIDDEN[role], ...PLACE]),
    ...sameJobProblems(who, res, expected.jobId, status),
    ...jobProblems(who, job, expected),
    sameText(job?.runnerId, expected.runnerSub) ? undefined : `${who}: job.runnerId is not the sub of runner 1`,
    fieldProblem(who, 'job', job, 'agreedPrice', COUNTER_PRICE),
    role === 'stranger' || sameText(job?.dropExact, expected.sent.dropExact) ? undefined : `${who}: job.dropExact is not the text that step 3 sent`,
    ...offersProblems(who, role, res?.body?.offers, expected),
  ];
}

// Step 9, one read of the assigned job.
//
// The three reads belong together. A key that is hidden from a stranger must
// still be there for the people who need it.
export function viewOk(res, role, expected) {
  const who = VIEWERS[role];
  if (who === undefined) throw new Error(`viewOk: unknown role ${role}`);
  const code = res?.body?.job?.handoffCode;
  return verdict([
    ...readProblems(who, role, res, expected, 'ASSIGNED'),
    role !== 'poster' || (typeof code === 'string' && FOUR_DIGITS.test(code)) ? undefined : `${who}: job.handoffCode is not four digits`,
  ], `${who} is right`);
}

// Step 9, after the three reads: runner 1's handoff with a wrong code, the
// poster's read `between`, the handoff with the right code, the poster's
// cancel, and the poster's last read. `expected` is as for viewOk.
//
// A wrong code that closed the job behind its 422 shows in `between`, because
// the right code then only repeats a handoff that section 5.2 answers with 200.
// Five wrong tries lock the code, so the first leaves four.
export function handoffOk(wrong, between, right, cancel, last, expected) {
  return verdict([
    ...refusalProblems('the wrong code', wrong, 422, 'BAD_CODE'),
    wrong?.body?.error?.current?.triesLeft === 4 ? undefined : 'the wrong code: error.current.triesLeft is not 4',
    ...keyProblems('the wrong code', wrong, HIDDEN.assigned),
    ...sameJobProblems('the read after the wrong code', between, expected.jobId, 'ASSIGNED'),
    ...sameJobProblems('the right code', right, expected.jobId, 'DONE'),
    ...keyProblems('the right code', right, [...HIDDEN.assigned, ...PLACE]),
    ...refusalProblems('the cancel', cancel, 409, 'BAD_STATE'),
    ...readProblems('the last read', 'poster', last, expected, 'DONE'),
  ], 'wrong code 422 BAD_CODE with 4 tries left and the job still ASSIGNED, right code 200 DONE, cancel 409 BAD_STATE, last read DONE');
}

// Step 10. `expected` is as for viewOk.
export function closedViewOk(stranger, poster, expected) {
  return verdict([
    ...readProblems(VIEWERS.stranger, 'stranger', stranger, expected, 'DONE'),
    ...readProblems(VIEWERS.poster, 'poster', poster, expected, 'DONE'),
  ], 'both reads show DONE, runner 2 sees no handoffCode, no dropExact and no offer, and the poster still sees dropExact and the offer');
}
