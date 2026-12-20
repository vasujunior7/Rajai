// The ten smoke steps of section 5.10 of docs/PLAN.md. This file decides what
// each step sends. The pass rule of each step is a verdict in verdicts.mjs.
//
// The caller gives `call`, which sends one request, so a unit test can run the
// ten steps against an API that it holds in memory. No step throws. A line may
// hold a job id that has the form of a ULID. It never holds a token, a handoff
// code, a sub, an address or the text of an error.

import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { SMOKE_DOMAIN } from './guards.mjs';
import { errorName, wrongCode } from './util.mjs';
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

export const STEPS = 10;

// A read may lag the write before it, so a step that waits for a write reads
// up to this many times.
const READS = 5;
const READ_GAP_MS = 500;
// One read of the feed follows its cursor over this many pages at most.
const FEED_PAGES = 5;
// The policy refuses a request to mark someone's attendance.
const REFUSED_TITLE = 'mark my attendance in the 9 am class';

// The body of a post. The deadline is 20 minutes ahead, so an old smoke job
// leaves the feed by itself. It is a whole second, so an API that stores
// seconds gives the same moment back.
const draft = (title, details = '') => ({
  kind: 'FETCH',
  title,
  details,
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  dropExact: 'Room 214',
  listedPrice: 20,
  deadline: new Date(Math.ceil((Date.now() + 20 * 60_000) / 1000) * 1000).toISOString(),
});

