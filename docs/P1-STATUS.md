# P1 status and asks for P2 and P3

This file is the state of the repo at commit `6ae63f3` on Sunday 20 December at 11:22 IST. Every time below is IST on Sunday.

P1 owns lane A, the AWS platform, and the code of lane D, the policy package and the assist service. `docs/P1-PLAN.md` is P1's plan. Its section 3 lists every rule that binds lanes B and C. This file repeats only what is new or what blocks someone.

## Asks, most urgent first

| # | Who | Ask | By | Why |
|---|---|---|---|---|
| 1 | P2 and P3 | Write one line in the team chat: `mine` if you are building your lane today, or `push` if you want P1's copy of it. See "P1's local copy of lanes B and C" | Now | No teammate has pushed since 02:31. The form closes at midnight. P1 started a local copy at 11:20 so that an app exists tonight, and wants no double work |
| 2 | P2 | Open a pull request for the branch `lane-b/b1-contracts-skeleton`. It has one commit, pushed at 02:31, and no pull request. It is 9 commits behind `main`, so merge `main` into it first | Now | Release R1, the sentence box and the web shell all wait for the contract on `main` |
| 3 | P2 | In `readCaller`, answer 401 `UNAUTHENTICATED` when the claim `token_use` is not `id` | In the B1 pull request | The deploy script sends an access token to the API and fails the deploy when the API accepts it. Issue #11 has the details |
| 4 | P2 | Add `matched`, a string, to `blocked` in the schema `ParseResponse` | In the B1 pull request | The parse route answers `blocked: { category, matched }`, the pair that `checkPolicy` returns. A client that parses with today's schema loses `matched`, and the post form needs it to mark the word |
| 5 | P3 | Send your GitHub login to the team chat | Now | The repo lists two collaborators at 11:22. You need push access for your first branch |
| 6 | Repo owner | Add P3 as a collaborator | Now | Same reason |
| 7 | Repo owner | Make the repo public. It is private at 11:22 | Now | The event rules ask for a public repo |
| 8 | P2 and P3 | Say yes or no to the contract change in this file. Pull request #10 holds its full text | When you read this | P2 builds the feed in B2, and P3 builds the sign-up page in C1 and the feed page in C2 |
| 9 | P2 and P3 | Say which freeze time you can hold. See "The clock" | When you read this | By the budgets, the full loop ends after 16:00 |
| 10 | P2 and P3 | Say whether you have an AWS project of your own for a dev stage | Now | Nobody has tried an invitation to P1's project yet. P1 tries it for whoever has none |
| 11 | P2 and P3 | Say yes or no to row 18 of section 3 in `docs/P1-PLAN.md` | Now | Release R1 waits for the answer. The row is explained below |

**Row 18 in one paragraph.** The team plan says that no IAM statement pairs a write action with `Resource: "*"`. SAM's managed log policy does that for three log actions, and `DynamoDBCrudPolicy` allows more actions than the API uses, on the one table. Yes means the team accepts both. No means P1 writes three roles by hand before R1, which costs time before R1. P1 recommends yes.

## What is on `main`

| Pull request | What you get |
|---|---|
| #1 | CI on every pull request. It runs the lane guard and each package's `npm test`. A `lane-b/` branch may touch only `packages/contracts/` and `services/api/`. A `lane-c/` branch may touch only `web/` |
| #4 | `docs/P1-PLAN.md`, and `docs/PLAN.md` brought in line with it |
| #7 | The stack: `infra/template.yaml`, `scripts/deploy.mjs` and the platform probe. A stage is closed or open for sign-up. An independent reviewer read it four times, and the fourth check answered `merge`. The pull request lists four low findings as known limits |
| #12 | Hosting. The stack owns an Amplify app, and `scripts/deploy-web.mjs` builds `web/` and publishes it. See "Hosting, for P3" |
| #3 | The assist service. It builds to `dist/index.js`, answers the error shape of section 5.5, and answers 401 to an access token |
| #6 and #8 | `GET /v1/assist/weather?lat=&lon=`, the weather at the caller's place, cached for 15 minutes |
| #14 | The weather route waits up to 3.5 seconds for Open-Meteo, up from 2. Its log line `weather.fetch` holds `upstreamMs`, the time of that call alone |
| #5 | `packages/policy`. `checkPolicy(text)` has the signature of section 5.7 of `docs/PLAN.md`. It refuses three kinds of job, which are drugs, weapons and proxy attendance, and `category` is `DRUGS`, `WEAPONS` or `PROXY`. The table holds 38 terms and 44 allow phrases. Three independent reviews read it. On the 354 texts of the second review, 6 of 270 ordinary posts are refused and 3 of 84 restricted posts pass. A service imports it under the alias `@oddjobs/policy` |

