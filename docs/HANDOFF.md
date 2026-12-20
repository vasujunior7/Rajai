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

## Merge in this order

| Order | Pull request | Lane | What it holds |
|---|---|---|---|
| 1 | #16 `lane-b/p1-api` | B (P2) | Contracts, the store, DynamoDB, and the routes for post, feed, claim, offers, pickup, handoff, release and cancel |
| 2 | #17 `lane-c/p1-web` | C (P3) | The phone app, stacked on #16 |
| 3 | #13 `lane-a/smoke` | A | The seed and smoke scripts |
| 4 | #15 `lane-d/parse` | D | The sentence parser. It needs #16 on `main` |
| 5 | #10, #9 | D | Contract text and the P1 status file |

Each PR body lists its commits in reading order.

## Two APIs exist: read this, P2

P2's branches `lane-b/b1-contracts-skeleton` to `lane-b/b5-handoff-lifecycle` hold a second API. It also passes the 10 smoke steps when it runs in-process. It has no boards, no coarse point and no distance, and the web app needs all three. P1 chose #16 for `main`. P2's branches are untouched. P2, please review #16 against your version, and say if anything of yours should move into it.

## Run it

- **API tests:** `npm ci && npm test` in `services/api`.
- **Web tests:** `npm ci && npm test` in `web`.
- **The web app with no AWS:** start it against the mock in `web/mock/`, as `web/README.md` says.
- **Deploy a dev stage:** `node scripts/deploy.mjs --stage dev-<name> --ready api,weather,parse`, then `node scripts/smoke.mjs --stage dev-<name>`.

## Still open

| Item | Who |
|---|---|
| The winter strip and the sentence box on the post form (C6) | In progress |
| Sample jobs on the `open` board, so a judge finds something to claim | In progress |
| Independent review of #16 and #17 | In progress |
| My jobs shows "On the board" for a posted job with an offer waiting: `/mine` carries no offer data | P2 and P3 |
| The poster is not told when the runner's code pad locks after 5 wrong tries | P3 |
| The mock still makes the handoff code at post time. The API makes a new code at each assignment | P3 |
| `job.write_conflict` is a log event that is not in section 5.9 of the plan | P2 |
| The repository is private, and the submission needs it public | Repository owner |
| The demo video, under 3 minutes, and the write-up, by 20:00 IST | Everyone |
