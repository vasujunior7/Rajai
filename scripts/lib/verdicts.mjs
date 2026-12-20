// The pass rule of each smoke step, as a pure function. A verdict takes answers
// of the form { status, body } and returns { ok, reason }. scripts/smoke.mjs
// sends the requests and prints the reason.
//
// A status of 0, or no answer object at all, means that no answer came. No
// verdict throws on an answer, whatever it holds. A reason never repeats a
// handoff code, a drop-off place or a user's sub.

// What runner 1 offers on the job, and what the poster counters with.
export const OFFER_PRICE = 30;
export const COUNTER_PRICE = 25;

const RUNNERS = 10;
// An id goes into a request path and into a printed line.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ERROR_CODE = /^[A-Z][A-Z_]{0,39}$/;
const FOUR_DIGITS = /^\d{4}$/;

const pass = (reason) => ({ ok: true, reason });
const fail = (reason) => ({ ok: false, reason });

// A failed verdict with the first problem, or a pass. Every entry of
// `problems` is a text or undefined.
function verdict(problems, passed) {
  const problem = problems.find((entry) => entry !== undefined);
  return problem === undefined ? pass(passed) : fail(problem);
}

const show = (value) => (value === undefined ? 'missing' : JSON.stringify(value).slice(0, 40));

// The status and the error code of an answer, for a line: `409 JOB_NOT_OPEN`.
function describe(res) {
  if (!res?.status) return 'no answer';
  const code = res.body?.error?.code;
  return typeof code === 'string' && ERROR_CODE.test(code) ? `${res.status} ${code}` : String(res.status);
}

function statusProblem(what, res, status) {
  return res?.status === status ? undefined : `${what}: expected ${status}, got ${describe(res)}`;
}

function refusalProblem(what, res, status, code) {
  return res?.status === status && res.body?.error?.code === code ? undefined : `${what}: expected ${status} ${code}, got ${describe(res)}`;
}

// `name` is how the line calls `object`, for example job or offer.
function fieldProblem(what, name, object, key, expected) {
  return object?.[key] === expected ? undefined : `${what}: ${name}.${key} is ${show(object?.[key])}, expected ${show(expected)}`;
}

// Two missing values are not a match.
const sameText = (actual, expected) => typeof expected === 'string' && expected !== '' && actual === expected;

// True when `key` is a key of `value` or of anything inside it. A key whose
// value is null still shows that the field exists for this caller.
function holdsKey(value, key) {
  if (value === null || typeof value !== 'object') return false;
  if (!Array.isArray(value) && Object.hasOwn(value, key)) return true;
  return Object.values(value).some((inner) => holdsKey(inner, key));
}

const hiddenProblem = (what, res, key) => (holdsKey(res?.body, key) ? `${what}: the answer holds ${key}` : undefined);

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

