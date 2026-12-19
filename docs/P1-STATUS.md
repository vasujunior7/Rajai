# P1 status and asks for P2 and P3

This file is the state of the repo at commit `d15e785` on Sunday 20 December at 04:25 IST. Every time below is IST on Sunday.

P1 owns lane A, the AWS platform, and the code of lane D, the policy package and the assist service. `docs/P1-PLAN.md` is P1's plan. Its section 3 lists every rule that binds lanes B and C. This file repeats only what is new or what blocks someone.

## Asks, most urgent first

| # | Who | Ask | By | Why |
|---|---|---|---|---|
| 1 | P2 | Open a pull request for the branch `lane-b/b1-contracts-skeleton`. It has one commit and no pull request | Now | Release R1 cannot start before B1 is on `main`, and its latest start is 09:00. P3 needs the types for C1 |
| 2 | P2 | In `readCaller`, answer 401 `UNAUTHENTICATED` when the claim `token_use` is not `id` | In the B1 pull request | The deploy script sends an access token to the API and fails the deploy when the API accepts it |
| 3 | P3 | Send your GitHub login to the team chat | Now | The repo lists two collaborators at 04:25. You need push access for your first branch |
| 4 | Repo owner | Add P3 as a collaborator | Now | Same reason |
| 5 | P2 and P3 | Say yes or no to the contract change in this file. Pull request #10 holds its full text | 05:00 | P2 builds the feed in B2, and P3 builds the feed page in C2 |
| 6 | P2 and P3 | Say yes or no to a freeze at 16:00. See "The clock" | 05:00 | By the budgets, lane C cannot reach a freeze at 13:00 |
| 7 | P2 and P3 | Say whether you have an AWS project of your own for a dev stage | 06:00 | Nobody has tried an invitation to P1's project yet. P1 tries it for whoever has none |
| 8 | Repo owner | Make the repo public | 08:00 | The event rules ask for a public repo. It is checkpoint CP0 |
| 9 | P2 and P3 | Say yes or no to row 18 of section 3 in `docs/P1-PLAN.md` | 09:00 | Release R1 waits for the answer. The row is explained below |
| 10 | Whoever installed GitGuardian on the repo | Close its incident on pull request #7 as a false positive | Today | The flagged line builds a password from 24 random bytes at run time. The repo holds no password. P1 also rewrites the line |

**Row 18 in one paragraph.** The team plan says that no IAM statement pairs a write action with `Resource: "*"`. SAM's managed log policy does that for three log actions, and `DynamoDBCrudPolicy` allows more actions than the API uses, on the one table. Yes means the team accepts both. No means P1 writes three roles by hand before R1, which costs time on Sunday morning. P1 recommends yes.

## What is on `main`

| Pull request | What you get |
|---|---|
| #1 | CI on every pull request. It runs the lane guard and each package's `npm test`. A `lane-b/` branch may touch only `packages/contracts/` and `services/api/`. A `lane-c/` branch may touch only `web/` |
| #4 | `docs/P1-PLAN.md`, and `docs/PLAN.md` brought in line with it |
| #3 | The assist service. It builds to `dist/index.js`, answers the error shape of section 5.5, and answers 401 to an access token |
| #6 and #8 | `GET /v1/assist/weather?lat=&lon=`, the weather at the caller's place, cached for 15 minutes |

## What is open

| Work | State |
|---|---|
| #5, `packages/policy` | `checkPolicy(text)` with the signature of section 5.7 of `docs/PLAN.md`. An independent review found gaps in the word list and in one rule. The fixes are pushed, and a second independent review is running. P2 can code against the signature now |
| #7, the stack | `infra/template.yaml`, `scripts/deploy.mjs` and the platform probe. Its tests pass in CI. P1's dev stage is deployed, and the live checks on it are running. An independent review follows |
| #10, the contract text | The contract change of this file, written into section 5 of `docs/PLAN.md`. It merges after a yes from P2 and from P3 |
| Not started | Seed and smoke scripts (A4), hosting (A3), the sentence box (D3b), evidence for the video (A5) |

No prod stack exists yet. Only P1 releases to prod, and no release has run.

## Contract change: anyone can sign up, and the feed shows jobs near you

P1 decided this at 03:51. It changes the contract, so it needs a yes from P2 and from P3 (ask 5).

**Why.** A judge has no college email address. With sign-up closed to one college, a judge cannot try the app. A board tied to one place is also empty for everyone who is somewhere else.

**Boards.** The field `campus` keeps its name and its place in the table keys. Its value changes only on a stage that is open to every domain.