// Runs the ten steps in order, prints one line per step and returns how many
// passed.
//
// `call(route, { as, method, body })` sends one request as the user `as`, or
// with no token, and resolves with { status, body }. It never rejects, and the
// status 0 means that no answer came. `people` is { poster, runners }, each
// user with the `sub` of its token, or undefined when the sign-in failed, and
// `signInProblem` then says why. `stage` is the stage that the run names.
// `pause` waits between two reads. `marker` is a text that no other run uses.
export async function runSteps({ call, people, signInProblem, stage, print, pause = sleep, marker = randomUUID() }) {
  const get = (as, route) => call(route, { as });
  const post = (as, route, body) => call(route, { as, method: 'POST', body });

  // How many times the step that runs now has read again after a pause.
  let rereads = 0;
  // Reads until `settled` says that no later read can change the verdict, and
  // returns every read.
  const readUntil = async (read, settled) => {
    const answers = [];
    for (let i = 0; i < READS; i += 1) {
      if (i > 0) {
        rereads += 1;
        await pause(READ_GAP_MS);
      }
      answers.push(await read());
      if (settled(answers.at(-1))) break;
    }
    return answers;
  };

  // Reads the job `id` as `as` until the read no longer shows `before`, the
  // status from before a write, and returns the last read. A read that shows
  // what `role` must not see ends the wait at once.
  const readJob = async (as, id, role, before) => {
    const reads = await readUntil(() => get(as, `/v1/jobs/${id}`), (res) => showsHidden(res, role) || !staleRead(res, id, before));
    return reads.at(-1);
  };

  // One read of the feed: the first page and the pages that the cursor leads
  // to, until `found` says that a page ends the search.
  const feedPages = async (as, found = () => false) => {
    const pages = [];
    let route = '/v1/jobs';
    while (route !== undefined && pages.length < FEED_PAGES) {
      pages.push(await get(as, route));
      const cursor = nextCursorOf(pages.at(-1));
      route = cursor === undefined || found(pages.at(-1)) ? undefined : `/v1/jobs?cursor=${encodeURIComponent(cursor)}`;
    }
    return pages;
  };

  let passed = 0;
  // Runs one numbered step. `work` returns a verdict, which may carry a `note`
  // of ids and counts for the end of the line. A step that throws has failed,
  // and the line names the kind of the error. A step that waited for a write
  // ends its line with how many times it read again.
  const step = async (number, name, work) => {
    rereads = 0;
    let verdict;
    try {
      verdict = await work();
    } catch (error) {
      verdict = { ok: false, reason: `the step threw ${errorName(error)}` };
    }
    if (verdict.ok) passed += 1;
    const note = verdict.note === undefined ? '' : ` ${verdict.note}`;
    const waited = rereads === 0 ? '' : ` rereads=${rereads}`;
    print(`${verdict.ok ? 'PASS' : 'FAIL'} ${String(number).padStart(2, '0')} ${name}: ${verdict.reason}${note}${waited}`);
  };
  const blocked = (why) => ({ ok: false, reason: `blocked, ${why}` });
  const noPeople = people === undefined ? signInProblem : peopleProblem(people);
  const signedIn = (work) => async () => (noPeople === undefined ? work(people) : blocked(noPeople));

  // What the verdicts expect of the job of step 3. Steps 5, 6, 7, 9 and 10 use
  // that job, and `work` gets this and the path of the job.
  let job;
  const onTheJob = (work) =>
    signedIn(async (who) => (job?.jobId === undefined ? blocked('step 3 gave no job') : work(who, job, `/v1/jobs/${job.jobId}`)));

  await step(1, 'GET /health', async () => healthOk(await call('/health'), stage));

  await step(2, 'GET /v1/jobs with no token', async () => noTokenOk(await call('/v1/jobs')));

  await step(3, 'the poster posts a job', signedIn(async ({ poster, runners: [runner1] }) => {
    const sent = draft('Smoke milk run');
    const res = await post(poster, '/v1/jobs', sent);
    job = { jobId: jobIdOf(res), sent, board: SMOKE_DOMAIN, posterSub: poster.sub, runnerSub: runner1.sub };
    return { ...postOk(res, job), note: job.jobId && `jobId=${job.jobId}` };
  }));

  await step(4, 'a job that the policy refuses', signedIn(async ({ poster }) => {
    const refused = blockedOk(await post(poster, '/v1/jobs', draft(REFUSED_TITLE, `Smoke marker ${marker}`)));
    if (!refused.ok) return refused;
    return allOk([refused, absentOk(await feedPages(poster), await get(poster, '/v1/jobs/mine'), marker)]);
  }));

  await step(5, 'runner 1 sees the job in the feed', onTheJob(async ({ runners: [runner1] }) => {
    const ends = (page) => showsHidden(page, 'stranger') || feedEntry(page, job.jobId) !== undefined;
    const reads = await readUntil(() => feedPages(runner1, ends), (pages) => ends(pages.at(-1)));
    return feedOk(reads.flat(), { ...job, marker });
  }));

  // The version of runner 1's offer, which the poster's counter must send.
  let offerVersion;
  await step(6, `runner 1 offers ${OFFER_PRICE} and cannot accept the own offer`, onTheJob(async ({ poster, runners: [runner1] }, _, path) => {
    const offer = await post(runner1, `${path}/offers`, { price: OFFER_PRICE, note: 'Smoke offer' });
    offerVersion = offerVersionOf(offer);
    if (offerVersion === undefined) return offerOk(offer, undefined, undefined, job);
    const ownAccept = await post(runner1, `${path}/offers/${runner1.sub}/accept`, { version: offerVersion });
    // The poster's read may lag the offer.
    const reads = await readUntil(() => get(poster, path), (res) => res.body?.offers?.length > 0);
    return offerOk(offer, ownAccept, reads.at(-1), job);
  }));

  // It asks for nothing about the handoff code, which a later part of the API
  // adds, so that the offers can pass before the handoff exists.
  await step(7, `the poster counters ${COUNTER_PRICE} and runner 1 accepts`, onTheJob(async ({ poster, runners: [runner1] }, _, path) => {
    if (offerVersion === undefined) return blocked('step 6 gave no offer');
    const counter = await post(poster, `${path}/offers/${runner1.sub}/counter`, { price: COUNTER_PRICE, note: 'Smoke counter', version: offerVersion });
    const counterVersion = offerVersionOf(counter);
    const accept = counterVersion === undefined
      ? undefined
      : await post(runner1, `${path}/offers/${runner1.sub}/accept`, { version: counterVersion });
    return allOk([counterOk(counter, { ...job, version: offerVersion }), acceptOk(accept, job)]);
  }));

  // The step cannot prove that the ten claims overlapped inside DynamoDB.
  // Lane B's test against the table is the proof of the conditional write.
  await step(8, 'ten runners claim one job at the same moment', signedIn(async ({ poster, runners }) => {
    const sent = draft('Smoke race');
    const posted = await post(poster, '/v1/jobs', sent);
    const race = { jobId: jobIdOf(posted), sent, board: SMOKE_DOMAIN, posterSub: poster.sub };
    const verdict = postOk(posted, race);
    if (!verdict.ok) return verdict;
    const claims = await Promise.all(runners.map(async (runner) => {
      const res = await post(runner, `/v1/jobs/${race.jobId}/claim`);
      return { sub: runner.sub, status: res.status, body: res.body, at: performance.now() };
    }));
    const read = await readJob(poster, race.jobId, 'poster', 'OPEN');
    const losers = runners.filter((_, i) => claims[i].status !== 200);
    const loserReads = await Promise.all(losers.map(async (runner) => {
      const res = await readJob(runner, race.jobId, 'stranger', 'OPEN');
      return { sub: runner.sub, status: res.status, body: res.body };
    }));
    const answeredAt = claims.map((claim) => claim.at);
    return {
      ...raceOk(claims, read, loserReads, race),
      note: `jobId=${race.jobId} claims=[${tally(claims)}] spreadMs=${Math.round(Math.max(...answeredAt) - Math.min(...answeredAt))}`,
    };
  }));

  await step(9, 'who sees the code and the drop-off place, then the handoff', onTheJob(async ({ poster, runners: [runner1, runner2] }, _, path) => {
    const asPoster = await readJob(poster, job.jobId, 'poster', 'OPEN');
    const views = allOk([
      viewOk(asPoster, 'poster', job),
      viewOk(await readJob(runner1, job.jobId, 'assigned', 'OPEN'), 'assigned', job),
      viewOk(await readJob(runner2, job.jobId, 'stranger', 'OPEN'), 'stranger', job),
    ]);
    // Only a poster's read that passed is known to hold a code to send.
    if (!views.ok) return views;
    const code = asPoster.body.job.handoffCode;
    const wrong = await post(runner1, `${path}/handoff`, { code: wrongCode(code) });
    const between = await get(poster, path);
    const right = await post(runner1, `${path}/handoff`, { code });
    const cancel = await post(poster, `${path}/cancel`);
    const last = await readJob(poster, job.jobId, 'poster', 'ASSIGNED');
    return allOk([views, handoffOk(wrong, between, right, cancel, last, job)]);
  }));

  await step(10, 'runner 2 and the poster read the closed job', onTheJob(async ({ poster, runners: [, runner2] }) =>
    closedViewOk(await readJob(runner2, job.jobId, 'stranger', 'ASSIGNED'), await readJob(poster, job.jobId, 'poster', 'ASSIGNED'), job)));

  return passed;
}