**P1's dev stage runs `main`.** P1 deployed `6ae63f3` at 10:41, and the platform probe passed 23 of 23 checks, the web address included. The API there is still a stub that answers 501 on every route but `/health`. In five timed calls with a cold cache at 11:00, the weather route answered 200 in 1.2 to 1.5 seconds inside the function, and the call to Open-Meteo was 90 to 97 % of that time.

## What is open

| Work | State |
|---|---|
| #10, the contract text | The contract change of this file, written into section 5 of `docs/PLAN.md`. It merges after a yes from P2 and from P3 |
| #13, seed and smoke | `scripts/smoke.mjs` runs the ten steps of section 5.10 of `docs/PLAN.md` as eleven smoke users, and exits with the number of failed steps. An independent review at 10:43 answered `fix before release`. Some pass rules let a broken API pass. For example, the race step passes when two runners both hold the job. A fix round started at 10:48, and a second independent check follows it. See "The smoke run, for P2" |
| #15, the sentence box | A draft. `POST /v1/assist/parse` turns "milk from the parlour to BH-3 in 2 hours for 20" into a draft with a title, a pickup, a drop area, a price and a deadline, by rules and with no model. 354 tests pass on the branch. It imports `JobDraft`, `ParseInput` and `ParseResponse` from `packages/contracts`, so its `test` check is red until B1 is on `main`, and it merges after B1 |
| Not started | The sample jobs of the `open` board, which wait for a post route. Evidence for the video (A5) |

No prod stack exists yet. Only P1 releases to prod, and no release has run.

## P1's local copy of lanes B and C

At 11:20 P1 started a copy of lanes B and C on P1's machine. It is not pushed, and it changes no branch of yours.

| Lane | What the copy holds |
|---|---|
| B | Task B1. It keeps P2's commit, merges `main` into it, and adds the `token_use` rule of ask 3, and the board and the place of ask 8 |
| C | Task C1. A web shell with the sign-in screens, a typed client for section 5.4 and a mock server for the same routes |

P1 pushes it as pull requests on `lane-b/` and `lane-c/` branches when one of you asks, and not before. If you are building your lane today, say `mine` and push what you have, even unfinished, so that P1 builds on it.

**Refused jobs changed.** The app now allows tobacco, alcohol and vape jobs. P3, a page that lists what the app refuses names only drugs, weapons and proxy attendance. Smoke step 4 and the refusal scene of the demo use a proxy request, "mark my attendance in the 9 am class". Pull request #10 has the text.

## Contract change: anyone can sign up, and the feed shows jobs near you

P1 decided this at 03:51. It changes the contract, so it needs a yes from P2 and from P3 (ask 8).

**Why.** A judge has no college email address. With sign-up closed to one college, a judge cannot try the app. A board tied to one place is also empty for everyone who is somewhere else.

**Boards.** The field `campus` keeps its name and its place in the table keys. `resolveBoard` gives its value, and the first row that fits decides.

| The person's email | `campus` |
|---|---|
| The smoke domain | The domain |
| A domain in the stage's list, and the claim `email_verified` is true | The domain, as today |
| Anything else | `open` |