// The id of the job in an answer, when a later step can send it.
export function jobIdOf(res) {
  const id = res?.body?.job?.jobId;
  return typeof id === 'string' && ID.test(id) ? id : undefined;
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

// Steps 1 and 2 compare one status each.
export function statusOk(res, status) {
  return res?.status === status ? pass(String(status)) : fail(`expected ${status}, got ${describe(res)}`);
}

// Step 3. `sent` is the body that the poster sent.
export function postOk(res, sent) {
  const job = res?.body?.job;
  return verdict([
    statusProblem('the post', res, 201),
    jobIdOf(res) === undefined ? 'the post: the answer holds no usable job.jobId' : undefined,
    fieldProblem('the post', 'job', job, 'status', 'OPEN'),
    fieldProblem('the post', 'job', job, 'version', 1),
    sameText(job?.dropExact, sent?.dropExact) ? undefined : 'the post: job.dropExact is not the text that was sent',
  ], '201, OPEN, version 1, dropExact as sent');
}

// Step 4.
export function blockedOk(res) {
  return verdict([refusalProblem('the refused post', res, 422, 'ITEM_BLOCKED')], '422 ITEM_BLOCKED');
}

// Step 5. `pages` holds every read of the first page that the step made. The
// index behind the feed may lag the write, so the job may be in a later read
// only. A read that showed the job with a hidden key fails the step, also when
// a later read does not.
export function feedOk(pages, jobId) {
  if (!Array.isArray(pages) || pages.length === 0) return fail('no feed read was made');
  const unread = pages.find((page) => page?.status !== 200 || !Array.isArray(page.body?.jobs));
  if (unread !== undefined) return fail(`a feed read: expected 200 with a jobs list, got ${describe(unread)}`);
  const entries = pages.map((page) => feedEntry(page, jobId)).filter((entry) => entry !== undefined);
  if (entries.length === 0) return fail(`the job is in none of the ${pages.length} feed reads`);
  const shown = ['dropExact', 'handoffCode'].find((key) => entries.some((entry) => holdsKey(entry, key)));
  if (shown !== undefined) return fail(`the job's feed entry holds ${shown}`);
  return pass(`in the feed after ${pages.length} feed reads, with no dropExact and no handoffCode`);
}

// Step 6. `ownAccept` is the answer to runner 1's accept of the own offer.
export function offerOk(offer, ownAccept) {
  const made = offer?.body?.offer;
  return verdict([
    statusProblem('the offer', offer, 201),
    fieldProblem('the offer', 'offer', made, 'price', OFFER_PRICE),
    fieldProblem('the offer', 'offer', made, 'round', 1),
    fieldProblem('the offer', 'offer', made, 'version', 1),
    fieldProblem('the offer', 'offer', made, 'lastProposedBy', 'RUNNER'),
    fieldProblem('the offer', 'offer', made, 'status', 'PENDING'),
    refusalProblem('the own accept', ownAccept, 409, 'NOT_YOUR_TURN'),
  ], `offer 201 at ${OFFER_PRICE}, round 1, version 1, PENDING, and the own accept 409 NOT_YOUR_TURN`);
}

// Step 7, the poster's counter.
export function counterOk(res) {
  const offer = res?.body?.offer;
  return verdict([
    statusProblem('the counter', res, 200),
    fieldProblem('the counter', 'offer', offer, 'price', COUNTER_PRICE),
    fieldProblem('the counter', 'offer', offer, 'round', 2),
    fieldProblem('the counter', 'offer', offer, 'version', 2),
    fieldProblem('the counter', 'offer', offer, 'lastProposedBy', 'POSTER'),
  ], `counter 200 at ${COUNTER_PRICE}, round 2, version 2`);
}

// Step 7, runner 1's accept. The answer goes to the runner, who never sees the
// handoff code.
export function acceptOk(res, runnerSub) {
  const job = res?.body?.job;
  return verdict([
    statusProblem('the accept', res, 200),
    fieldProblem('the accept', 'job', job, 'status', 'ASSIGNED'),
    fieldProblem('the accept', 'job', job, 'agreedPrice', COUNTER_PRICE),
    sameText(job?.runnerId, runnerSub) ? undefined : 'the accept: job.runnerId is not the sub of runner 1',
    fieldProblem('the accept', 'offer', res?.body?.offer, 'status', 'ACCEPTED'),
    hiddenProblem('the accept', res, 'handoffCode'),
  ], `accept 200, ASSIGNED to runner 1 at ${COUNTER_PRICE}, offer ACCEPTED, no handoffCode`);
}

// Step 8. Each claim is { sub, status, body }, where `sub` is the runner who
// sent it. `read` is the poster's read of the job after the claims.
export function raceOk(claims, read) {
  const winners = claims.filter((claim) => claim?.status === 200);
  const refused = claims.filter((claim) => claim?.status === 409 && claim.body?.error?.code === 'JOB_NOT_OPEN');
  if (claims.length !== RUNNERS || winners.length !== 1 || refused.length !== RUNNERS - 1) {
    return fail(`expected one 200 and nine 409 JOB_NOT_OPEN, got ${tally(claims)}`);
  }
  const job = read?.body?.job;
  return verdict([
    claims.some((claim) => holdsKey(claim.body, 'handoffCode')) ? 'a claim answer holds handoffCode' : undefined,
    statusProblem('the read', read, 200),
    sameText(job?.runnerId, winners[0].sub) ? undefined : 'the read: job.runnerId is not the sub of the winner',
    fieldProblem('the read', 'job', job, 'status', 'ASSIGNED'),
    fieldProblem('the read', 'job', job, 'version', 2),
  ], 'one 200 and nine 409 JOB_NOT_OPEN, no handoffCode, and the read shows the winner, ASSIGNED, version 2');
}

const VIEWERS = { poster: "the poster's read", assigned: "runner 1's read", stranger: "runner 2's read" };

// What every read of the job of step 3 must hold while it has the status `status`.
function sameJobProblems(who, res, jobId, status) {
  const job = res?.body?.job;
  return [
    statusProblem(who, res, 200),
    sameText(job?.jobId, jobId) ? undefined : `${who}: the answer is not for the job of step 3`,
    fieldProblem(who, 'job', job, 'status', status),
  ];
}

const dropExactProblem = (who, res, dropExact) =>
  (sameText(res?.body?.job?.dropExact, dropExact) ? undefined : `${who}: job.dropExact is not the text that step 3 sent`);

// Step 9, one read of the assigned job. `role` says who reads: `poster`,
// `assigned` for runner 1 or `stranger` for runner 2, who made no offer.
// `expected` is { jobId, dropExact, runnerSub } with the id of the job of step
// 3, the text that step 3 sent and the sub of runner 1.
//
// The three reads belong together. A key that is hidden from a stranger must
// still be there for the people who need it.
export function viewOk(res, role, expected) {
  const who = VIEWERS[role];
  if (who === undefined) throw new Error(`viewOk: unknown role ${role}`);
  const job = res?.body?.job;
  const offers = Array.isArray(res?.body?.offers) ? res.body.offers : undefined;
  const ownOffer = offers?.some((offer) => sameText(offer?.runnerId, expected.runnerSub))
    ? undefined
    : `${who}: the offer of runner 1 is not in offers`;
  const rules = {
    poster: () => [
      typeof job?.handoffCode === 'string' && FOUR_DIGITS.test(job.handoffCode) ? undefined : `${who}: job.handoffCode is not four digits`,
      dropExactProblem(who, res, expected.dropExact),
      ownOffer,
    ],
    assigned: () => [
      dropExactProblem(who, res, expected.dropExact),
      hiddenProblem(who, res, 'handoffCode'),
      ownOffer,
      offers?.every((offer) => offer?.runnerId === expected.runnerSub) ? undefined : `${who}: the answer holds an offer of another runner`,
    ],
    stranger: () => [
      hiddenProblem(who, res, 'handoffCode'),
      hiddenProblem(who, res, 'dropExact'),
      offers === undefined ? `${who}: the answer holds no offers list` : undefined,
      offers?.length === 0 ? undefined : `${who}: the answer holds an offer of another runner`,
    ],
  };
  return verdict([...sameJobProblems(who, res, expected.jobId, 'ASSIGNED'), ...rules[role]()], `${who} is right`);
}

// Step 9, after the three reads: runner 1's handoff with a wrong code and then
// with the right one, the poster's cancel, and the poster's last read.
export function handoffOk(wrong, right, cancel, last) {
  return verdict([
    refusalProblem('the wrong code', wrong, 422, 'BAD_CODE'),
    typeof wrong?.body?.error?.current?.triesLeft === 'number' ? undefined : 'the wrong code: error.current.triesLeft is not a number',
    statusProblem('the right code', right, 200),
    fieldProblem('the right code', 'job', right?.body?.job, 'status', 'DONE'),
    refusalProblem('the cancel', cancel, 409, 'BAD_STATE'),
    statusProblem('the last read', last, 200),
    fieldProblem('the last read', 'job', last?.body?.job, 'status', 'DONE'),
  ], 'wrong code 422 BAD_CODE with triesLeft, right code 200 DONE, cancel 409 BAD_STATE, last read DONE');
}

// Step 10. `expected` is { jobId, dropExact }, as for viewOk.
export function closedViewOk(stranger, poster, expected) {
  return verdict([
    ...sameJobProblems(VIEWERS.stranger, stranger, expected.jobId, 'DONE'),
    hiddenProblem(VIEWERS.stranger, stranger, 'handoffCode'),
    hiddenProblem(VIEWERS.stranger, stranger, 'dropExact'),
    ...sameJobProblems(VIEWERS.poster, poster, expected.jobId, 'DONE'),
    dropExactProblem(VIEWERS.poster, poster, expected.dropExact),
  ], 'both reads show DONE, runner 2 sees no handoffCode and no dropExact, and the poster still sees dropExact');
}
