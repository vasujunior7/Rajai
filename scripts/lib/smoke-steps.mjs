// The ten smoke steps of section 5.10 of docs/PLAN.md. This file decides what
// each step sends. The pass rule of each step is a verdict in verdicts.mjs.
//
// The caller gives `call`, which sends one request, so a unit test can run the
// ten steps against an API that it holds in memory. No step throws. A line may
// hold a job id. It never holds a token, a handoff code, a sub or an address.

import { setTimeout as sleep } from 'node:timers/promises';

import { mask, wrongCode } from './util.mjs';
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

export const STEPS = 10;

// A read may lag the write before it, so a step that waits for a write reads
// up to this many times.
const READS = 5;
const READ_GAP_MS = 500;
const DROP_EXACT = 'Room 214';
// The policy refuses a request to mark someone's attendance.
const REFUSED_TITLE = 'mark my attendance in the 9 am class';

// The body of a post. The deadline is 20 minutes ahead, so an old smoke job
// leaves the feed by itself.
const draft = (title) => ({
  kind: 'FETCH',
  title,
  details: '',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  dropExact: DROP_EXACT,
  listedPrice: 20,
  deadline: new Date(Date.now() + 20 * 60_000).toISOString(),
});

// Runs the ten steps in order, prints one line per step and returns how many
// passed.
//
// `call(route, { as, method, body })` sends one request as the user `as`, or
// with no token, and resolves with { status, body }. It never rejects, and the
// status 0 means that no answer came. `people` is { poster, runners }, each
// user with the `sub` of its token, or undefined when the sign-in failed, and
// `signInProblem` then says why. `pause` waits between two reads.
export async function runSteps({ call, people, signInProblem, print, pause = sleep }) {
  const get = (as, route) => call(route, { as });
  const post = (as, route, body) => call(route, { as, method: 'POST', body });

  // Reads until `shows` says that the read holds what the step waits for, and
  // returns every read.
  const readUntil = async (read, shows) => {
    const answers = [];
    for (let i = 0; i < READS; i += 1) {
      if (i > 0) await pause(READ_GAP_MS);
      answers.push(await read());
      if (shows(answers.at(-1))) break;
    }
    return answers;
  };

  let passed = 0;
  // Runs one numbered step. `work` returns a verdict, which may carry a `note`
  // of ids and counts for the end of the line. A step that throws has failed,
  // and the line names the error.
  const step = async (number, name, work) => {
    let verdict;
    try {
      verdict = await work();
    } catch (error) {
      verdict = { ok: false, reason: `error=${error?.name ?? 'Error'} message=${String(error?.message ?? '').slice(0, 200)}` };
    }
    if (verdict.ok) passed += 1;
    const note = verdict.note === undefined ? '' : ` ${verdict.note}`;
    print(`${verdict.ok ? 'PASS' : 'FAIL'} ${String(number).padStart(2, '0')} ${name}: ${mask(verdict.reason)}${note}`);
  };
  const blocked = (why) => ({ ok: false, reason: `blocked, ${why}` });
  const signedIn = (work) => async () => (people === undefined ? blocked(signInProblem) : work(people));

  // The job of step 3. Steps 5, 6, 7, 9 and 10 use it, and `work` gets its path.
  let jobId;
  const onTheJob = (work) =>
    signedIn(async (who) => (jobId === undefined ? blocked('step 3 gave no job') : work(who, `/v1/jobs/${jobId}`)));

  await step(1, 'GET /health', async () => statusOk(await call('/health'), 200));

  await step(2, 'GET /v1/jobs with no token', async () => statusOk(await call('/v1/jobs'), 401));

  await step(3, 'the poster posts a job', signedIn(async ({ poster }) => {
    const sent = draft('Smoke milk run');
    const res = await post(poster, '/v1/jobs', sent);
    jobId = jobIdOf(res);
    return { ...postOk(res, sent), note: jobId && `jobId=${jobId}` };
  }));

  await step(4, 'a job that the policy refuses', signedIn(async ({ poster }) =>
    blockedOk(await post(poster, '/v1/jobs', draft(REFUSED_TITLE)))));

  await step(5, 'runner 1 sees the job in the feed', onTheJob(async ({ runners: [runner1] }) => {
    const pages = await readUntil(() => get(runner1, '/v1/jobs'), (page) => feedEntry(page, jobId) !== undefined);
    return feedOk(pages, jobId);
  }));

  // The version of runner 1's offer, which the poster's counter must send.
  let offerVersion;
  await step(6, `runner 1 offers ${OFFER_PRICE} and cannot accept the own offer`, onTheJob(async ({ runners: [runner1] }, job) => {
    const offer = await post(runner1, `${job}/offers`, { price: OFFER_PRICE, note: 'Smoke offer' });
    offerVersion = offerVersionOf(offer);
    const ownAccept = offerVersion === undefined
      ? undefined
      : await post(runner1, `${job}/offers/${runner1.sub}/accept`, { version: offerVersion });
    return offerOk(offer, ownAccept);
  }));

  // It asks for nothing about the handoff code, which a later part of the API
  // adds, so that the offers can pass before the handoff exists.
  await step(7, `the poster counters ${COUNTER_PRICE} and runner 1 accepts`, onTheJob(async ({ poster, runners: [runner1] }, job) => {
    if (offerVersion === undefined) return blocked('step 6 gave no offer');
    const counter = await post(poster, `${job}/offers/${runner1.sub}/counter`, { price: COUNTER_PRICE, note: 'Smoke counter', version: offerVersion });
    const counterVersion = offerVersionOf(counter);
    const accept = counterVersion === undefined
      ? undefined
      : await post(runner1, `${job}/offers/${runner1.sub}/accept`, { version: counterVersion });
    return allOk([counterOk(counter), acceptOk(accept, runner1.sub)]);
  }));

  // The step cannot prove that the ten claims overlapped inside DynamoDB.
  // Lane B's test against the table is the proof of the conditional write.
  await step(8, 'ten runners claim one job at the same moment', signedIn(async ({ poster, runners }) => {
    const sent = draft('Smoke race');
    const posted = await post(poster, '/v1/jobs', sent);
    const verdict = postOk(posted, sent);
    if (!verdict.ok) return verdict;
    const raceId = jobIdOf(posted);
    const claims = await Promise.all(runners.map(async (runner) => {
      const res = await post(runner, `/v1/jobs/${raceId}/claim`);
      return { sub: runner.sub, status: res.status, body: res.body, at: performance.now() };
    }));
    const reads = await readUntil(() => get(poster, `/v1/jobs/${raceId}`), (res) => typeof res.body?.job?.runnerId === 'string');
    const answeredAt = claims.map((claim) => claim.at);
    return {
      ...raceOk(claims, reads.at(-1)),
      note: `jobId=${raceId} claims=[${tally(claims)}] spreadMs=${Math.round(Math.max(...answeredAt) - Math.min(...answeredAt))}`,
    };
  }));

  await step(9, 'who sees the code and the drop-off place, then the handoff', onTheJob(async ({ poster, runners: [runner1, runner2] }, job) => {
    const expected = { jobId, dropExact: DROP_EXACT, runnerSub: runner1.sub };
    const asPoster = await get(poster, job);
    const views = allOk([
      viewOk(asPoster, 'poster', expected),
      viewOk(await get(runner1, job), 'assigned', expected),
      viewOk(await get(runner2, job), 'stranger', expected),
    ]);
    // Only a poster's read that passed is known to hold a code to send.
    if (!views.ok) return views;
    const code = asPoster.body.job.handoffCode;
    const wrong = await post(runner1, `${job}/handoff`, { code: wrongCode(code) });
    const right = await post(runner1, `${job}/handoff`, { code });
    const cancel = await post(poster, `${job}/cancel`);
    const last = await get(poster, job);
    return allOk([views, handoffOk(wrong, right, cancel, last)]);
  }));

  await step(10, 'runner 2 and the poster read the closed job', onTheJob(async ({ poster, runners: [, runner2] }, job) =>
    closedViewOk(await get(runner2, job), await get(poster, job), { jobId, dropExact: DROP_EXACT })));

  return passed;
}