`open` has no dot. A college domain always has one, so `open` never equals a listed domain. P1 keeps sample jobs on the `open` board, so a judge sees a board with jobs on it. The sample jobs carry no place, so the feed shows them to a person at any place.

**Sign-up.** A stage is closed or open, and P1 sets that at deploy. A closed stage refuses a domain outside its list, as today. An open stage accepts every domain. A person from a listed domain gets the code email. A person from any other domain gets no code on an open stage. `SignUp` answers `UserConfirmed: true`, and the claim `email_verified` stays false. The pool's own sender stops at 50 emails a day, and a code proves nothing on the `open` board. Such a person cannot reset a password. The pool treats capital and small letters in an address as the same.

**A place on a job.** `CreateJobInput` gains `lat` and `lon`. Both are optional numbers, and they come together. `lat` runs from -90 to 90 and `lon` from -180 to 180. Anything else is 400 `VALIDATION_FAILED` with `fields`. The API rounds both to two decimals, about 1.1 km, before it stores them. No answer carries the `lat` or the `lon` of a job.

**The feed.** `GET /v1/jobs?cursor=&lat=&lon=`. Both values are optional and come together, as plain decimals such as `28.61`.

- With a place, the feed leaves out a job whose own place is more than 4 km away. It keeps a job that has no place.
- Each kept job that has a place carries `distanceKm`, with one decimal.
- Jobs with a `distanceKm` come first, nearest first. The others follow, newest first.
- Without a place, the feed is what it is today.

**Shared code, in `packages/contracts`.**

```ts
const OPEN_BOARD = 'open';
const FEED_RADIUS_KM = 4;
type Point = { lat: number; lon: number };
function resolveBoard(emailDomain: string, emailVerified: boolean, listed: readonly string[], smokeDomain: string): string;
function distanceKm(a: Point, b: Point): number;   // great-circle distance
// Job gains            distanceKm?: number
// CreateJobInput gains lat?: number; lon?: number
```

**Who builds what.**

| Person | Work |
|---|---|
| P1 | The sign-up trigger accepts every domain on an open stage, and confirms a person from a domain outside the list without a code. `ApiFunction` gets `ALLOWED_EMAIL_DOMAINS` and `SMOKE_EMAIL_DOMAIN`. A script posts the sample jobs, and posts them again before their deadlines pass. It comes after the post route exists. Pull request #10 writes this text into section 5 of `docs/PLAN.md` |
| P2 | The additions to `packages/contracts` above, with tests. `readCaller` reads the claim `email_verified`, which API Gateway hands over as the text `true`, and sets `campus` with `resolveBoard`. The post route stores the rounded place. The feed filters and orders as above. No log line holds a coordinate |
| P3 | Ask for the place once, with one sentence that says why. Round to two decimals in the browser with `toFixed(2)`, and send nothing more exact. The app works when the person says no. The post form has a box "Show this job to people near me". The feed shows "1.2 km away". The sign-up form no longer says that only a college address works. When `SignUp` answers `UserConfirmed: true`, the page skips the code screen and signs the person in |

The smoke users post no place, so the ten smoke steps do not change.

**If time runs short, drop the place and keep the open board.** P2 then builds only `resolveBoard`, which is about ten lines, and P3 changes only the sign-up page. A judge can still sign up and sees the open board.

## The weather strip, for P3

- Call `GET /v1/assist/weather?lat=<lat>&lon=<lon>` with the same two-decimal values. The answer is 200 `{ tempC, condition, coldTip, at }`.
- When the person gave no place, leave both values out. The route then uses the default place of the stage.
- 400 `VALIDATION_FAILED` means that the stage has no default place, or that a value is bad. Hide the strip.
- 503 `UPSTREAM_DOWN` means that Open-Meteo failed and no reading under 3 hours old exists. Show a fixed line, such as "Weather is not available right now".
- Ask for the weather in its own request, and do not hold the feed for it. In the handler, a cached answer took 5 and 8 ms. The first call in an area in 15 minutes took 1.2 to 1.5 seconds in the run at 11:00, and 1.2 to 2.1 seconds in an earlier run. Each run had 5 calls. The handler's worst case is 5.5 seconds, so give up after about 7 seconds and show the fixed line.
- Show "Weather data by Open-Meteo.com" as a link to `https://open-meteo.com/` beside the strip.