| Stage | The person's email domain | `campus` |
|---|---|---|
| Closed. `ALLOWED_EMAIL_DOMAINS` has no `*` | Any domain that could sign up | The domain, as today |
| Open. The list has a `*` | A domain in the list, or the smoke domain | The domain |
| Open | Any other domain | `open` |

`open` has no dot. A college domain always has one, so `open` never equals a listed domain. P1 keeps sample jobs on the `open` board, so a judge sees a board with jobs on it. The sample jobs carry no place, so the feed shows them to a person at any place.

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
function resolveBoard(emailDomain: string, listed: readonly string[], smokeDomain: string): string;
function distanceKm(a: Point, b: Point): number;   // great-circle distance
// Job gains            distanceKm?: number
// CreateJobInput gains lat?: number; lon?: number
```

**Who builds what.**

| Person | Work |
|---|---|
| P1 | The sign-up trigger accepts every domain when the list has a `*`. `ApiFunction` gets `ALLOWED_EMAIL_DOMAINS` and `SMOKE_EMAIL_DOMAIN`. The seed script posts the sample jobs, and posts them again before their deadlines pass. Pull request #10 writes this text into section 5 of `docs/PLAN.md` |
| P2 | The additions to `packages/contracts` above, with tests. `readCaller` sets `campus` with `resolveBoard`. The post route stores the rounded place. The feed filters and orders as above. No log line holds a coordinate |
| P3 | Ask for the place once, with one sentence that says why. Round to two decimals in the browser with `toFixed(2)`, and send nothing more exact. The app works when the person says no. The post form has a box "Show this job to people near me". The feed shows "1.2 km away". The sign-up form no longer says that only a college address works |

The smoke users post no place, so the ten smoke steps do not change.

**If time runs short, drop the place and keep the open board.** P2 then builds only `resolveBoard`, which is about ten lines, and P3 changes only the sign-up hint. A judge can still sign up and sees the open board.

## The weather strip, for P3

- Call `GET /v1/assist/weather?lat=<lat>&lon=<lon>` with the same two-decimal values. The answer is 200 `{ tempC, condition, coldTip, at }`.
- When the person gave no place, leave both values out. The route then uses the default place of the stage.
- 400 `VALIDATION_FAILED` means that the stage has no default place, or that a value is bad. Hide the strip.
- 503 `UPSTREAM_DOWN` means that Open-Meteo failed and no reading under 3 hours old exists. Show a fixed line.
- Show "Weather data by Open-Meteo.com" as a link to `https://open-meteo.com/` beside the strip.

## The clock

These are the latest times that still reach a freeze at 13:00. They come from section 4 of `docs/P1-PLAN.md`.

| Time | What must be true |
|---|---|
| 08:00 | CP0. The repo is public. The contract is merged. `/health` answers 200 and `/v1/jobs` answers 401 on a deployed stack. The web shell builds |
| 09:00 | Latest start of release R1, the prod skeleton. It needs B1 merged and the answer to row 18 |
| 10:00 | Latest start of release R2, prod hosting. It needs C1 merged |
| 11:30 | Latest start of release R3, the full loop on two phones. It needs B5 and C5 merged |
| 13:00 | Freeze |

The budgets in `docs/TEAM.md` add up to 7 hours for B2 to B5 and to 8 hours 30 minutes for C1 to C5. From a start at 04:30, B5 ends at 11:30 and C5 ends at 13:00, before any wait for a review or for CI. C5 is then 90 minutes late for R3. At 04:25 the remote has no `lane-c/` branch. These numbers are sums of budgets. Nobody has measured them.

**P1 proposes a freeze at 16:00.** Every time in the table then moves by three hours, so R3 starts by 14:30. The form closes at midnight, and the team's own target is 20:00. A freeze at 16:00 leaves four hours for the video and the writeup.

## How to get something from P1

- **A release to prod.** Ask in the team chat. A merge publishes nothing. P1 writes "hold your merges" while a release runs, which takes a few minutes.
- **A new HTTP method or a new environment variable.** Open an issue with the label `infra`.
- **A dev stage.** After pull request #7 merges, run `node scripts/deploy.mjs --stage dev-<name>` in an AWS project of your own, with `AWS_PROFILE` set to your profile. The first deploy of a stage also takes `--domains`, `--lat` and `--lon`, and `infra/README.md` has the commands. Until then, P2 can deploy a table alone. Section 3 of `docs/P1-PLAN.md`, "Raise with the team", has the recipe.
