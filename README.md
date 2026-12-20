# Rajai: campus odd jobs for cold winter nights

A student posts an errand ("milk from the parlour to BH-3 for ₹20"). Another student claims it at the listed price, or haggles to an agreed one. A 4-digit handoff code closes the job at the door. It runs live on AWS.

"Rajai" is the quilt nobody wants to leave in December. Code and AWS resources use the neutral name `oddjobs`.

- Plan and contract: [docs/PLAN.md](docs/PLAN.md)
- Decisions and what they cost: [docs/decisions.md](docs/decisions.md)
- Team split: [docs/TEAM.md](docs/TEAM.md)

## The problem, who it is for, and why this season

On a winter night in a hostel, nobody wants to walk to the parlour, the canteen or the print shop. Someone else is often going anyway and would take ₹20 to carry one more thing. Today that deal happens in crowded group chats, where two people say "I'll go" at once, the price gets argued in public, and nothing proves the item reached the right person.

Rajai is for students on one campus. It gives an errand one owner, a price both sides agreed to, and a code that proves the handoff.

## How it works

1. **Sign up** with any email address. A college address lands on its college's board. Any other address, such as a judge's, lands on the shared `open` board, which holds winter sample jobs.
2. **Post a job:** what, pickup, drop-off area, price and deadline. One typed sentence can fill the form. You may add your place, rounded to about 1 km.
3. **Browse the feed** of open jobs on your board. If you share your place, the nearest jobs come first, and a job more than 4 km away is left out.
4. **Claim** at the listed price, or **offer** a price and haggle for up to 6 rounds.
5. **Hand over.** The poster gives the runner a 4-digit code at the door. The right code closes the job. Five wrong codes lock it.

When two people tap Claim in the same second, exactly one gets the job. The other is told "Someone else took this job." The database decides this, not the app.

A job that asks for drugs, weapons or proxy attendance ("mark my attendance in the 9 am class") is refused when it is posted.

The winter strip shows the temperature at the campus, from Open-Meteo, with a cold-weather tip.

## How it is built

```mermaid
flowchart LR
  Phone[React app on a phone] --> Amp[Amplify Hosting]
  Phone -->|sign in| Cog[Cognito user pool]
  Cog --> Pre[Lambda: pre-sign-up trigger]
  Phone -->|ID token| Api[API Gateway HTTP API with JWT authorizer]
  Api -->|/v1/*| Core[Lambda: api, owns every job and offer write]
  Api -->|/v1/assist/*| Assist[Lambda: assist]
  Core -->|conditional writes and transactions| DDB[(DynamoDB table)]
  Assist -->|weather cache item only| DDB
  Assist --> OM[Open-Meteo]
  Core --> CW[CloudWatch logs]
  Assist --> CW
```

- **One API function owns every write** to one DynamoDB table. Each rule (the job is still open, it is your turn to counter, the code is right) is a condition on the write itself, or on one transaction. Two people acting in the same second cannot both win.
- **A second function, `assist`,** turns a sentence into a job draft with rules (no model) and serves the weather. It never writes job data.
- **TypeScript everywhere,** strict mode, Node.js 22. The shared types and error codes are zod schemas in `packages/contracts`, used by the API, the assist service and the web app.
- **Logs** are one JSON line per event, with a request id. They never hold tokens, emails, names, handoff codes, job text, exact drop-off places or coordinates.

| Path | What it holds |
|---|---|
| `packages/contracts` | Types, schemas, error codes, job transitions |
| `packages/policy` | `checkPolicy`, the refused-job check |
| `services/api` | The core API: post, feed, mine, claim, offers, pickup, handoff, release, cancel |
| `services/assist` | Weather and the sentence parser |
| `services/auth-trigger` | Cognito pre-sign-up trigger |
| `web/` | The React app |
| `infra/template.yaml` | The SAM stack |
| `scripts/` | Deploy, smoke test, seed and sample jobs |

## Where AWS fits

| Service | What it does here |
|---|---|
| Amplify Hosting | Serves the web app |
| Cognito | Sign-up, sign-in and the ID token. The pre-sign-up Lambda decides who may join a stage |
| API Gateway (HTTP API) | Checks the Cognito token before any of our code runs |
| Lambda | Three functions: `api`, `assist` and the pre-sign-up trigger, Node.js 22 on arm64 |
| DynamoDB | One on-demand table with three indexes. Conditional writes and transactions keep every rule race-safe |
| CloudWatch | Logs and Logs Insights queries |
| AWS SAM | The whole stack is one template, deployed with one command |

Nothing in the stack runs while idle.

## What was hard

- **Races.** Twenty people claiming one job at once must give exactly one winner, and an accept that crosses a counter must not both succeed. The test suite runs these races against a real DynamoDB engine: 20 claimants give one 200 and nineteen 409 `JOB_NOT_OPEN`.
- **Who sees what.** Only the poster sees the handoff code. Only the poster and the runner see the exact drop-off place. Every answer is built per viewer, and the smoke test fails if a field leaks.
- **Judges have no college email.** A closed, college-only app would be empty for them. The open board and sample jobs solve that without weakening college boards (see `docs/decisions.md`).
- **Two people built the core API in parallel.** The team kept one version and compared the other against it (see `docs/decisions.md`).

## What was cut

- **Bedrock for the sentence box.** Model calls were refused in the AWS project, so a rule-based parser fills the form instead.
- **Live push.** The app polls. The loser of a race learns it from the answer to their own tap.
- **Thumbs and counts after a job** (task B6).
- **The student pilot** (task D5) did not run before the deadline, so this entry claims no pilot numbers.
- **Email and SMS of our own.** Cognito sends the only email, the sign-up code.

## AI tools used

The team wrote much of the code, tests and documents with Claude Code, Anthropic's coding agent, and used AI reviewers to check pull requests. Every change ran through the test suites and the lane guard in CI before it merged.

## Setup

Needs Node.js 22, and for a deploy, the AWS CLI and SAM CLI with credentials for your own AWS account.

```sh
# Tests, per package
cd services/api && npm ci && npm test
cd web && npm ci && npm test

# The web app with no AWS: run it against the mock in web/mock/ (see web/README.md)

# Deploy a dev stage, then run the ten-step smoke test against it
node scripts/deploy.mjs --stage dev-<name> --ready api,weather,parse
node scripts/smoke.mjs --stage dev-<name>

# Fill the open board with sample jobs (they expire after six hours)
node scripts/samples.mjs --stage dev-<name>
```

`infra/README.md` covers the stack in detail.

## Credits

- **Decisions borrowed, no code copied:** [adarshcod30/hireflow](https://github.com/adarshcod30/hireflow). We took its lessons on token handling, typed model output and email deliverability.
- **Weather data:** [Open-Meteo](https://open-meteo.com/).
- **Libraries:** React, React Router, Vite, AWS Amplify JS and Amplify UI React, zod, the AWS SDK for JavaScript v3, ulid, esbuild, TypeScript, vitest, Testing Library, Playwright, jsdom, and the Baloo 2 and Hind fonts from Fontsource.
- **AWS:** SAM CLI, Lambda, API Gateway, DynamoDB, Cognito, Amplify Hosting and CloudWatch.