## Hosting, for P3

Pull request #12 put this on `main`.

- `web/` needs a `package.json` whose `npm run build` writes `web/dist`, with `index.html` at its top level.
- The build gets four values: `VITE_API_URL`, `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` and `VITE_REGION`. Read them from `import.meta.env`, and write no address of a stack into a file.
- A path with no file extension gets `index.html`, so a page such as `/jobs/abc` survives a reload. A script or an image that does not exist stays a 404.
- The API takes browser calls from two origins only: the web address of the stage and `http://localhost:5173`. Run the dev server on port 5173. The API allows the methods GET and POST and the headers `authorization` and `content-type`.
- `node scripts/deploy-web.mjs --stage dev-<name>` publishes the commit that you have checked out, merged or not. That puts a branch on a phone before its merge. Only P1 publishes to prod.

## The smoke run, for P2

Pull request #13 holds this, and its fix round can change what a step reads, so read the pull request again after it merges. Release R3 goes ahead only when `node scripts/smoke.mjs` prints `SUMMARY 10 of 10 passed`. Its ten steps are section 5.10 of `docs/PLAN.md`, and it reads the statuses and error codes of sections 5.4 and 5.5 exactly. Two places are worth a look before B3:

- Step 6. A runner who accepts the runner's own offer gets 409 `NOT_YOUR_TURN`.
- Steps 9 and 10. A person who is neither the poster nor the assigned runner gets `offers` as an empty list. The field is there, and it is empty.

The smoke users sign in with ID tokens and post on the board of the smoke domain, so a run puts no job on a real person's feed.

## The clock

These were the latest times that still reach a freeze at 13:00. They come from section 4 of `docs/P1-PLAN.md`.

| Time | What must be true | At 11:22 |
|---|---|---|
| 08:00 | CP0. The repo is public. The contract is merged. `/health` answers 200 and `/v1/jobs` answers 401 on a deployed stack. The web shell builds | One of four. The two answers are true on P1's dev stage |
| 09:00 | Latest start of release R1, the prod skeleton. It needs B1 merged and the answer to row 18 | Not started. Neither exists |
| 10:00 | Latest start of release R2, prod hosting. It needs C1 merged | Not started. The remote has no `lane-c/` branch |
| 11:30 | Latest start of release R3, the full loop on two phones. It needs B5 and C5 merged | Not reachable |
| 13:00 | Freeze | |

The budgets in `docs/TEAM.md` add up to 7 hours for B2 to B5 and to 8 hours 30 minutes for C1 to C5. From a start at 11:30, B5 ends at 18:30 and C5 ends at 20:00, before any wait for a review or for CI. These numbers are sums of budgets. Nobody has measured them.

**The freeze.** The last version of this file proposed 16:00. By the budgets the full loop does not fit that time. The form closes at midnight, and the video and the writeup need about four hours, so the latest freeze that leaves those four hours is 20:00. Say in the team chat which freeze time you can hold and which task you start now (ask 9).

**The cut order.** `docs/TEAM.md` gives it. D4 is cut. B6 is next, then the sentence box in the web app, then the A5 dashboard. The core loop, the ten smoke steps, the refusal scene and the video are never cut.

## How to get something from P1

- **A release to prod.** Ask in the team chat. A merge publishes nothing. P1 writes "hold your merges" while a release runs, which takes a few minutes.
- **A new HTTP method or a new environment variable.** Open an issue with the label `infra`.
- **A dev stage.** Run `node scripts/deploy.mjs --stage dev-<name>` from `main` in an AWS project of your own, with `AWS_PROFILE` set to your profile. The first deploy of a stage also takes `--domains`, `--lat` and `--lon`, and `infra/README.md` has the commands.
