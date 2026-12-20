# Handoff: what is built, and where to pick up

This page is for P2 and P3. It lists what P1 pushed on 20 December, the order to read and merge it, and what is still open.

## What runs today

The P1 dev stage runs the whole loop on AWS:

1. A person signs up with any email address.
2. They post a job from a phone.
3. A runner offers a price, or claims the job at the listed price.
4. The two haggle for up to 6 rounds.
5. The runner hands the job over with the poster's 4-digit code.

The live smoke test passes 10 of 10 against this stage. One of its steps has ten runners claim one job at the same moment: one wins, and nine get 409 `JOB_NOT_OPEN`.

- **Sign-up is open.** A college address lands on its college board. Any other address lands on the `open` board.
- **The feed** hides jobs over 4 km from the person, and lists the nearest first. A person who shares no place sees every job of their board.
- **Winter.** The board shows the campus temperature, and adds "₹10 extra for runners" below 10 °C or at night. One sentence such as "milk from the parlour to BH-3 for 20" fills the post form.
- **Sample jobs.** Eight winter jobs wait on the `open` board, so a judge who signs up has something to claim. They expire six hours after posting.

Two independent reviews, on two different models, checked #16 and #17. Every finding is fixed on the PR branches, and each PR has a comment that lists the fixes.

## Merge in this order

| Order | Pull request | Lane | What it holds |
|---|---|---|---|
| 1 | #16 `lane-b/p1-api` | B (P2) | Contracts, the store, DynamoDB, and the routes for post, feed, claim, offers, pickup, handoff, release and cancel |
| 2 | #17 `lane-c/p1-web` | C (P3) | The phone app, stacked on #16 |
| 3 | #20 `lane-c/c6-winter` | C (P3) | The weather strip and the sentence box, stacked on #17 |
| 4 | #13 `lane-a/smoke` | A | The seed and smoke scripts |
| 5 | #19 `lane-a/open-samples` | A | The sample jobs script, stacked on #13 |
| 6 | #15 `lane-d/parse` | D | The sentence parser. It needs #16 on `main` |
| 7 | #10, #9 | D | Contract text and the P1 status file |

Each PR body lists its commits in reading order.

## Two APIs exist: read this, P2

P2's branches `lane-b/b1-contracts-skeleton` to `lane-b/b5-handoff-lifecycle` hold a second API. It also passes the 10 smoke steps when it runs in-process. It has no boards, no coarse point and no distance, and the web app needs all three. P1 chose #16 for `main`. P2's branches are untouched. P2, please review #16 against your version, and say if anything of yours should move into it.

## Run it

- **API tests:** `npm ci && npm test` in `services/api`.
- **Web tests:** `npm ci && npm test` in `web`.
- **The web app with no AWS:** start it against the mock in `web/mock/`, as `web/README.md` says.
- **Deploy a dev stage:** `node scripts/deploy.mjs --stage dev-<name> --ready api,weather,parse`, then `node scripts/smoke.mjs --stage dev-<name>`.
- **Fill the open board:** `node scripts/samples.mjs --stage dev-<name>` on a stage with open sign-up. Run it again before a demo, because the jobs expire after six hours. A rerun posts nothing while six or more samples are still fresh.

## Still open

| Item | Who |
|---|---|
| My jobs shows "On the board" for a posted job with an offer waiting: `/mine` carries no offer data | P2 and P3 |
| The poster is not told when the runner's code pad locks after 5 wrong tries | P3 |
| `web/e2e/shell.spec.ts:170` expects a link at the third Tab stop. The "Use my place" button is there now, and it shows its focus ring. Update the test | P3 |
| The store conformance suite has no case for an offer write on a job that is not OPEN | P2 |
| `scripts/samples.test.mjs` loads a `.ts` file, so it needs Node 22.18 or later. Node 22.13 fails it | P1 |
| `job.write_conflict` is a log event that is not in section 5.9 of the plan | P2 |
| The repository is private, and the submission needs it public | Repository owner |
| The demo video, under 3 minutes, and the write-up, by 20:00 IST | Everyone |
