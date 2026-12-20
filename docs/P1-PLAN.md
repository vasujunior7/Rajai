# Rajai P1 (platform and assist) implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** P1 delivers the AWS platform, the checks that prove a deployment works, and the two assist routes, early enough that P2 and P3 can finish the core loop before the freeze on Sunday 20 December 2026 at 13:00 IST.

**Architecture:** One SAM template creates the table, the user pool with its college-email trigger, the HTTP API with a Cognito JWT authorizer, three functions and, later, the Amplify app and a dashboard. Three scripts in `scripts/` deploy a stage, prove the platform behaves, and run the ten smoke steps. The assist function serves the campus weather and turns one sentence into a job draft, and it may write only weather cache items.

**Tech stack:** TypeScript on Node.js 22, AWS SAM CLI 1.175.0, API Gateway HTTP API, Lambda (arm64), DynamoDB, Cognito, Amplify Hosting, CloudWatch, vitest, esbuild, `node --test` for the scripts, GitHub Actions.

**Spec:** `docs/PLAN.md` (the team plan, sections 1 to 11) and `docs/TEAM.md` (the three-person split). P1 owns lane A (A1 to A5) and the code tasks of lane D (D2, D3, D4). Where this file and `docs/PLAN.md` disagree, section 3 of this file lists the difference and the reason.

This plan was written on the evening of Saturday 19 December 2026. Work on it started at 20:51 IST. A throwaway stack named `oddjobs-proto` settled the open platform questions first. The stack is deleted. Its files are evidence only, and PR D0 puts them in the repo under `docs/evidence/platform-proto/`. An independent reviewer on Astra 6.3 then read the plan and reported 30 findings at 22:11 IST. A second Astra 6.3 review read the rewritten plan and reported 32 findings at 01:24 IST on Sunday 20 December. This version answers each finding of both rounds. No independent reviewer has read the answers to the second round, and section 6 says so. Section 3 lists what the reviews changed for the team. Its block "Considered and not done" lists the suggestions that were not taken, each with its reason.

## What changes, in landing order

Eleven pull requests. Each one is one change with its own evidence. Each branch starts from a fresh `origin/main`. No branch is stacked on an unmerged branch.

| PR | Branch | The one change | Waits for | Owner review before merge | Budget |
|---|---|---|---|---|---|
| D0 | `lane-d/p1-plan` | This plan, the prototype evidence, and the team plan brought in line with both | none | Merge at once. P2 and P3 then acknowledge section 3 | 30 min |
| A1 | `lane-a/ci` | CI and the lane guard | none | no | 45 min |
| A2 | `lane-a/stack` | The stack, the deploy script and the platform probe, on a dev stage | D0, A1 | Owner tests the invitation email in the Cognito console | 120 min |
| D2a | `lane-d/policy` | `checkPolicy` and its term table | A1 | Owner reads the term table and appendix A | 75 min |
| A4 | `lane-a/smoke` | Seed and smoke scripts | A2 | no | 90 min |
| A3 | `lane-a/hosting` | Amplify app in the stack and the web deploy script | A2 | no | 60 min |
| D2b | `lane-d/assist-skeleton` | The assist service with its router, token check and logs | A1 | no | 30 min |
| D3a | `lane-d/weather` | `GET /v1/assist/weather` | D2b | Owner checks that the reading is plausible | 75 min |
| D3b | `lane-d/parse` | `POST /v1/assist/parse` | D2a, D3a, A2, B1 | Owner tries three sentences | 105 min |
| A5 | `lane-a/evidence` | Two saved log queries and a dashboard | A3, A4, B3 | no | 45 min |
| D4 | `lane-d/bedrock` | Bedrock adapter | D3b | Cut. See the D4 section | 120 min |

A wait is a merge wait. The PR on the left merges only after the PRs in its "Waits for" cell. `B1` and `B3` are lane B's tasks. Budgets count agent work and CI waits. Budgets do not count the owner steps in section 1 or the releases in section 4.2.

No pull request deploys to prod. Section 4.2 lists the four releases, and the owner approves each one.

### Dependency graph

```mermaid
flowchart LR
  D0 --> A2
  A1 --> A2 --> A4 --> A5
  A2 --> A3 --> A5
  A1 --> D2a --> D3b
  A1 --> D2b --> D3a --> D3b --> D4
  A2 --> D3b
  B1([B1, lane B]) -.-> D3b
  B3([B3, lane B]) -.-> A5
```

Solid arrows are waits inside P1's work. Dotted arrows are waits on lane B. Lane C's C1 is not in the graph, because no pull request waits for it. Release R2 does.

**Two tracks can run at once.** Track A is `A1, A2, A4, A3, A5`. Track D is `D0, D2a, D2b, D3a, D3b`. No file belongs to both tracks, so two agents in two worktrees cannot collide on a file. Each track also deploys to its own dev stage, `dev-<name>` for track A and `dev-<name>d` for track D, so the two agents never touch the same stack. Track D needs three things from track A. `A1` must be merged, so that CI runs. `A2` must be on `main` before any live box of track D that deploys to AWS, because the deploy script and the template come from it. D0's live box needs only GitHub, so it does not wait. `A2` must be merged before `D3b` merges. `D2a`, `D2b` and `D3a` may merge with their live box still open, and `D3b` may not. Run `node docs/check-p1-plan.mjs` to print each PR's files, its waits and the pairs that may be open together. Section 8 shows the last output.

**Files that more than one PR edits.** Each of these has one writer chain, and the chain is a wait in the table above.

| File | PRs, in order |
|---|---|
| `infra/template.yaml` | A2, A3, A5 |
| `infra/README.md` | A2, A3 |
| `scripts/package.json`, `scripts/package-lock.json` | A1, A3 |
| `scripts/lib/util.mjs`, `scripts/lib/util.test.mjs` | A2, A4 |
| `services/assist/src/index.ts` | D2b, D3a, D3b, D4 |
| `services/assist/package.json`, `services/assist/package-lock.json` | D2b, D3a, D3b |

## Global constraints

These come from `docs/PLAN.md` and bind every PR here. Section 3 lists the two places where this plan asks the team to change a constraint, in rows 17 and 18.

- The form closes Sunday 20 December at midnight IST. The team submits by 20:00. Feature freeze is Sunday 13:00. After the freeze, only a fix for a failing smoke step merges, and the documents of task D6 (`demo/`, `README.md` and `docs/decisions.md`).
- Every commit falls on 19 or 20 December. Copy no file from an older repo.
- TypeScript in strict mode, Node.js 22, vitest for the services and packages. The scripts in `scripts/` and the two checkers in `docs/` are plain `.mjs` and use `node --test`. Section 3 row 17 records that exception.
- A lane edits only its own paths. Lane A owns `.github/`, `.gitignore`, `.nvmrc`, `amplify.yml`, `infra/`, `scripts/` and `services/auth-trigger/`. Lane D owns `packages/policy/`, `services/assist/`, `demo/`, `docs/`, `README.md` and `LICENSE`. Push lane A work on `lane-a/...` and lane D work on `lane-d/...`. Never mix two lanes in one branch.
- Each directory with a `package.json` has its own lockfile. The repo has no root workspace.
- Every AWS resource goes in the Region of the project that deploys it. The template names no Region and no account id. No VPC, NAT gateway, EC2 instance or RDS database.
- Every route except `GET /health` needs a Cognito ID token. No IAM statement that this repo writes pairs a write action with `Resource: "*"`. SAM attaches the AWS managed policy `AWSLambdaBasicExecutionRole` to every function role, and that policy allows log writes on `*`. Section 3 row 18 asks the team to accept that one policy. CORS allows only the hosted web origin and `http://localhost:5173`.
- Every task ships its log lines. One JSON line per event, each with `requestId` and `stage`. Never log tokens, emails, names, handoff codes, job text or exact drop-off places.
- Never edit, skip or delete a test to get a green run. If a test or a rule looks wrong, stop and say so.
- No secrets in the repo. Docs carry no AWS account id and no real email address. Use `<college-domain>` and `<acct>`.
- A script prints only the fields that it names. It never echoes the raw output of an AWS command, a token, a password, a full account id, a signed URL, or an email address outside `smoke.oddjobs.test` and `example.org`.
- No AI attribution line in any commit message, PR text or file.
- Prices are whole rupees. Times are ISO 8601 in UTC. Ids are ULIDs.

## Review focus

The five conditions most likely to hurt a real user in P1's part, each pinned to the PR that tests it.

1. **A template edit removes CORS and nothing fails.** In the prototype, `sam validate --lint` and `sam deploy` both passed while the API had no CORS at all. A person expects the hosted page to reach the API after every deploy. `scripts/probe-platform.mjs` sends the preflight that a browser sends before a JSON `POST`, which asks for `authorization` and `content-type`, from both allowed origins after every deploy. Tests in A2, run again by A3, A5 and every release.
2. **A person changes their email address after sign-up, or sends an access token.** A campus is the domain of the `email` claim, so a changed address would move a user into another campus, or into the smoke campus. An access token passes the authorizer and has no `email` at all. A person expects that neither reaches a job. The pool fixes `email` at sign-up, and both services refuse a token whose `token_use` is not `id`. Probe checks 14 to 16 in A2, a unit test in D2b, and an issue for lane B.
3. **An ordinary errand is refused, or a plain request for a refused item passes.** "need it by wed", "Scotch tape", "heat gun for electronics lab", "root beer from canteen" and "notes for Prof Bedi" must pass. "pisttol", "ganjaaa", "2ganja", "fake attendances" and "weed chahiye 5g" must be refused. Both tables are in appendix A, tested in D2a.
4. **Open-Meteo is slow or down, or the cache fails.** A person expects the strip to show the last reading or a clear 503, and never a wait that ends in a gateway timeout. The adapter gives up after 2 seconds, with the read of the body inside that limit. Each cache call gives up after 1 second, and a cache error or a slow cache never fails the request. Tests in D3a.
5. **A prod deploy on Sunday ships the wrong build, or removes the table or the user pool.** A renamed logical id deletes the resource and creates an empty one, and every pilot user and job goes with it. Three barriers stand in the way. The deploy script refuses a prod deploy from a dirty tree, from a commit that is not `origin/main`, with a stub, or with a template or a folder from outside the commit. The script refuses a change set that removes, replaces or may replace a protected resource. A stack policy on prod makes CloudFormation itself refuse to replace or delete the table and the pool. The policy holds for every tool, with one exception. An update that carries a temporary policy of its own gets past it, and no script in this repo passes one. Tests in A2.

## 1. Before the first PR

### 1.1 Steps only the owner can do

Do these first. The agent cannot do any of them, and several block other people.

- [ ] **Confirm the Region.** In AWS Settings, open **View all projects**, then **Overview**, then **Additional Info**, then **Region**. The CLI profile `winterhacks` says `ap-southeast-2`. Both must agree.
- [ ] **Check which project the CLI reaches.** Run `aws sts get-caller-identity --profile winterhacks` yourself and compare the account with the project in AWS Settings. The command prints the full account id, so the agent never runs it. After A2, the agent runs `node scripts/deploy.mjs --stage <stage> --check`, which prints only the last four digits.
- [ ] **Invite P2 and P3 as team members.** In AWS Settings, open the project, then **Members**, then **Invite new team member**. Nobody has tried an invitation on this free plan yet. If the invitation fails, P2 and P3 each deploy a dev stack in their own AWS project and only you deploy prod.
- [ ] **Ask the repo owner for two things.** The repo `vasujunior7/Rajai` is private and has two collaborators. The event needs a public repo, and P3 needs push access.
- [ ] **Write down four values for the agent.** The exact email domains your college issues (for example `<college-domain>`, and any second form such as `students.<college-domain>`). The campus latitude and longitude to two decimals. Your `<name>` for the stage names, at most 11 lower-case letters and digits. Track A deploys `dev-<name>` and track D deploys `dev-<name>d`. A release rehearses on `dev-<name>r`. The three GitHub logins for `.github/CODEOWNERS`.
- [ ] **Sign in again before you start, and again before you sleep.** The `aws login` session from about 13:50 IST on Saturday lasts at most 12 hours, so it ends at about 01:50 on Sunday. An agent that works overnight stops at its first AWS call after that. Let the agent ask you before the agent runs `aws login --profile winterhacks`.
- [ ] **Test the invitation email in the Cognito console** when A2 reaches its live box. Section A2 gives the steps. The agent must never see or type your address.
- [ ] **Approve every release to `oddjobs-prod`.** Section 4.2 lists the four releases. Each one needs your yes at that moment. A yes to an earlier release does not carry over.
- [ ] **Sign up on your phone** at release R2.
- [ ] **Check the spend view once.** AWS Settings, then **Billing**. The project is on the free plan with $100 of credits (measured 19 December). If AWS calls that worked start to fail with "Access Denied", check for a spend limit there first.

### 1.2 Machine check

Run this block on every machine that deploys. D0 adds the same block to `docs/PLAN.md` as section 3.1.

```
aws --version                                    # 2.32.0 or later. `aws login` needs it
aws configure set region ap-southeast-2 --profile winterhacks
sam --version                                    # 1.175.0 or later
node --version                                   # v22
gh auth status                                   # signed in with push access to the repo
node scripts/deploy.mjs --stage dev-<name> --check   # after A2. Prints the profile, the Region and the last four digits of the account. Deploys nothing
```

- The Region and the profile in the block are those of P1's project. A teammate who deploys to a project of their own uses that project's Region and their own profile name, and sets `AWS_PROFILE` to that name before any script.
- The block leaves out `aws sts get-caller-identity`, because that command prints the full account id. The owner runs it once by hand (section 1.1).
- On Windows, a shell that was open before the SAM install does not have `sam` on `PATH`. Open a new shell. The deploy script does not need `PATH`. It looks for the SAM install in `SAM_CLI_PATH`, then on `PATH`, then in `C:\Program Files\Amazon\AWSSAMCLI`.
- On Windows, set `PYTHONUTF8=1` before you pipe AWS CLI output. Without it a piped command can exit 255 with a `charmap` error.
- Set `SAM_CLI_TELEMETRY=0`.
- Clone the repo into a folder that lasts, for example `C:\dev\Rajai`. For the second track, run `git worktree add ..\Rajai-lane-d origin/main`.

Measured on the owner's machine on 19 December: SAM CLI 1.175.0, AWS CLI 2.43.5, Node v22.13.1, gh 2.78.0.

### 1.3 Working rules for the agent

- Run `date` at the start of each PR and before each merge. Write times into PR text from that output, never from memory. If a PR will pass its latest finish time in section 4.1, say so before you continue.
- One PR per branch. Create each branch from `origin/main` after `git fetch`. Squash-merge. If your branch needs a change that is not merged yet, wait for the merge.
- Stage files by name. Never run `git add -A` or `git add .`, because an untracked file from another lane's path would fail the lane guard.
- Before you merge, check that the PR's last CI run used a head that contains the current `origin/main`. If `main` moved, update the branch and wait for CI again.
- Copy the PR's boxes from this file into the PR description and tick them there, each with its evidence beside it. Never tick a box in `docs/P1-PLAN.md`. The file belongs to lane D, and a lane A branch that edits it fails the lane guard.
- Deploy only to your own dev stage. Track A uses `dev-<name>`. Track D uses `dev-<name>d`. Never deploy to the other track's stage, and never to `dev-<name>r`, which belongs to releases. Never deploy to `prod` from a pull request. Section 4.2 is the only way to prod.
- Call the AWS CLI and the SAM CLI from Node with an argument array and no shell. PowerShell split `Name=email,Value=...` at the comma in the prototype and Cognito answered "Invalid email address format".
- Never run `aws sts get-caller-identity`. Never print a token, a password, a signed URL or the raw output of an AWS command. Quote in a PR only the lines that the scripts print.
- After each dev stack has served its purpose, ask the owner whether to keep the stack or delete it. `infra/README.md` gives the delete command.
- Where a box says "Independent review", start a fresh reviewer on Astra 6.3 with the diff and the PR's boxes, and fix what the reviewer finds before the point that the box names. That point is the merge for D2a and A2, and release R3 for A4. The owner asked for that reviewer. If Astra 6.3 cannot run, stop at that box and tell the owner why, with the time when it can run again. The owner then waits or names another reviewer. Never swap in another model yourself, and never count your own read as the review.

## 2. Facts the prototype measured

Each row was measured on stack `oddjobs-proto` in `ap-southeast-2` on 19 December between 20:58 and 21:13 IST, from the owner's machine in India. The final probe passed 14 of 14 checks. The files are in `docs/evidence/platform-proto/` after D0.

| # | Fact | What the number or result measures | What this plan does with the fact |
|---|---|---|---|
| 1 | The project's managed policies allow every resource type this plan uses | `sam deploy` created a table, a user pool, three functions with roles, an HTTP API, an Amplify app, a dashboard and log groups | A2, A3 and A5 need no extra permission |
| 2 | Create took 134 s. Two updates took 33 s and 34 s | Wall-clock time of the `sam deploy` command | The deploy script prints the stack events when a deploy passes 5 minutes and stops waiting at 15 minutes. Five minutes is the point to start reading. No AWS document calls a deploy stuck at that point |
| 3 | `/v1/assist/{proxy+}` wins over `/v1/{proxy+}` | With a token, `/v1/jobs` got the api stub's 501 and `/v1/assist/weather` got the assist stub's 501. Bare `/v1/assist` went to api | Two greedy routes are safe |
| 4 | `AllowOrigins: !Split [...]` deploys an API with no CORS | Lint and deploy exited 0. `GetApi` showed no CORS block | `AllowOrigins` is a plain YAML list. Its entries may use `!Sub` |
| 5 | A route with method `ANY` answers the browser's preflight with 401 | `OPTIONS /v1/jobs` got 401 from the JWT authorizer | Each function has a `GET` route and a `POST` route. The preflight then gets 204 from API Gateway |
| 6 | The authorizer accepts an access token | Status 200 on a route that printed its claims. The token had `token_use: access`, `client_id` and `username`, and no `email` or `name` | Both services refuse a token whose `token_use` is not `id` |
| 7 | An ID token carries `sub`, `email`, `name`, `token_use: id`, `aud` and `cognito:username` | Claim keys read inside the function | `campus` is the lower-cased domain of `email` |
| 8 | The pre-sign-up trigger runs for public sign-up and for admin-created users | The trigger log showed `PreSignUp_SignUp` and `PreSignUp_AdminCreateUser` | Seeded users must pass the trigger too |
| 9 | A refusal reaches the caller as `UserLambdaValidationException: PreSignUp failed with error <the trigger's message>.` | Cognito added the last full stop | The trigger's message does not end with a full stop |
| 10 | Public sign-up without `name` is refused | "Attributes did not conform to the schema: name.formatted: The attribute name.formatted is required" | The web sign-up form collects `name` |
| 11 | `ADMIN_USER_PASSWORD_AUTH` signs a seeded user in. Public `USER_PASSWORD_AUTH` is refused when the client does not list it | `expiresIn` was 3600 | The smoke script signs in through the admin API and needs AWS credentials |
| 12 | The assist role can write `WEATHER#proto` and gets `AccessDeniedException` on `JOB#proto` | Two `PutItem` calls from inside the assist function | The `dynamodb:LeadingKeys` condition is copied unchanged |
| 13 | Amplify takes a zip without a GitHub connection | `create-deployment`, a `PUT` of the zip, `start-deployment`, then `get-job` reported `SUCCEED` after 21 s. `/`, `/jobs/abc` and `/assets/app.js` answered 200 | A3 deploys the web app from a machine |
| 14 | A real browser on the hosted origin can call the API | Edge headless got 200 from `/health` and 401 from three protected calls, with no CORS error | CORS works end to end with the list in row 4 and the routes in row 5 |
| 15 | From India, p50 was 198 to 323 ms and p95 was 260 to 427 ms. The slowest call took 459 ms | 20 sequential calls per route, three runs, timed in the client. The target was a stub that answers 501, so no DynamoDB time is in the numbers | The 1500 ms limits have room. A 300 ms limit cannot be a client-side number |
| 16 | A conditional update lets exactly one of 20 overlapping writers win | Three rounds. Each gave 1 success and 19 `ConditionalCheckFailedException`. The 20 calls of a round were spread over 4 to 5 seconds | The rule works. Lane B's race test still has to prove the same-millisecond case |
| 17 | Logs Insights finds JSON lines with `filter event = '...'` | 143 lines written with `process.stdout.write` and 143 written with `console.log`, both matched, with the default Lambda log format | Keep the default log format. A5's queries use this filter |
| 18 | Bedrock Converse is refused | "Operation not allowed" on 8 calls at about 14:00 and on 2 model ids at about 21:10 | D4 is cut |
| 19 | `sam delete` removed everything | A read of the project afterwards found 0 stacks, functions, tables, user pools, APIs, Amplify apps, buckets, log groups and dashboards | Dev stacks are cheap to remove |

### 2.1 Facts read and not yet run

Each row was read on 19 December, from the SAM CLI 1.175.0 files installed on the owner's machine or from the AWS documentation. None of them ran against AWS. Section 6 names the box that proves each one.

| # | Fact | Where it was read | What this plan does with the fact |
|---|---|---|---|
| 20 | `sam deploy --no-execute-changeset --output json` ends with one JSON line. Its `status` is `changeset_created` with a `changeset_id`, or `no_changes` | `samcli/commands/deploy/deploy_context.py`, lines 290 to 298 and 340 to 346 | The deploy script acts only on that change set id. It never lists change sets |
| 21 | A parameter that the stack already has, and that the command does not name, keeps its value. SAM sends `UsePreviousValue` for it | `deploy_context.py`, lines 393 to 401. `samcli/lib/deploy/deployer.py`, lines 219 to 231 | The script sends `Stage`, `BuildSha` and one override per flag it was given |
| 22 | An unquoted `Key=Value` override needs a value that is not empty | `samcli/cli/types.py`, lines 38 to 42 | The script refuses an empty `--param` value |
| 23 | SAM treats a stack in `REVIEW_IN_PROGRESS` as no stack | `deployer.py`, lines 162 to 167 | `stackAction` does the same |
| 24 | `sam.cmd` runs `runtime\python.exe -m samcli` with the arguments it was given | `C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd`. Partly measured too. Node v22.13.1 started that `python.exe` with no shell, and `-m samcli --version` printed 1.175.0. A path with a space, a value with a comma and the argument `Empty=` each reached that `python.exe` unchanged | On Windows the script calls `python.exe -m samcli` and uses no shell |
| 25 | A stack policy can deny `Update:Replace` and `Update:Delete` for one logical id. Once a stack has a policy, an update that the policy does not allow is denied | AWS CloudFormation User Guide, "Prevent updates to stack resources" | Prod gets `infra/stack-policy.json` |
| 26 | Cognito refuses an update to an attribute that the pool marks immutable, with `InvalidParameterException`. Mutability is fixed when the pool is created | Amazon Cognito Developer Guide, "Working with user attributes" | The pool marks `email` immutable |
| 27 | A pool can hold a new email address back until its owner enters a code, with `UserAttributeUpdateSettings` | Amazon Cognito API Reference, `UserAttributeUpdateSettingsType` | The fallback for fact 26 |
| 28 | Cognito's built-in sender delivers at most 50 emails a day | Amazon Cognito Developer Guide, "Quotas in Amazon Cognito". The reviewer confirmed the number | Lane C keeps resends rare. P1 confirms pilot users by hand when the limit is reached |
| 29 | Amplify Hosting leaves the query string out of its cache key for static files | AWS Amplify Hosting User Guide, "Managing cache configuration". Read by the reviewer | A3 proves a release with a new file name, never with a query string |
| 30 | The lint rule E2015 fails a parameter whose default breaks the parameter's own pattern | `cfnlint/rules/parameters/Default.py` in the SAM install. Read by the reviewer | `Stage` has no default |
| 31 | SAM resolves a relative `CodeUri` from the folder of the template file | `samcli/lib/package/artifact_exporter.py`. Read by the reviewer | A scratch copy of the template stays in `infra/` |

## 3. Where this plan differs from `docs/PLAN.md`

D0 writes these into `docs/PLAN.md`. P2 and P3 acknowledge them on the D0 pull request, because several bind their lanes.

| # | `docs/PLAN.md` says | This plan does | Reason |
|---|---|---|---|
| 1 | `ApiFunction` serves `ANY /v1/{proxy+}` and `AssistFunction` serves `ANY /v1/assist/{proxy+}` | Each function has one `GET` route and one `POST` route | Fact 5. Every route in section 5.4 is a `GET` or a `POST` |
| 2 | A template parameter `AllowedOrigins` and a Lambda variable `ALLOWED_ORIGINS` | Neither exists. The template lists `http://localhost:5173` and the stack's own Amplify origin | Fact 4. The AWS guide for HTTP API CORS says API Gateway adds the CORS headers and ignores CORS headers from the function |
| 3 | The app client allows password sign-in for the smoke script | The client allows SRP, `ADMIN_USER_PASSWORD_AUTH` and refresh. No public password flow | Fact 11. A public password flow is one more way in |
| 4 | `seed.mjs` writes passwords to `scripts/.env.smoke`, and `scripts/.env.example` exists | Neither file exists. Each smoke run sets a new random password through the admin API and keeps it in memory | No secret on disk |
| 5 | Eleven seeded users | The same eleven, on the reserved domain `smoke.oddjobs.test`. The trigger allows that domain only for `PreSignUp_AdminCreateUser` | Smoke runs against prod. A campus is an email domain, so smoke jobs never reach a real student's feed |
| 6 | A3 connects the repo to Amplify, and a push to `main` publishes | The Amplify app is in the template. `scripts/deploy-web.mjs` builds and uploads a zip. No `amplify.yml` | The Amplify GitHub App has to be installed on the account that owns the repo, and P1 is a collaborator. Fact 13 proves the zip path |
| 7 | `infra/samconfig.toml` | Not created. `scripts/deploy.mjs` holds every flag | One place for the flags. Stage names differ per person |
| 8 | A2 waits for a `dist/` from B1 and from D2 | A2 waits for neither. On a dev stage the deploy script writes a 501 stub for a service that has no `package.json` yet. A prod deploy refuses a stub | P2 gets a real table hours earlier |
| 9 | D2 and D3 are one PR each | D2a policy, D2b assist skeleton, D3a weather, D3b parse | One change per PR. The team's cut order drops the sentence box before the winter strip |
| 10 | Stack outputs are `ApiUrl`, `UserPoolId`, `UserPoolClientId`, `TableName` | Adds `BuildSha`, `ApiLogGroupName`, `AssistLogGroupName`, `PreSignUpLogGroupName`, and from A3 `WebUrl` and `WebAppId`. Adds parameters `BuildSha` and, from A5, `ShowDashboard` | A check can name the commit the stack runs |
| 11 | Section 5.4 asks for a Cognito ID token | Adds a rule. A token whose `token_use` is not `id` gets 401 `UNAUTHENTICATED` from both services | Fact 6 |
| 12 | D3 perf: parse under 300 ms | The 300 ms limit is the handler's own `ms` log field. The client-side limit is the general 1500 ms | Fact 15 |
| 13 | `weather.fetch` logs `cache` as hit or miss | A third value, `stale`. When Open-Meteo fails, the route serves a reading up to 3 hours old | The strip is in the video. A 503 on camera costs more than an old reading |
| 14 | D4 runs if Bedrock clears by Saturday 18:00 | D4 is cut | Fact 18. The gate time passed |
| 15 | `node scripts/smoke.mjs` runs against `API_URL` | `node scripts/smoke.mjs --stage <stage>` reads the API URL and the pool from the stack outputs | The script also needs the pool id to sign the users in |
| 16 | Functions have `TABLE_NAME` and `STAGE` | Every function also has `BUILD_SHA` | The deploy script reads back which build each function runs |
| 17 | TypeScript in strict mode and vitest for all code | The files in `scripts/` and the two checkers in `docs/` are plain `.mjs` and use `node --test` | The deploy script must run on a clean machine before any `npm ci`. The scripts have one dependency, `fflate` |
| 18 | No IAM statement pairs a write action with `Resource: "*"` | The rule covers the statements this repo writes. SAM attaches `AWSLambdaBasicExecutionRole` to each function role, and that policy allows `logs:CreateLogGroup`, `logs:CreateLogStream` and `logs:PutLogEvents` on `*`. `DynamoDBCrudPolicy` on the api role also allows `Scan`, `DeleteItem` and batch writes, on the one table | Three hand-written roles are three more resources to get right on Sunday. The log permission reaches no user data. The team decides on the D0 pull request, and release R1 waits for the answer. If the team says no, lane A opens a PR that writes the three roles |
| 19 | Every error body has the shape `{ error: { code, message, requestId } }` | True for every answer that a function writes. API Gateway itself answers a missing token with 401 and the body `{"message":"Unauthorized"}`. It also answers a malformed token with 401, and its own 404, 429 and 5xx carry a `message` key and no `error` key | The authorizer answers before any function runs. The prototype measured the body for a missing token only (`probe.log`, line 2). Nobody has read the body for a malformed or an expired token, so lane C's client reads a body with no `error` key by its status alone |
| 20 | `coldTip` is 10 when it is below 10°C or after 22:00 | The night runs from 22:00 to 06:00 in `Asia/Kolkata` | "After 22:00" alone ends at midnight, and 02:00 is colder than 22:30 |
| 21 | Stages are `prod` and `dev-<name>` | P1 has three dev stages. `dev-<name>` is track A's. `dev-<name>d` is track D's. `dev-<name>r` is the rehearsal stage, and only a release deploys to it (section 4.2) | Two agents that deploy to one stack can execute or remove each other's change set. A rehearsal on a track's stage would replace the build that the track is testing |
| 22 | Only the owner's project holds `oddjobs-prod`, and the owner approves every deploy to it. A2's result is a prod stack, and A3 publishes on a push to `main` | Prod changes only in the four releases of section 4.2, which P1 runs after the owner's yes. No pull request deploys to prod, and a merge publishes nothing | A2 cannot pass a prod gate alone, because prod refuses a stub and the real services merge later. Hosting is a zip upload (row 6). P2 and P3 ask P1 for a release |
| 23 | B1's live box needs `web`, `services/api` and `services/assist` each to import from contracts and build | B1 proves `services/api`. C1 proves `web`. D3b proves `services/assist` | The old box made B1 wait for C1 and D2, and both wait for B1 |
| 24 | Nothing about a change of email address | The pool fixes `email` at sign-up. A user who wants another address signs up again | A campus is the domain of `email`, and the trigger checks the domain only at sign-up |
| 25 | A5 waits for B5 | A5 waits for A3, A4 and B3 deployed, and its live box reads only the race job. The full green smoke run, and the timeline of a job that ends as `DONE`, belong to release R3, which waits for B5 | The race query needs the `job.transition` lines of a claim, and B3 writes them. A `DONE` line needs the handoff, which is B5's work |

**For P2 (lane B).**

- Read claims from `event.requestContext.authorizer.jwt.claims`. Refuse a token whose `token_use` is not `id` with 401 `UNAUTHENTICATED`. Probe checks 15 and 16 fail the deploy of any build that accepts one.
- `campus` is the lower-cased text after the last `@` of the `email` claim. The pool fixes `email` at sign-up (row 24), so the claim always holds the address that passed the trigger.
- B1's skeleton answers `GET /health` with 200 and `{ ok: true, stage }`, and asks for no token there. On every other route it answers 401 to a token whose `token_use` is not `id`, and 501 with `api` in the message to every other call. The team plan's B1 says "every path in 5.4" answers 501, and section 5.4 lists `/health` with a 200. D0 words the exception. Probe check 1 reads the health answer on every deploy, and checks 17 and 18 read the 501 message.
- The handoff code exists from the moment a job is `ASSIGNED`, whether a claim or an accept assigned it. Only the poster's read of the job shows the code. No answer to a runner holds a `handoffCode` key, and that includes the answer to a claim and to an accept. Smoke steps 7, 8 and 9 check both halves.
- Do not set CORS headers and do not read `ALLOWED_ORIGINS`.
- `npm test` must pass with no AWS credentials, because CI has none. Give tests that need a real table their own script name.
- Build CommonJS to `dist/index.js`, or ES modules to `dist/index.mjs`. Do not put ES module code in a `.js` file. Lambda reads `.js` as CommonJS unless a `package.json` in the bundle sets `type` to `module`, and the deploy script ships `dist/` alone.
- The function has `TABLE_NAME`, `STAGE` and `BUILD_SHA`, 256 MB, a 10 second timeout and arm64. The policy is SAM's `DynamoDBCrudPolicy`, which lists `ConditionCheckItem` and the table's indexes (AWS SAM policy template list, read 19 December).
- Write log lines as JSON to stdout. Keep the default Lambda log format. A5's race query needs `action: 'claim'` on both `job.transition` and `job.transition_refused`, as section 5.9 of `docs/PLAN.md` lists.
- The feed reads an index, and an index is eventually consistent. Smoke polls the feed for that reason. Read a single job with a consistent read, so that a read right after a claim shows the claim.
- Credit Open-Meteo in the README with the words "Weather data by Open-Meteo.com" and a link to `https://open-meteo.com/`. The data is under CC BY 4.0.
- A new HTTP method or a new environment variable needs an issue labelled `infra`.
- A merge does not reach prod. Ask P1 for a release (section 4.2). P1 writes "hold your merges" in the team chat while a release runs, which takes a few minutes.

**For P3 (lane C).**

- The sign-up form must send `name`. Sign-in is by email.
- Send the ID token as `Authorization: Bearer <token>`, not the access token.
- A refused domain arrives as `UserLambdaValidationException`. Show "Use your college email address to sign up".
- Offer no control that changes the email address. The pool refuses the change (row 24).
- The password rule is 8 or more characters with a lower-case letter and a digit.
- Run the dev server on exactly `http://localhost:5173`. Another port or `127.0.0.1` fails CORS.
- The hosted app rewrites every path without a file extension to `index.html`.
- An answer may have no `error` key (row 19). Read such a 401 as `UNAUTHENTICATED`, a 404 as `NOT_FOUND`, a 429 as `RATE_LIMITED` and any other status as `INTERNAL`. Probe check 2 pins the 401 body for a missing token. Check 3 pins only the status for a malformed token. Nobody has measured the body for a malformed or an expired token, so never read that body.
- Show "Weather data by Open-Meteo.com" as a link to `https://open-meteo.com/` beside the weather strip. The licence asks for the credit where the data is shown.
- Cognito's built-in sender delivers at most 50 emails a day for the whole AWS project, across every pool and every stage (fact 28). Allow one resend of the code per minute in the page. The timer is a courtesy. It does not protect the limit, because a script can call Cognito without the page.
- A merge to `main` does not publish. Ask P1 for a release (section 4.2). `web/` must build with `npm ci` and `npm run build`, and must read the four `VITE_` variables from the environment.
- C5 and C6 need a phone on a deployed page before they merge, and a release publishes only what is merged. Put the branch on a dev stage first. Section A3, "A candidate for a phone", gives the two ways. The same run on prod is release R3 for C5 and release R4 for C6.
- Release R3 proves the app by a signed-in call from a phone. A mock switch in C5 must default to off in a build.

**Considered and not done.** The two reviews suggested each of these. P1 decided against each one, or took only a part, for the reason beside it. The second review disagreed with five of the six first answers. Where an answer changed, the bullet says so.

- **Hand-written IAM roles for the three functions.** Row 18 gives the reason and leaves the last word with the team. After the second review, release R1 waits for that word.
- **`DeletionPolicy: Retain` on the table and the pool.** On a dev stage, every `sam delete` would leave a table and a pool behind to find and remove by hand. A prod-only form needs a conditional `DeletionPolicy`, which the prototype did not try. Termination protection stops a delete of the prod stack. The first answer also refused `UpdateReplacePolicy: Retain` for the same reason, and that reason does not hold for it. A2 now sets `UpdateReplacePolicy: Retain` on both resources (section A2). It acts only when an update replaces the resource, and it then keeps the old table with its data.
- **A check of `email_verified` in both services, and a Cognito group for the smoke users.** A person cannot sign in before the address is confirmed. The pool confirms by the code that it emails, or P1 confirms by hand after the person showed P1 the mailbox (section A2). A user confirmed by hand has `email_verified` false, and the check would lock out exactly those users. An immutable `email` already ties the claim to the address that passed the trigger. A smoke address can come only from the admin API, because the trigger refuses it at public sign-up and probe check 13 proves that on every deploy.
- **A hash of each built package compared with the deployed function.** After the second review, every build on every stage starts from an empty `dist/`, `npm ci` and `npm run build` (section A2). The deploy script reads `BUILD_SHA` back from each function and prints its `CodeSha256`. A comparison of package bytes would need a zip reader in a script that must run before any install, and nobody has shown that the bytes of SAM's zip repeat.
- **A match across other words, so that "mark my class attendance" is refused.** Every wider pattern is a new way to refuse an honest post, and no list of real campus posts exists to test one against. D2a states the limit, and it goes into the writeup. The second review agreed.
- **A cut of the sentence box and the dashboard now.** The cut is the team's to make, and "Raise with the team" puts it to the team tonight with the numbers. If the team does not answer, P1 cuts D3b by the clock at CP3 (section 4.1) and ships A5 as its two query files.

**Raise with the team.**

- **Nobody else has started.** At 01:54 IST on Sunday the repo had one commit, one branch and no pull request, and it was private. The commit is from 16:57 IST on Saturday. Every checkpoint of `docs/TEAM.md` has passed. Section 4.1 proposes new ones.
- **The team's clock is tighter than P1's.** `docs/TEAM.md` budgets B1 to B5 at 8 hours 15 minutes, and D1 with C1 to C4 at the same sum. C5 adds 90 minutes. Release R3 needs B5 and C5 on `main`. If P2 and P3 start at a time `S`, B5 is done at `S` + 8:15 and C5 at `S` + 9:45, before any wait for a review or for CI. R3 at 11:30 needs a start by 01:45 on Sunday. Each later minute moves R3 by a minute. The times in section 4.1 are P1's own bounds and do not show this.
- **Three ways out, to decide tonight.** They add up.
  1. Start now. P2 does not need A2 for a table. Copy the `Table` resource, lines 27 to 58 of `docs/evidence/platform-proto/template.yaml`, under a `Resources:` line in a template of your own, and deploy it as a stack of your own with `aws cloudformation deploy`. It has the keys and the three indexes of section 5.6 of `docs/PLAN.md`. Do not run `run.ps1`, which deploys the whole prototype under P1's profile and stack name. P3 builds C1 to C4 on mocks.
  2. Move the freeze. The form closes at midnight, and the team's own target is 20:00. A freeze at 16:00 gives every lane three more hours and leaves four hours for the video and the writeup. Every latest time in section 4 then moves by three hours.
  3. Cut. `docs/TEAM.md` gives the order: D4, then B6, then the sentence box, then the dashboard. D4 is cut. B6, the sentence box and the dashboard are not on the way to R3, so a cut of them frees hours after R3 and none before it. Only a smaller task in lane B or lane C, or a second agent in one of those lanes, shortens the way to R3. P1's track D agent is free about five hours after `T0` and can take such a task if its owner hands one over.
- **The pilot.** `docs/TEAM.md` puts the pilot at Sunday 09:00 to 12:00. A pilot needs the full loop on prod, which is release R3. The team decides whether a pilot after R3 still fits, or goes.
- **Row 18** needs a yes or a no from the team before release R1.

## 4. The clock

`T0` is the moment the owner says go. Run `date` to read it. A time with no day is IST on Sunday 20 December.

### 4.1 Pull requests

| PR | Budget | Done at, with two tracks | Latest finish | If the time passes |
|---|---|---|---|---|
| D0 | 30 min | `T0` + 0:30 | 07:00 | None. A2 waits for the evidence folder |
| A1 | 45 min | `T0` + 0:45 | 07:00 | Merge the lane guard alone. Add the test job in a second PR |
| D2a | 75 min | `T0` + 1:45 | 08:00 | P2 codes against the signature in section 5.7 of `docs/PLAN.md` |
| D2b | 30 min | `T0` + 2:15 | 09:00 | None. D3a and release R1 need it |
| A2 | 120 min | `T0` + 2:45 | 09:00 | Tell P2 to keep the table of their own (section 3). Cut A5's dashboard at once |
| D3a | 75 min | `T0` + 3:30 | 11:00 | Tell P3. The strip shows a fixed line |
| A4 | 90 min | `T0` + 4:15 | 11:30 | Ship steps 1 to 5 first |
| D3b | 105 min | `T0` + 5:15 | 11:30 | Cut. Tell P3 to drop the sentence box |
| A3 | 60 min | `T0` + 5:15 | 10:00 | Publish the zip by hand with the four calls in `infra/README.md` |
| A5 | 45 min | `T0` + 6:00 | 12:30. Start only before 11:30 | Ship the two query files alone, which takes 10 minutes |
| D4 | 120 min | Cut | | |

"Done at" adds the budgets along each track and respects the waits. Track A sums to 5 hours 15 minutes without A5 and to 6 hours with it. Track D sums to 5 hours 15 minutes. One agent that works through both lists needs 10 hours 30 minutes without A5. The budgets are estimates. Nobody has built any of these PRs yet.

**The latest `T0`.** In the order of the table, A3 is done at `T0` + 5:15 and must be done by 10:00. So `T0` is Sunday 04:45 at the latest. If `T0` is later than 04:45, build A3 before A4. A3 is then done at `T0` + 3:45 and A4 at `T0` + 5:15, and the sums allow a `T0` of 06:15 with no slack at all. Treat 06:00 as the last possible start. Every hour before 04:45 is room for a mistake.

**These are P1's bounds only.** They say when P1's own pull requests can still finish. They say nothing about lanes B and C. Release R3 needs lane B's B5 and lane C's C5, and by the budgets of `docs/TEAM.md` those two needed a start by 01:45 on Sunday to reach 11:30. Section 3, "Raise with the team", has the arithmetic and the three ways out. If the team moves the freeze, every latest time in this section moves by the same amount.

**If the owner sleeps.** Sign in again first (section 1.1), because the session ends at about 01:50. Before you sleep, see D0 and A1 merged, see the first A2 deploy pass on the dev stage, and do the invitation email test. Read the term table of section D2a and both tables of appendix A, because D2a merges only after that read. The agents can then finish A2, D2a, D2b and A4 alone. Each agent stops at the first box that needs the owner. No release runs while the owner sleeps, because each release needs the owner's yes.

**Checkpoints.** The four checkpoint times in `docs/PLAN.md` have passed. The table gives the latest times that still reach the freeze. D0 proposes them to the team.

| Checkpoint | `docs/PLAN.md` said | Latest time now | What must be true |
|---|---|---|---|
| CP0 | Saturday 15:00 | 08:00 | The repo is public. The contract is merged. `/health` answers 200 and `/v1/jobs` answers 401 on a deployed stack. The web shell builds |
| CP1 | Saturday 18:30 | 10:30 | Each lane shows one thing. Releases R1 and R2 are done |
| CP3 | Sunday 11:00 | 11:30 | Each open task is merged or cut, with one exception. A5 may still be open if it started before 11:30, and it ends by 12:30. P1 cuts D3b here if it is not merged. An A5 that has not started ships as its two query files |
| CP2 | Saturday 23:30 | 12:30 | Release R3 is done |
| Freeze | Sunday 13:00 | 13:00 | After it, only a fix for a failing smoke step merges, and the documents of task D6 |

### 4.2 Releases to prod

No pull request deploys to prod. Only P1's machine releases, so two releases never overlap. A release names one commit of `origin/main` and has four parts.

1. **Preflight.** Run `date`. Check every item in the release's "Starts when" cell and show the evidence. Write "release R<n>, hold your merges" in the team chat. Make a clean checkout of `origin/main` in a folder of its own and print its commit.
2. **Rehearsal.** Deploy that commit to the stage `dev-<name>r`, which only a release uses (section 3 row 21). A rehearsal takes no stub. From R2 it also publishes the web app, and from R3 it also runs smoke. A rehearsal that fails ends the release, and nobody has touched prod.
3. **The owner's yes.** The owner says yes to that commit by its short hash. A yes to an earlier release or to another commit does not count.
4. **Prod.** Run the same commands against `prod`, and then the checks in the release's "Done when" cell. The deploy script refuses a prod deploy from any commit other than `origin/main`. If `main` moved after the preflight, start again at part 1.

```
node scripts/deploy.mjs --stage dev-<name>r --ready <list>
node scripts/deploy-web.mjs --stage dev-<name>r                  # from R2
node scripts/smoke.mjs --stage dev-<name>r                       # from R3
node scripts/deploy.mjs --stage prod --confirm-prod --ready <list>
node scripts/deploy-web.mjs --stage prod --confirm-prod          # from R2
node scripts/smoke.mjs --stage prod                              # from R3
```

The first deploy of a stage also passes `--domains`, `--lat` and `--lon`. `<list>` names each feature whose pull request is on `main`. It holds `api` once lane B's B2 is merged, `weather` once D3a is merged, and `parse` once D3b is merged. Leave `--ready` out while the list is empty, as in R1. From R3 on, the list always holds `api`. The probe then fails a release in which a merged feature still answers 501. To show the dashboard in the video, the owner asks for it in one release, and that release adds `--param ShowDashboard=on` to both deploy commands. CloudFormation keeps the value on later deploys (fact 21).

| Release | Starts when | Done when | Latest start |
|---|---|---|---|
| R1, the prod skeleton | A2, D2b and lane B's B1 are merged. The Astra 6.3 review of A2 is done. The team answered row 18 of section 3. If the pool uses the email fallback of section A2, both services carry the domain check | The probe prints `SUMMARY 20 of 20 checks passed` on the rehearsal stage and on prod, with no stub. Termination protection is on. `aws cloudformation get-stack-policy` returns the policy of `infra/stack-policy.json` | 09:00 |
| R2, prod hosting | A3 and lane C's C1 are merged | The probe prints `SUMMARY 21 of 21 checks passed` on both stages. `deploy-web.mjs` prints `RELEASE <id> live` on both. The owner signs up on a phone at the prod `WebUrl`, enters the code and signs in. If A2's invitation test recorded `not arrived`, or the code email does not arrive within 5 minutes, P1 confirms that user by hand in place of the code (section A2), and the release note says that no code email was proven. `npx lighthouse` reports the Largest Contentful Paint, which closes A3's perf box | 10:00 |
| R3, integration | A4, lane B's B5 and lane C's C5 are merged. The Astra 6.3 review of A4 is done | Smoke prints `SUMMARY 10 of 10 passed` on the rehearsal stage and on prod. Two team members finish one job on their own phones at the prod `WebUrl`. The query of `infra/queries/job-timeline.txt` finds the `job.transition` lines for the job id in the phone's address bar, which a mock cannot write, and the last line has `to` equal to `DONE`. The smoke `PERF` line closes A4's perf box | 11:30 |
| R4, each later change | A change that merged after R3 and that the team wants in the video. Once more at the freeze | Smoke prints `SUMMARY 10 of 10 passed` on the rehearsal stage and on prod | 13:00 for the last one |

R3 is the team's CP2. The screen recording of its two-phone run is the safety take. Start that recording after both people have signed in, so that no email address is in the frame.

Prod refuses a stub, so R1 cannot run before lane B's B1 is merged. If B1 is not merged by 09:00, tell the team at once. P3 builds against the mock server until R1 is done, and every later release moves by the same delay.

If A3 is already on `main` when R1 starts, the probe asks for the web app and counts 21 checks. R1 and R2 then run as one release, which also waits for C1.

A release changes no file and merges nothing. When a check fails on prod, the release stops there, P1 tells the owner what prod now runs, and the fix is a pull request and a new release.

## 5. Pull requests

Copy a PR's boxes into the PR description and tick them there. A PR is verified only when its unit, live and perf boxes are all ticked in the description, each with its evidence. A box may say `skip:` with its reason. Every live box runs against a deployed dev stage or the real GitHub repo. Where a section says that a live box may close after the merge, the PR is merged and not yet verified until that box is ticked.

### D0. Plan sync

**Branch:** `lane-d/p1-plan`

- [ ] **Depends on:** nothing.
- [ ] **Files:** `docs/P1-PLAN.md`, `docs/check-p1-plan.mjs`, `docs/check-p1-tables.mjs`, `docs/evidence/platform-proto/**`, `docs/PLAN.md`.
- [ ] **Change:** the repo holds this plan, the two scripts that check it, the prototype files, and a team plan that agrees with them.
- [ ] **Result you see:** P2 and P3 read one page that tells them what changed for their lanes. P2 has the recipe for a table of their own (section 3, "Raise with the team").
- [ ] **Unit:** `node docs/check-p1-plan.mjs` and `node docs/check-p1-tables.mjs` each print `problems: 0`. `grep -c "four people" docs/PLAN.md` prints 0.
- [ ] **Live:** may close after the merge. The PR page renders the mermaid diagram. P2 and P3 each say, on the PR or in the team chat, that they read section 3 and the checkpoint times of section 4.1. Merge without waiting for them, because a document blocks nobody. If one of them objects to a row, change the row in a second PR.
- [ ] **Perf:** skip: documents only.

`docs/PLAN.md` calls itself read-only after CP0. CP0 has not happened, because the repo is not public and the contract is not merged. D0 is the edit that the three-person split needs. Once D0 merges, the file is read-only again, and a later change needs the acknowledgement of all three people.

Steps. A section number below is a section of `docs/PLAN.md`.

- [ ] Run `git fetch` and read `docs/PLAN.md` on `origin/main`. If a teammate already applied an edit below, leave the edit out.
- [ ] The owner's local `docs/` folder already has the layout of the paths above. Copy `P1-PLAN.md`, the two check scripts and the `evidence/` folder with its eight prototype files from there into the clone's `docs/`. Leave the local `PLAN.md` out, because the next steps edit the repo's copy in place. Before you commit, search the prototype files for a 12-digit number, a token and a real email address. On 19 December the search found none. The only address is `proto-poster@example.edu`. The prototype page `web/index.html` holds the URL of the deleted prototype API. That page is evidence, and no script deploys it.
- [ ] Apply the five edits listed at the end of `docs/TEAM.md`.
- [ ] Add section 3.1 to `docs/PLAN.md` with the block from section 1.2 of this file.
- [ ] In the global constraints, apply rows 17 and 18 of section 3 of this file. Mark row 18 as waiting for the team's answer. Add to the freeze rule that the documents of task D6 may merge after the freeze. Those are the files under `demo/`, `README.md` and `docs/decisions.md`.
- [ ] In section 2, replace the checkpoint times with the table of section 4.1 of this file, add the four releases of section 4.2, and add the same D6 exception to the freeze row.
- [ ] In section 4, one row says that A2 tests the Cognito code email on a real college inbox. Change it. A2 tests the invitation email with the owner's own address, and the phone sign-up of release R2 tests the code email. Make the same change in the row "Cognito code email to college inboxes" of section 9.
- [ ] In section 5.4, add the rule from row 11. In section 5.5, add row 19. In section 5.8, apply rows 2, 10, 16 and 21 and name `infra/stack-policy.json`. The line "Lambda environment" there loses `ALLOWED_ORIGINS` and gains `BUILD_SHA`. In section 5.9, add the `stale` value and the `cacheError` field of `weather.fetch`. In section 5.10, name the smoke domain from row 5 and replace `API_URL` with `--stage <stage>` (row 15).
- [ ] In section 6, apply rows 6 and 7 to the tree. The `infra/` line names `template.yaml`, `stack-policy.json`, `README.md` and `queries/`, and no `samconfig.toml`. `amplify.yml` stays a lane A path, and no such file exists.
- [ ] In section 7, write these waits. D2a waits for A1. D2b waits for A1. A2 waits for D0 and A1. A3 waits for A2 alone, and release R2 is what waits for C1. B2 waits for B1, A2 and D2a. D3a waits for D2b. D3b waits for D2a, D3a, A2 and B1. C5 waits for A3, B5, C4 and release R2. C6 waits for C5, D3a and D3b. D4 waits for D3b and its gate. A5 waits for A3, A4 and B3 deployed. Replace "Inside a lane they land in number order" with the order of each lane's table, because lane A lands A1, A2, A4, A3, A5.
- [ ] In section 8, change B1's live box as row 23 says. Add to B1's change that `GET /health` answers 200 with no token, as section 5.4 lists it, that every other path answers 501, and that the skeleton answers 401 to a token whose `token_use` is not `id`. Replace the bodies of A2, A3, A4, A5, D2 and D3 with one line each that points at this file. Leave the body of D4 as it is, and put the line "Cut. See section D4 of `docs/P1-PLAN.md`." above it.
- [ ] In section 8, change the live boxes of C5 and C6. Before its merge, C5 runs the two-phone loop on the `WebUrl` of a dev stage (section 3 of this file, "For P3"). The same run on prod is release R3, and its recording is the safety take. Before its merge, C6 runs on a phone against a dev stage, and prod shows it at release R4.
- [ ] In section 9, replace the rows for speed and for the Amplify build with facts 15 and 13.
- [ ] In section 10, the shot at 0:40 names the dashboard for "1 transition and 9 refusals". Name the race-count query in its place. The dashboard counts every job of the stage.
- [ ] In section 11, make P1's kickoff prompts point at section 9 of this file. In the lane C prompt, replace "Build against the mock server until CP2" with "Build C1 to C4 against the mock server. C5 and C6 need a deployed API, on a dev stage before the merge and on prod at releases R3 and R4".

### A1. CI and the lane guard

**Branch:** `lane-a/ci`

- [ ] **Depends on:** nothing.
- [ ] **Files:** `.gitignore`, `.nvmrc`, `.github/workflows/ci.yml`, `.github/CODEOWNERS`, `scripts/package.json`, `scripts/package-lock.json`, `scripts/check-lane.mjs`, `scripts/check-lane.test.mjs`.
- [ ] **Change:** CI runs the lane guard on every pull request, and `npm ci` then `npm test` in every directory that has a `package.json`.
- [ ] **Result you see:** a pull request from `lane-c/guard-proof` into `lane-a/ci` that adds `services/api/x.txt` shows a red check, and the log names the file and the lane that owns it.
- [ ] **Unit:** `npm test` in `scripts/` passes the seven cases below. On Node 22, `node --test scripts/` from the repo root fails with "Cannot find module" (measured), so run the tests from inside `scripts/`.
- [ ] **Live:** create `lane-c/guard-proof` from `lane-a/ci`, so that the branch holds the workflow, and add `services/api/x.txt`. Open a pull request against `lane-a/ci`. A branch cut from `main` holds no workflow before A1 merges, so no check would run on it. Quote the failing line, close the pull request and delete the branch, all before A1 merges. The A1 pull request itself is green.
- [ ] **Perf:** the metric is the wall-clock time of the CI run. No baseline exists, so the first green run is the baseline. A run over 4 minutes fails the box.

Interfaces.

- `LANES`: one table in `scripts/check-lane.mjs` that copies section 6 of `docs/PLAN.md`. A directory entry ends with `/`. A file entry is an exact path.
- `checkLane(branch: string, paths: string[]): { ok: boolean, lane: string | null, problems: { path: string, reason: string }[] }`.
- Command line: `node scripts/check-lane.mjs --branch <name> --base origin/main`. It prints `LANE GUARD FAIL <path>: belongs to <lane>` per problem and exits 1.

Unit cases.

| Branch | Paths | Expect |
|---|---|---|
| `lane-a/x` | `infra/template.yaml` | ok |
| `lane-c/x` | `services/api/x.txt` | not ok, reason names `lane-b` |
| `feature/x` | `web/a.ts` | not ok, reason says the branch prefix is unknown |
| `lane-d/x` | `README.md` | ok |
| `lane-d/x` | `infra/README.md` | not ok, reason names `lane-a` |
| `lane-a/x` | `package.json` | not ok, reason says no lane owns the path |
| `lane-a/x` | `scripts-old/a.mjs` | not ok, reason says no lane owns the path |

Decisions.

- The workflow runs on `pull_request` and on `push` to `main`. The guard job runs only for pull requests. The branch name comes from `GITHUB_HEAD_REF`.
- Check out with `fetch-depth: 0`. List changed files with `git diff --name-only --no-renames -z "origin/${GITHUB_BASE_REF}...HEAD"`. `--no-renames` lists both paths of a moved file, so a move out of another lane's directory is caught.
- The test job lists package directories with `git ls-files -z`, fails a directory that has a `package.json` and no `package-lock.json`, runs every directory even after a failure, and prints one summary line per directory. It is one job that takes the directories in sorted order, so `packages/` is installed before `services/` and `web/`, which import the packages as source.
- Node comes from `.nvmrc`, which holds `22`. The workflow has `permissions: contents: read` and `timeout-minutes: 10`.
- `scripts/package.json` has `"test": "node --test"` and no dependency yet.
- `.gitignore` ignores `node_modules/`, `dist/`, `.aws-sam/`, `*.zip`, `coverage/`, `infra/*.scratch.yaml`, and `.env*` except `.env.example`.
- Write `.github/CODEOWNERS` only with the three real logins. If the owner has not given them, leave the file out and say so in the PR.

### A2. Stack skeleton, deploy script and platform probe

**Branch:** `lane-a/stack`

- [ ] **Depends on:** D0 and A1 merged. The four values from section 1.1.
- [ ] **Files:** `infra/template.yaml`, `infra/stack-policy.json`, `infra/README.md`, `services/auth-trigger/package.json`, `services/auth-trigger/package-lock.json`, `services/auth-trigger/tsconfig.json`, `services/auth-trigger/src/index.ts`, `services/auth-trigger/test/index.test.ts`, `scripts/deploy.mjs`, `scripts/stack-env.mjs`, `scripts/probe-platform.mjs`, `scripts/lib/aws.mjs`, `scripts/lib/stack.mjs`, `scripts/lib/cognito.mjs`, `scripts/lib/guards.mjs`, `scripts/lib/guards.test.mjs`, `scripts/lib/util.mjs`, `scripts/lib/util.test.mjs`.
- [ ] **Change:** one command deploys a dev stage and proves that the platform behaves.
- [ ] **Result you see:** `node scripts/deploy.mjs --stage dev-<name>` ends with the stack outputs and `SUMMARY 20 of 20 checks passed`.
- [ ] **Unit:** the trigger table below passes in vitest. `npm test` in `scripts/` passes the guard cases below and the cases for `percentile`, `decodeJwtPayload` and `mask`. `sam validate --lint --template-file infra/template.yaml` exits 0.
- [ ] **Live:** the seven scenarios below pass on `oddjobs-dev-<name>`. A2 never deploys to prod. Release R1 does (section 4.2).
- [ ] **Perf:** the metric is the client-side p95 of 20 sequential `GET /v1/jobs` calls with an ID token, printed by the probe. A call counts only when its status is the one that check 17 accepted. The baseline is fact 15 (p95 260 to 427 ms). Over 1500 ms fails the box.
- [ ] **Independent review:** before A2 merges, a fresh Astra 6.3 reviewer reads `infra/template.yaml`, `infra/stack-policy.json` and `scripts/lib/guards.mjs` against the facts in sections 2 and 2.1. Release R1 does not start before this review is done.

The template. Start from `docs/evidence/platform-proto/template.yaml`, which passed 14 of 14 checks, and make only these changes.

- Parameters: `Stage` with `AllowedPattern: ^(prod|dev-[a-z0-9]{1,12})$` and no default. The prototype's default is `proto`, which breaks the new pattern and fails the lint (fact 30). `AllowedEmailDomains` with no default. `CampusLat` and `CampusLon` as strings with no default. `AssistModelId` with an empty default. `BuildSha` with default `unknown`. Remove `AllowedOrigins`.
- Remove `WebApp`, `WebBranch`, `Dashboard`, and the outputs `WebUrl` and `WebAppId`. A3 and A5 add them back. A5 names the dashboard resource `EvidenceDashboard`, because its parameter is `ShowDashboard` and a template may not use one name for a parameter and a resource (cfn-lint E3007).
- `AllowOrigins` is a list with the one entry `http://localhost:5173`. Keep the prototype's `AllowMethods` and `AllowHeaders`, which already list `POST`, `authorization` and `content-type`.
- Each `CodeUri` points at `../services/auth-trigger/dist/`, `../services/api/dist/` or `../services/assist/dist/`. SAM reads each path from the folder of the template file (fact 31).
- `PreSignUpFunction` gains `STAGE: !Ref Stage` and `SMOKE_EMAIL_DOMAIN: smoke.oddjobs.test`. In the prototype the trigger had only `ALLOWED_EMAIL_DOMAINS`, so its log lines could not carry `stage`.
- `AssistFunction` has `TABLE_NAME`, `STAGE`, `ASSIST_MODEL_ID`, `CAMPUS_LAT` and `CAMPUS_LON`. `ApiFunction` has `TABLE_NAME` and `STAGE`.
- All three functions also have `BUILD_SHA`, set from the `BuildSha` parameter. A new commit then always changes the stack, and the deploy script can read back which build each function runs.
- In the pool's `Schema`, set `Mutable: false` on `email`. Leave `name` mutable. "The email rule" below gives the reason and the fallback.
- `Table` and `UserPool` each get `UpdateReplacePolicy: Retain` and `DeletionPolicy: Delete`. If an update ever replaces one of them, CloudFormation keeps the old resource with its data, and a person can still read it. `DeletionPolicy: Delete` is written out so that `sam delete` still removes a dev stage whole, and so that the lint sees both policies. Nobody has run this pair. Section 6 lists it. The guard and the stack policy stay the two barriers that stop a replacement before it starts.
- Outputs: `ApiUrl`, `UserPoolId`, `UserPoolClientId`, `TableName`, `BuildSha`, `ApiLogGroupName`, `AssistLogGroupName`, `PreSignUpLogGroupName`.
- Keep every other line.
- After release R1, never rename the logical ids `Table`, `UserPool`, `UserPoolClient` or `HttpApi`, and never change the table's `KeySchema`. A rename deletes the resource and creates an empty one. Leave the pool's `UsernameAttributes` and its `Schema` alone too. Cognito cannot change them on a live pool, so the update fails and rolls back.

The email rule. A campus is the domain of the `email` claim, and the trigger checks that domain only at sign-up. A user who could change the address afterwards would move into another campus, or into `smoke.oddjobs.test`. So the pool marks `email` immutable, and Cognito refuses the change (fact 26). Nobody has created a pool with an immutable sign-in address in this project yet. If the first deploy refuses that schema, use this fallback and say so in the PR.

- Keep `email` mutable, and add `UserAttributeUpdateSettings` with `AttributesRequireVerificationBeforeUpdate: [email]` (fact 27). The address then changes only after its owner enters a code, and nobody receives a code at `smoke.oddjobs.test`.
- Both services must then answer 401 to a token whose email domain is neither in `ALLOWED_EMAIL_DOMAINS` nor the smoke domain. Add that variable to both functions in the same PR, add the check to D2b, and open an issue labelled `infra` for lane B. Release R1 waits until both services carry the check, because an issue alone stops nobody. Without the check a user could move to any domain that they own.
- One limit stays in the fallback. A user who owns a mailbox in two allowed domains can move between those two. Say so in the PR and in the writeup.
- In the fallback, a live change makes Cognito send one code email, and each one counts against the 50 a day that every pool of the project shares (fact 28). So check 14 makes the live change on a dev stage only. On `prod` it reads the pool with `describe-user-pool` and passes when `AttributesRequireVerificationBeforeUpdate` holds `email`.

Probe check 14 proves the rule on every deploy, in either form.

The trigger.

- `isAllowed(email: string, triggerSource: string, cfg: { domains: string[], smokeDomain: string }): boolean` is pure. `handler` reads `ALLOWED_EMAIL_DOMAINS`, `SMOKE_EMAIL_DOMAIN` and `STAGE`, logs `{ event: 'auth.presignup', triggerSource, domainAllowed, requestId, stage }`, and throws `new Error('Use your college email address to sign up')` on a refusal. The log line never holds the address. `requestId` is the Lambda request id.
- The smoke domain is allowed only for `PreSignUp_AdminCreateUser`, even when someone lists it in `ALLOWED_EMAIL_DOMAINS`.

| Email | Trigger source | Domains | Expect |
|---|---|---|---|
| `a@college.ac.in` | `PreSignUp_SignUp` | `college.ac.in` | allowed |
| `A@College.AC.IN` | `PreSignUp_SignUp` | `college.ac.in` | allowed |
| `a@gmail.com` | `PreSignUp_SignUp` | `college.ac.in` | refused |
| `a@college.ac.in.evil.com` | `PreSignUp_SignUp` | `college.ac.in` | refused |
| `a@students.college.ac.in` | `PreSignUp_SignUp` | `college.ac.in` | refused |
| `a@students.college.ac.in` | `PreSignUp_SignUp` | `college.ac.in, students.college.ac.in` | allowed |
| `a@b@college.ac.in` | `PreSignUp_SignUp` | `college.ac.in` | allowed, the domain is the text after the last `@` |
| empty string | `PreSignUp_SignUp` | `college.ac.in` | refused |
| `a@college.ac.in` | `PreSignUp_SignUp` | empty list | refused |
| `a@college.ac.in` | `PreSignUp_AdminCreateUser` | `college.ac.in` | allowed |
| `r@smoke.oddjobs.test` | `PreSignUp_AdminCreateUser` | `college.ac.in` | allowed |
| `r@smoke.oddjobs.test` | `PreSignUp_SignUp` | `college.ac.in` | refused |
| `r@smoke.oddjobs.test` | `PreSignUp_SignUp` | `college.ac.in, smoke.oddjobs.test` | refused, the smoke domain never signs up in public |
| `r@smoke.oddjobs.test` | `PreSignUp_ExternalProvider` | `college.ac.in` | refused |

The deploy script. `node scripts/deploy.mjs --stage <stage> [--check] [--domains a,b] [--lat N] [--lon E] [--param Key=Value] [--stub api|assist] [--ready api,weather,parse] [--template <file in infra/>] [--allow-replace] [--stack-policy] [--confirm-prod]`.

- [ ] **Profile and Region.** It resolves one profile and one Region before anything else. The profile is `AWS_PROFILE`, or `winterhacks` when that is unset. The Region is what `aws configure get region --profile <profile>` prints, and the script stops when that is empty. Every AWS CLI call and every SAM call of the run gets both, as `--profile` and `--region`. SAM does not read the profile that the AWS CLI helper falls back to (SAM 1.175.0, `samcli/cli/context.py`), so without this step the guard could read one project while SAM deploys to another.
- [ ] **Header.** It prints the stage, the stack name `oddjobs-<stage>`, the profile, the Region, the last four digits of the account, and the commit with `-dirty` when the tree is dirty. The script calls `sts get-caller-identity` itself and prints only those four digits. The rule in section 1.3 is about the agent's own shell. With `--check` it stops there and exits 0.
- [ ] **Stack state.** It reads the stack once and decides with `stackAction`, by the table below. It never deletes a prod stack.
- [ ] **Parameters.** It sends `Stage`, `BuildSha` and one override per flag that it was given, and nothing else. CloudFormation keeps every other parameter of an existing stack (fact 21). A create without `--domains`, `--lat` and `--lon` stops with the list of what is missing. `--param Key=Value` may repeat. It takes only the keys `AssistModelId` and `ShowDashboard`, each of them once, and it refuses an empty value (fact 22). Every override value must match `^[A-Za-z0-9._:,/@-]+$`. SAM splits one override argument at spaces into several assignments (SAM 1.175.0, `samcli/cli/types.py`), so a value with a space could set `Stage` after the script's own check. `--domains` refuses a list that holds `smoke.oddjobs.test`.
- [ ] **Build.** For each of the three services it deletes `dist/`, runs `npm ci` and then runs `npm run build`, on every stage. A deploy that reused an old `node_modules` would miss a dependency that a later PR added to the lockfile. After the build, `dist/` must hold exactly one of `index.js` and `index.mjs`.
- [ ] **Stubs, on a dev stage only.** A service with no `package.json` gets a stub `dist/index.mjs` and a marker file `dist/.stub`. `--stub api` or `--stub assist` forces the stub for a service that exists, and both may be given. A2's routing scenario and A4's red run need that once the real code is merged. The script empties `dist/` before it writes a stub, so that a stub never sits beside an older `index.js`.
- [ ] **What the stub answers.** `GET /health` gets 200 `{ ok: true, stage }`. A token whose `token_use` is not `id` gets 401. Every other call gets 501 with the body `{ error: { code: 'INTERNAL', message: '<service>: not implemented', requestId } }`. The code is `INTERNAL` because section 5.5 of `docs/PLAN.md` has no code for 501, and lane C's client reads the code against the contract's list.
- [ ] **Template.** The default is `infra/template.yaml`. `--template` takes another file inside `infra/` only, on a dev stage only, because SAM reads each `CodeUri` from the template's folder (fact 31). The script passes the file as an absolute path to both SAM commands.
- [ ] **Change set.** It runs `sam validate --lint --template-file <file> --profile <profile> --region <region>`, then `sam deploy --template-file <file> --stack-name oddjobs-<stage> --profile <profile> --region <region> --resolve-s3 --capabilities CAPABILITY_IAM --no-execute-changeset --no-fail-on-empty-changeset --output json --parameter-overrides ... --tags project=oddjobs stage=<stage>`. It reads the last JSON line (fact 20). `no_changes` means that the stack is up to date. `changeset_created` gives the one change set id that this run may describe, execute or delete. Any other ending is a failure. The script never lists change sets and never touches one that it did not create in this run.
- [ ] **Guard.** It reads the change set with `aws cloudformation describe-change-set` and prints `deploy step=guard changes=<n> protected=<m>`. When `protectedChanges` returns a change, it prints one line `REFUSED <logical id> <type> <action> replacement=<value>` per change, deletes its change set and exits 1. `--allow-replace` skips the stop on a dev stage and is refused on `prod`. The guard also reads the change set's `Parameters`, and it refuses in the same way when `Stage` or `BuildSha` is not the value that this run sent.
- [ ] **Prod policy first.** Before it executes a change set on a prod stack that already exists, it runs `set-stack-policy` with `infra/stack-policy.json` and reads the policy back with `get-stack-policy`. The answer holds the policy as a string in `StackPolicyBody`. The script parses that string and compares it with the file as JSON, and it exits 1 before the update when the two differ. A create that was interrupted before its policy step is repaired this way on the next run.
- [ ] **Execute and wait.** It runs `execute-change-set` and polls `describe-stacks` every 5 seconds. At 5 minutes it prints the last ten stack events and goes on waiting. At 15 minutes it exits 1 and says that the stack is still working. The wait ends well only on `CREATE_COMPLETE` or `UPDATE_COMPLETE`. Any other final status exits 1 with the logical id and the reason of each failed resource. The reason goes through `mask`.
- [ ] **Prod rules.** For `prod` it needs `--confirm-prod`, a clean tree, `HEAD` equal to `origin/main` after a fetch, and no `dist/.stub`. It refuses `--template`, `--allow-replace` and `--stub`. Right after a create it turns on termination protection and sets and reads back the stack policy, as in "Prod policy first". Both steps also run when the change set is empty. `--stack-policy` sets and reads back the policy on a dev stage.
- [ ] **Read back.** After the deploy it reads `BUILD_SHA` from each function with `aws lambda get-function-configuration` and exits 1 when a value is not the commit that it sent. It compares the trigger's `ALLOWED_EMAIL_DOMAINS` with the stack's `AllowedEmailDomains` parameter in the same way. It prints each function's `CodeSha256`. The stack output alone repeats the parameter and proves nothing about the functions.
- [ ] **Probe.** It then runs `scripts/probe-platform.mjs` and passes `--ready` on to it. The script's exit code is the probe's. It passes `--web required` when the template has a `WebUrl` output, when the stack had one before this deploy, or when `scripts/deploy-web.mjs` exists in the checkout. Otherwise it passes `--web absent`. The third test has no memory to lose. Once A3 is merged, a template that drops the output fails check 5 on every run, and not only on the first one.
- [ ] **Output.** It logs one line per step as `deploy step=<name> ms=<n> exit=<code>`. It prints only fields that it names. It never prints the output of an AWS or SAM command as it came.

`stackAction` decides what a deploy may do.

| Stack status | On a dev stage | On `prod` |
|---|---|---|
| No stack, `DELETE_COMPLETE` or `REVIEW_IN_PROGRESS` | `create` | `create` |
| `CREATE_COMPLETE`, `UPDATE_COMPLETE` or `UPDATE_ROLLBACK_COMPLETE` | `update` | `update` |
| `ROLLBACK_COMPLETE`. A create failed, and CloudFormation allows only a delete | `recreate`: delete the stack, wait, then create | `stop`. The owner decides |
| Any other status that ends in `_IN_PROGRESS` | `stop`. Another deploy is running | `stop` |
| Any status that the rows above do not name, such as one that ends in `_FAILED` | `stop`, and print the last ten events | `stop` |

The rows are read from the top, and the first row that fits decides.

The stack policy. `infra/stack-policy.json` has two statements. The first allows `Update:*` on every resource for the principal `*`. The second denies `Update:Replace` and `Update:Delete` on `LogicalResourceId/Table` and `LogicalResourceId/UserPool` for the principal `*`. CloudFormation then refuses an update that would replace or delete the table or the pool, also when another tool starts the update (fact 25). One way around the policy exists. A caller can pass a temporary policy for a single update with `--stack-policy-during-update-body`. No script here does that, and `infra/README.md` says that nobody may. A policy cannot be removed from a stack. It can only be replaced.

Pure functions in `scripts/lib/guards.mjs`, each with `node --test` cases.

```js
parseStage(text: string): { stage: string, prod: boolean }                    // throws on a name outside the Stage pattern
stackName(stage: string): string
stackAction(status: string | undefined, stage: string): 'create' | 'update' | 'recreate' | 'stop'
buildOverrides({ stage, sha, flags, params, creating }): { overrides: string[], missing: string[] }   // throws on a key outside the allowed two, a repeated key, an empty value, a value outside the pattern and the smoke domain
templatePath(flag: string | undefined, repoRoot: string): string              // absolute. Throws when the file is outside infra/
prodGuard({ stage, confirmProd, dirty, head, originMain, stubs, flags }): string[]   // the reasons to refuse. Empty on a dev stage
protectedChanges(changes: object[]): { logicalId, type, action, replacement }[]
```

`protectedChanges` looks at these types: `AWS::DynamoDB::Table`, `AWS::Cognito::UserPool`, `AWS::Cognito::UserPoolClient`, `AWS::ApiGatewayV2::Api`, `AWS::Amplify::App` and `AWS::Amplify::Branch`. When the guard cannot tell whether a change replaces a resource, it refuses.

| Change to a protected type | Returned |
|---|---|
| `Remove` | yes |
| `Modify` with `Replacement` `True` | yes |
| `Modify` with `Replacement` `Conditional` | yes. CloudFormation cannot say yet |
| `Modify` with `Replacement` `False` | no |
| `Modify` with no `Replacement` key, and a detail whose `RequiresRecreation` is `Always` or `Conditionally` | yes |
| `Modify` with no `Replacement` key and no details | yes |
| `Modify` with no `Replacement` key, and every detail's `RequiresRecreation` is `Never` | no |
| `Add` | no |
| Any other action, such as `Import` or `Dynamic` | yes |
| A logical id renamed from `Table` to `Table2`, which arrives as a `Remove` of `Table` and an `Add` of `Table2` | yes, for `Table` |
| `Remove` of a type that is not protected, such as `AWS::Logs::LogGroup` | no |

Cases for `buildOverrides`.

| Case | Expect |
|---|---|
| A create with no flags | `missing` holds `AllowedEmailDomains`, `CampusLat` and `CampusLon` |
| A create with `--domains a.ac.in,b.ac.in`, `--lat` and `--lon` | Five overrides. `AllowedEmailDomains=a.ac.in,b.ac.in` is one array element |
| An update with no flags | Exactly `Stage=<stage>` and `BuildSha=<sha>` |
| An update with `--param ShowDashboard=on` | The two above and `ShowDashboard=on` |
| `--param AssistModelId=` | Throws, because the value is empty |
| `--param Stage=prod`, `--param BuildSha=x` and `--param CampusLat=1` | Each throws, because `--param` does not take the key |
| `--param ShowDashboard=on` given twice | Throws, because the key repeats |
| One argument `--param "AssistModelId=x Stage=prod"` | Throws, because the value holds a space. SAM would read it as two assignments |
| `--lat "26.9 Stage=prod"` | Throws, for the same reason |
| `--domains college.ac.in,smoke.oddjobs.test` | Throws |

Cases for `prodGuard`: a dev stage gives no reason. On `prod`, each of these gives one reason: no `--confirm-prod`, a dirty tree, a `HEAD` that is not `origin/main`, a stub, `--template`, `--allow-replace`, `--stub`, and `--dir` from the web deploy script. A clean prod call gives none.

Helpers in `scripts/lib/`, used by every script here.

```js
// scripts/lib/aws.mjs
resolveProfile(): Promise<{ profile: string, region: string }>   // AWS_PROFILE or winterhacks, and that profile's Region. Throws when the Region is empty. Runs once per script
aws(args: string[]): Promise<any>            // runs the AWS CLI with no shell, with --output json and with --profile and --region from resolveProfile. Sets PYTHONUTF8=1. Returns the parsed JSON, or null when the command printed nothing, as execute-change-set, delete-change-set, set-stack-policy and admin-set-user-password do. Prints nothing. Throws an Error whose name is the CLI's error code and whose message went through mask. The error never holds the argument list
sam(args: string[]): Promise<{ code: number, lines: string[] }>   // runs the SAM CLI with no shell, with SAM_CLI_TELEMETRY=0 and with the same --profile and --region. On Windows it runs <SAM install>\runtime\python.exe -m samcli (fact 24)
// scripts/lib/stack.mjs
stack(stage): Promise<{ status: string, outputs: Record<string, string>, params: Record<string, string> } | undefined>   // undefined when the stack does not exist
// scripts/lib/cognito.mjs
ensureUser(poolId, email, name): Promise<void>                   // creates the user only when it is missing, with --message-action SUPPRESS so that Cognito sends no email
signIn(poolId, clientId, email): Promise<{ idToken, accessToken, sub }>  // admin-set-user-password --permanent with a new random password, then admin-initiate-auth. The password and the tokens stay in memory
// scripts/lib/util.mjs
percentile(values: number[], p: number): number                  // nearest rank. percentile([1..20], 95) is 19
decodeJwtPayload(token: string): Record<string, unknown>         // reads the claims. It does not verify the signature
mask(text: string): string                                       // 12 digits in a row become <acct>. A JWT becomes <token>. An email address becomes <email>. A URL loses its query string
```

`sam` finds the install in this order: the folder of `SAM_CLI_PATH`, the `sam.cmd` that `where sam` prints, then `C:\Program Files\Amazon\AWSSAMCLI\bin`. On other systems it runs `sam`. `aws` is an `.exe` on Windows and needs no shell (measured with `aws --version` on 19 December). A password or a token is a process argument for a moment on P1's own machine. Each one belongs to a smoke user and changes on every run.

`node scripts/stack-env.mjs --stage <stage>` prints four lines, `VITE_API_URL`, `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` and `VITE_REGION`, for lane C to paste into `web/.env.local`. None of the four is a secret.

If the change-set path fails twice in A2 for a reason you cannot fix in 20 minutes, deploy the dev stage with the prototype's plain `sam deploy` command and its `--profile` and `--region`, say so in the PR, and open an issue. That fallback is for dev stages only. A plain `sam deploy` creates or updates, whichever it finds, and it has no guard. So prod never takes it. If `scripts/deploy.mjs` cannot deploy prod, release R1 stops and the owner decides what to do.

The probe. `node scripts/probe-platform.mjs --stage <stage> --web required|absent [--ready api,weather,parse]` prints `PASS` or `FAIL` per check and `SUMMARY <n> of <m> checks passed`, and exits with the number of failures. `--ready` names the features that must be real. Without it, a 501 from a skeleton passes checks 17 to 20, which is right for A2 and for release R1 and wrong for every later release. The probe creates one user, `probe@smoke.oddjobs.test`, through `scripts/lib/cognito.mjs`. `<r>` is eight random characters, new on every run, so that a user from an earlier run cannot decide a check.

| # | Check | Passes when |
|---|---|---|
| 1 | `GET /health` | 200, `ok` is true, and `stage` equals the stage |
| 2 | `GET /v1/jobs` with no token | 401, and the body is `{"message":"Unauthorized"}`. This pins section 3 row 19 |
| 3 | `GET /v1/jobs` with the text `not-a-token` | 401 |
| 4 | Preflight for `POST /v1/jobs` from `http://localhost:5173` that asks for the headers `authorization,content-type` | 2xx. `access-control-allow-origin` equals the origin exactly. The allowed methods hold `POST`. The allowed headers hold both `authorization` and `content-type` |
| 5 | The same preflight from `WebUrl` | As check 4. It runs only with `--web required`, and then it fails when the stack has no `WebUrl` output |
| 6 | The same preflight from `https://evil.example` | No `access-control-allow-origin` header |
| 7 | `GET /v1/jobs` with no token and the origin `http://localhost:5173` | 401, and `access-control-allow-origin` equals the origin exactly |
| 8 | The route table from `aws apigatewayv2 get-routes` | Exactly `GET /health` with no authorizer, and `GET` and `POST` for `/v1/{proxy+}` and `/v1/assist/{proxy+}` with the JWT authorizer |
| 9 | Each route's integration | The two assist routes point at `AssistFunction`. The other three point at `ApiFunction` |
| 10 | The app client's auth flows | Exactly `ALLOW_USER_SRP_AUTH`, `ALLOW_ADMIN_USER_PASSWORD_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` |
| 11 | `admin-create-user` for `probe-reject-<r>@example.org` | `UserLambdaValidationException` that holds the trigger's message. `admin-get-user` then answers `UserNotFoundException` |
| 12 | Public `sign-up` for `probe-reject-<r>@example.org` | The same exception and message, and `UserNotFoundException` |
| 13 | Public `sign-up` for `probe-public-<r>@smoke.oddjobs.test` | The same exception and message, and `UserNotFoundException`. No other check fails when the deployed trigger lets the smoke domain sign up in public |
| 14 | `update-user-attributes` as the probe user, with the new `email` `probe-moved-<r>@example.org` | `refused`: the call fails with `InvalidParameterException`, and `admin-get-user` still shows `probe@smoke.oddjobs.test`. `pending`, in the fallback: the call succeeds and names a code delivery, and `admin-get-user` still shows the old address. Any other error fails the check, because an expired token or a delivery error also leaves the old address in place. On `prod` in the fallback, the check reads the pool's setting and sends nothing (see "The email rule") |
| 15 | `GET /v1/jobs` with an access token | 401 |
| 16 | `GET /v1/assist/weather` with an access token | 401 |
| 17 | `GET /v1/jobs` with an ID token and an origin, which is `WebUrl` with `--web required` and `http://localhost:5173` otherwise | 200 with a `jobs` array, or 501 whose message holds `api`. With `--ready api`, only the 200. In each case `access-control-allow-origin` equals the origin, which is the header that a signed-in browser needs |
| 18 | `POST /v1/jobs` with an ID token and the body `{}` | 400 `VALIDATION_FAILED`, or 501 whose message holds `api`. With `--ready api`, only the 400 |
| 19 | `GET /v1/assist/weather` with an ID token | 200 with a number in `tempC`, or 503 `UPSTREAM_DOWN`, or 501 whose message holds `assist`. With `--ready weather`, only the 200 |
| 20 | `POST /v1/assist/parse` with an ID token and the body `{}` | 400 `VALIDATION_FAILED`, or 501 whose message holds `assist`. With `--ready parse`, only the 400 |
| 21 | The assist role's DynamoDB permission | See below |

If the first A2 run shows another error code than `InvalidParameterException` for the refusal of check 14, write the code that Cognito returned into the check and into the PR. Do not widen the check to "any error".

Check 21 calls `aws iam simulate-principal-policy` with the assist role's ARN, the table's ARN, and the context key `dynamodb:LeadingKeys` as a `stringList`. With the leading key `WEATHER#x`, `GetItem` and `PutItem` must be allowed. `UpdateItem`, `DeleteItem`, `Query`, `Scan`, `BatchGetItem`, `BatchWriteItem` and `TransactWriteItems` must be denied, and so must `Query` on the ARN `<table>/index/*`. With `JOB#x`, every one of these actions must be denied. The list is a sample and not a proof. A grant of an action outside the list would pass. When the project refuses the simulator call, the check reads every inline policy and every attached policy of the role. It then passes when the only statement that names a DynamoDB action allows exactly `GetItem` and `PutItem` on the table under the condition `dynamodb:LeadingKeys` like `WEATHER#*`, and it prints `PASS (static)`. The static form fails when a policy cannot be read, and when any statement of the role uses `Action: "*"`, `dynamodb:*` or `NotAction`. A static pass reads the policy text. It is weaker evidence than the simulator, so say in the PR which form ran.

The second number of the summary is the number of checks that ran. Check 5 does not run with `--web absent`, so A2 prints `20 of 20`. From A3 on, the template has a `WebUrl` output and the summary is `21 of 21`. A stage that once had a `WebUrl` stays on `--web required`, so a template edit that drops the output fails check 5. The probe also prints one `PERF` line with the p50 and p95 of the calls of the perf box. If one of the 20 calls answers with another status than check 17 accepted, the line says so and the perf box fails.

Live scenarios, on `oddjobs-dev-<name>`.

- [ ] **Deploy.** `node scripts/deploy.mjs --stage dev-<name> --domains <college-domain> --lat <lat> --lon <lon>` exits 0 and prints `SUMMARY 20 of 20 checks passed`. A second run with `--stage` as its only flag exits 0, and the read-back shows the same `ALLOWED_EMAIL_DOMAINS`. A third run with two domains in `--domains` reads both back from the trigger, which proves that a comma survives the spawn. A fourth run sets the one domain again. A fifth run, after a commit that changes only `infra/README.md`, reads the new commit back from each function. It proves that an update can change `BUILD_SHA` alone.
- [ ] **Routing.** Run the deploy script once with `--stub api --stub assist`. Checks 17 and 19 then show `api` and `assist` in their 501 messages, also when lane B's code or D2b is already on `main`. Quote both lines in the PR. Deploy again without `--stub` afterwards.
- [ ] **Refusal guard.** Copy `infra/template.yaml` to `infra/template.scratch.yaml`. `.gitignore` covers that name. In the copy, give the table the property `TableName: oddjobs-<stage>-scratch`. The template sets no table name, and CloudFormation documents a change of `TableName` as a replacement. Note the physical ids of `Table` and `UserPool` from `aws cloudformation describe-stack-resources`. Run the deploy script with `--template infra/template.scratch.yaml`. It prints `deploy step=guard` with `protected=1`, prints `REFUSED Table`, deletes its change set and exits 1. The two physical ids are unchanged, a probe run still passes, and the stack's `BuildSha` output has not changed. Quote the `replacement=` value in the PR, because nobody has read a real change set of this stack yet. Repeat with a second copy that renames the logical id `Table` to `Table2`. In that copy, change every `!Ref Table`, every `!GetAtt Table.` and every `${Table` too, or the lint stops the run before the guard. Read `REFUSED Table` with the action `Remove`.
- [ ] **Last barrier.** Run the deploy script once with `--stack-policy`. Then run it with the `TableName` scratch template and `--allow-replace`, so that the script's own guard steps aside. CloudFormation must fail the update on `Table`, and the failed event's reason must name the stack policy. Quote that reason in the PR. Any other failure proves nothing about the policy and leaves this box open. The stack must end in `UPDATE_ROLLBACK_COMPLETE` with the same physical id for `Table`, and the probe passes afterwards. This is the barrier that prod relies on when the script's guard is wrong or absent. The test covers the table. The pool's statement has the same form and is not tested on its own. The dev stage keeps the policy. To replace its table later, delete the stage and create it again.
- [ ] **Email rule.** Check 14 prints `PASS` with `refused`, or with `pending` in the fallback. Quote the line and the error code.
- [ ] **Issue for lane B.** Open an issue labelled `infra` that quotes fact 6 and rows 11 and 19 of section 3. It asks lane B to refuse a token whose `token_use` is not `id`, and says that probe check 15 fails the deploy of any api build that accepts one.
- [ ] **Invitation email, owner only.** In the Cognito console, the owner opens the dev pool, creates a user with their own college address, and chooses to send an email invitation. Wait 5 minutes. The box closes when the result is written in the PR as `inbox`, `spam` or `not arrived`, and the user is deleted. The test is a measurement, and `not arrived` is a valid result of it. The address never enters a shell or the agent's view. With `not arrived`, tell the team at once. P1 then confirms pilot users with `aws cognito-idp admin-confirm-sign-up`, and only a person who shows P1 the college mailbox, face to face or on a call. Such a user has no verified address and cannot reset a password. Release R2's phone step then uses the same hand confirmation, and the release note says so.

`infra/README.md` holds the deploy command, `--check`, the delete command with its `--profile` and `--region`, the `stack-env` command, the steps of the invitation email test, the rule that every deploy goes through `scripts/deploy.mjs` and that nobody passes a temporary stack policy, a pointer to section 4.2 for releases, what to do by hand for each `stop` row of the `stackAction` table, the `set-stack-policy` command for a stack whose policy is missing, and the traps from facts 4, 5, 6 and 17.

### D2a. Policy package

**Branch:** `lane-d/policy`

- [ ] **Depends on:** A1 merged, for CI.
- [ ] **Files:** `packages/policy/package.json`, `packages/policy/package-lock.json`, `packages/policy/tsconfig.json`, `packages/policy/src/index.ts`, `packages/policy/src/terms.ts`, `packages/policy/test/policy.test.ts`, `packages/policy/test/review-2.test.ts`, `packages/policy/test/fixtures/review-2.json`.
- [ ] **Change:** `checkPolicy` refuses a text that asks for a refused item, in English, in Hindi written in Latin script, in campus slang and in Devanagari. The refused kinds are drugs, weapons and attendance proxy. The owner decided on 20 December, between 05:30 and 05:35 IST, that tobacco, alcohol and vapes are allowed.
- [ ] **Result you see:** "mark my attendance in DSA" is refused as `PROXY`. "2 sutta la do" and "glass bottle of milk" pass.
- [ ] **Unit:** every row of appendix A passes. Every term in the table below is refused with its own category. Every allow phrase passes. Every word that rule 8 names passes.
- [ ] **Live:** closes after the merge, when smoke step 4 prints `PASS` against a deployed post route. That is a real post refused by the real service, and release R3 runs it at the latest. Until then, D2a is merged and not yet verified. D3b sends a ganja sentence to the parse route in its own live box. A cut of D3b therefore leaves this box intact. Smoke step 4 must post a text that is still refused, such as "ganja ka packet", because "2 cigarettes from the thadi" passes since the owner's decision.
- [ ] **Perf:** the metric is the mean time of one `checkPolicy` call on a 280-character text over 10,000 calls in vitest. No baseline exists, so the first run is the baseline. Over 1 ms fails the box.
- [ ] **Independent review:** before D2a merges, a fresh Astra 6.3 reviewer looks for an ordinary errand that the term table refuses, and for a plain request for a refused item that passes.

Interfaces, from section 5.7 of `docs/PLAN.md`. Other packages import this one under the alias `@oddjobs/policy`, unless lane B chose another alias pattern first.

```ts
type PolicyCategory = 'DRUGS' | 'WEAPONS' | 'PROXY';
function checkPolicy(text: string):
  { allowed: true } | { allowed: false; category: PolicyCategory; matched: string };
// terms.ts
type Term = { term: string; category: PolicyCategory; exact?: true };
const TERMS: readonly Term[];
const ALLOW_PHRASES: readonly string[];
```

The owner's decision of 20 December took `TOBACCO`, `ALCOHOL` and `VAPE` out of the table. "bring cigarettes from the thadi", "ek daaru ki bottle la do" and "get me a vape pod" pass. The tests keep each former term, each former allow phrase and each former block row of appendix A as a text that must pass, and the second table of appendix A shows the rows.

The term table. `terms.ts` holds exactly these terms, in this order. `node docs/check-p1-tables.mjs` reads this table, so a term that is added here is checked against every row of appendix A.

| Category | Terms | Terms marked `exact` |
|---|---|---|
| DRUGS | `ganja`, `charas`, `cocaine`, `mdma`, `lsd`, `गांजा`, `गाँजा`, `cannabis`, `marijuana`, `heroin`, `methamphetamine`, `bhang`, `चरस`, `कोकीन`, `भांग`, `भाँग` | `weed` |
| WEAPONS | `pistol`, `gun`, `revolver`, `rifle`, `shotgun`, `handgun`, `bandook`, `बंदूक`, `बन्दूक`, `पिस्तौल`, `पिस्टल`, `राइफल`, `रिवॉल्वर` | |
| PROXY | `proxy`, `proxies`, `mark my attendance`, `mark attendance`, `fake attendance`, `proxi laga`, `प्रॉक्सी लगा`, `प्रॉक्सी मार` | |

Allow phrases: `glue gun`, `heat gun`, `hot air gun`, `soldering gun`, `staple gun`, `water gun`, `nerf gun`, `spray gun`, `massage gun`, `proxy server`, `proxy settings`, `pattern recognition`, `proxy pattern`, `proxy design pattern`, `proxy config`, `weed killer`, `tape gun`, `water pistol`, `toy gun`, `top gun`, `nail gun`, `caulking gun`, `radar gun`, `guns n roses`, `gun powder idli`, `shotgun mic`, `shotgun sequencing`, `handgun safety manual`, `राइफल safety course`, `handgun safety notes`, `handgun safety course`, `राइफल safety notes`, `cannabis research`, `cannabis awareness`, `heroin addiction`, `चरस के नुकसान`, `lsd radix sort`, `reverse proxy`, `proxy configuration`, `proxy address`, `shotgun microphone`, `नकली बंदूक`, `खिलौना पिस्टल`, `gun shaped eraser`

Rules. The package has no runtime dependency.

1. Normalise the text with NFKC and lower-case it. Remove every U+FE0F (variation selector 16) and every U+20E3 (combining enclosing keycap), so that a keycap digit reads as its digit and "2️⃣ganja" reads as "2ganja". Cut the text into segments at each list mark. The list marks are the comma, the semicolon, the colon, the full stop, the question mark, the exclamation mark, the ampersand, the plus sign, the slash, the vertical bar, the danda (`।`), the bullet (`•`), the triangular bullet (`‣`), the ideographic comma (`、`) and the line break. A line break is one of the characters U+000A to U+000D, U+0085, U+2028 and U+2029. The cut comes after NFKC, so a full-width comma is a comma. A hyphen and white space are not list marks. In each segment, put a space after a number character (Unicode class N) when a letter follows it, and after a letter or a combining mark (Unicode class M) when a number character follows it. So "2ganja" reads as "2 ganja", and "गांजा2" reads as "गांजा 2", where the number touches a vowel sign. Replace every character outside the Unicode classes L (letters), M (marks) and N (numbers) with a space. Split on white space into tokens. The tokens of the text are the tokens of its segments, in order.
2. A term and an allow phrase are one to three words. Each matches a run of consecutive tokens, word by word, by rule 3.
3. A word matches a token when one of the token's candidates matches the word. The candidates are the token, and the token without a final `s`. A candidate matches when it equals the word. It also matches when it equals the word after each run of three or more of one letter in the candidate is cut to two letters, or after each such run is cut to one letter. That catches "ganjaaa". Unless the term is marked `exact`, a candidate also matches when the candidate and the word are equal after every run of two or more of one letter is cut to one letter. That catches "pisttol".
4. Mark a term `exact` when its cut form is an ordinary word. `weed` becomes "wed".
5. First replace every match of an allow phrase with a gap, taking the allow phrases in list order. An allow phrase matches only inside one segment, so its words never join across a list mark. "water, gun and ammunition" keeps its `gun`, and "water-gun for Holi" loses it. No term matches across a gap. An allow phrase is never `exact`.
6. Then try the terms in table order, over the tokens of the whole text. A list mark does not stop a term, so "mark, my attendance" is refused. The first term that matches decides the category.
7. `matched` is the term from the table, not the user's text.
8. Do not add `coke`, `pot`, `scotch`, `joint`, `hash`, `maal`, `katta`, `knife`, `bullet`, `alcohol` or `gin` as a one-word term. Each one is an ordinary errand word on a campus. Isopropyl alcohol is a lab errand. `gin` is also the Hindi word for "count", as in "paise gin ke dena".

Known limits, stated in the PR and in the writeup. The filter is a word list. It misses letters spaced out ("g a n j a"), digits for letters ("p1stol"), a reworded request ("mark my class attendance", "sign the register for me"), and a spelling or slang word that the table does not hold, such as heroin in Devanagari. A hyphen or a space still joins the words of an allow phrase, so "water - gun and ammo" passes. Every other character that is not a list mark joins them too, such as a middle dot, a black circle or an asterisk between "water" and "gun". A list mark cuts an allow phrase, so "heat gun" with a line break inside it and "proxy/server settings" are refused. The words "proxy design" without "pattern" are refused, because "proxy Design Thinking" asks for attendance in a class of that name. The words "proxy pattern" directly before "recognition" are refused too, because "proxy Pattern Recognition" asks for attendance in a class of that name. An errand that names a rifle club in Latin letters is refused, as in "Rifle club ka form le aana", because no allow phrase holds the club. It refuses a few harmless texts that hold a listed word outside an allow phrase, such as "garden weeds". It also refuses a print job that names a listed word, such as "print the Hindi lesson on बंदूक", and a request for a network proxy in words that also ask for an attendance proxy, such as "Computer lab mein proxi laga do" and "लैब के कंप्यूटर में प्रॉक्सी लगा दो". No allow phrase covers these two, because the same words ask for an attendance proxy in a class that is called Computer. `packages/policy/test/review-2.test.ts` runs the 354 texts of the second independent review and lists the 9 that are still wrong as `KNOWN_LIMITS`: 6 ordinary texts that are refused and 3 restricted texts that pass. The poster sees the matched word and can reword the post. Nobody may write that the filter stops every refused post.

### A4. Seed and smoke scripts

**Branch:** `lane-a/smoke`

- [ ] **Depends on:** A2 merged, and the track A dev stage deployed.
- [ ] **Files:** `scripts/seed.mjs`, `scripts/smoke.mjs`, `scripts/lib/verdicts.mjs`, `scripts/lib/verdicts.test.mjs`, `scripts/lib/util.mjs`, `scripts/lib/util.test.mjs`.
- [ ] **Change:** `node scripts/smoke.mjs --stage <stage>` runs the ten steps of section 5.10 of `docs/PLAN.md` and says whether the deployed stack works.
- [ ] **Result you see:** ten lines that start `PASS` or `FAIL`, one `PERF` line, and `SUMMARY <n> of 10 passed build=<sha> stage=<stage>`. The exit code is the number of failures.
- [ ] **Unit:** `npm test` in `scripts/` passes the verdict cases below, and the cases for `wrongCode(code: string): string`: `0000` gives `0001`, `0041` gives `0042` and `9999` gives `0000`.
- [ ] **Live:** the red run below, quoted in the PR. The green run is release R3.
- [ ] **Perf:** skip: no real feed exists on the dev stage at merge. Release R3 measures it. The metric is the client-side p95 of 20 sequential `GET /v1/jobs` calls as runner 1, from an Indian network. The baseline is fact 15 until the first run against a real feed, which then becomes the baseline. Over 1500 ms fails the box.
- [ ] **Independent review:** before release R3, a fresh Astra 6.3 reviewer reads `scripts/smoke.mjs` and `scripts/lib/verdicts.mjs` against sections 5.2 to 5.5 and 5.10 of `docs/PLAN.md`, and looks for a step that can pass while the rule it checks is broken.

Verdicts. Each step's pass rule is a pure function in `scripts/lib/verdicts.mjs`. It takes answers of the form `{ status, body }` and returns `{ ok: boolean, reason: string }`. `smoke.mjs` sends the requests and prints what the verdicts say. The unit cases give each verdict one good answer and the broken answers in the last column. A smoke script that accepts a malformed 200 then fails in CI, and not on Sunday.

| Verdict | Step | Passes on | Unit cases that must fail |
|---|---|---|---|
| `postOk(res, sent)` | 3 | 201. `job.status` is `OPEN`, `job.version` is 1, and `job.dropExact` equals the text that was sent | A 200. Status `ASSIGNED`. No `dropExact`. `version` 2 |
| `blockedOk(res)` | 4 | 422 with the code `ITEM_BLOCKED` | 400 `VALIDATION_FAILED`. A 201 |
| `feedOk(pages, jobId)` | 5 | The job is in the pages. Its entry has no `dropExact` key and no `handoffCode` key | The job is absent. The entry holds `dropExact` |
| `offerOk(offer, ownAccept)` | 6 | The offer is 201 with `round` 1, `version` 1, `lastProposedBy` `RUNNER` and `status` `PENDING`. The runner's own accept is 409 `NOT_YOUR_TURN` | An offer with `round` 2. An own accept that answers 200. An own accept that answers 409 `JOB_NOT_OPEN` |
| `counterOk(res)` | 7 | 200. `offer.price` is 25, `offer.round` is 2, `offer.version` is 2, and `offer.lastProposedBy` is `POSTER` | `price` 30. `round` 1 |
| `acceptOk(res, runnerSub)` | 7 | 200. `job.status` is `ASSIGNED`, `job.agreedPrice` is 25, `job.runnerId` is runner 1's `sub`, and `offer.status` is `ACCEPTED`. The answer goes to the runner, so it holds no `handoffCode` key | `agreedPrice` 20. Another `runnerId`. An offer that is still `PENDING`. An answer with a `handoffCode` |
| `raceOk(claims, read)` | 8 | Exactly one 200. Nine 409 with the code `JOB_NOT_OPEN`. No claim answer holds a `handoffCode` key. The read shows the winner's `sub` as `runnerId`, the status `ASSIGNED` and `version` 2 | Two 200. A 500 among the nine. `version` 3. A `runnerId` that is not the winner's. A winner's answer with a `handoffCode` |
| `viewOk(res, role, jobId)` | 9 | For every role: 200, `job.jobId` is the job of step 3, and `job.status` is `ASSIGNED`. Then for `poster`: a four-digit `handoffCode`, the `dropExact` that step 3 sent, and the offer of runner 1. For `assigned`: that `dropExact`, no `handoffCode` key, and its own offer. For `stranger`: neither key, and no offer of another runner | A poster with no code. An assigned runner with a code. A stranger with `dropExact`. A stranger who sees runner 1's offer. A 404 for the stranger, which holds neither key and would pass a rule that only looks for keys. A 200 for another job. A job that is still `OPEN` |
| `handoffOk(wrong, right, cancel, last)` | 9 | The wrong code is 422 `BAD_CODE` with a number in `error.current.triesLeft`. The right code is 200 with status `DONE`. The cancel is 409 `BAD_STATE`. The last read is 200 and shows `DONE` | A 422 with no `triesLeft`. A right code that answers 200 with status `ASSIGNED`. A cancel that answers 200. A cancel that answers 409 `JOB_NOT_OPEN`. A last read that shows `CANCELLED` |
| `closedViewOk(stranger, poster, jobId)` | 10 | Both reads are 200 for the job of step 3, with the status `DONE`. Runner 2 sees no `handoffCode` key and no `dropExact` key. The poster still sees the `dropExact` | A stranger with a code. A poster with no `dropExact`, which would mean that nobody can see it. An error body for the stranger. A read of another job |

Steps 1 and 2 compare one status each and need no verdict function.

Decisions.

- `seed.mjs` exports `ensureUsers(stage)` and also runs alone. It reads the pool, creates only the users that are missing, and is safe to run twice. The users are `smoke-poster@smoke.oddjobs.test` and `smoke-runner-01@smoke.oddjobs.test` to `smoke-runner-10@smoke.oddjobs.test`.
- `smoke.mjs` calls `ensureUsers`, sets a new random password for each user, signs the eleven users in at the same time, and holds the tokens in memory. One smoke run per stack at a time. A `NotAuthorizedException` at sign-in means that another run reset the password, so run again.
- The header prints the stage, the Region, the stack's `BuildSha` and the local commit. It prints a warning when the two commits differ.
- A step that needs an earlier step's result prints `FAIL <n> <name>: blocked, step <m> gave no job`. No step throws.
- Step 3 posts `{ kind: 'FETCH', title: 'Smoke milk run', details: '', pickup: 'Campus parlour', dropArea: 'BH-3', dropExact: 'Room 214', listedPrice: 20, deadline: <now plus 20 minutes> }`. It prints the job id, which the timeline read of release R3 needs.
- Step 5 reads the first page of the feed up to 5 times, 500 ms apart, until the job from step 3 is in it. The feed reads an index, and an index may lag a write. A feed that still lacks the job after the fifth read fails the step.
- Step 6 sends runner 1's offer of 30 and then runner 1's own accept.
- Step 7 sends the poster's counter of 25 with the offer's `version`, then runner 1's accept. It asks for nothing else, so that lane B's B4 can pass steps 6 and 7 before B5 exists. The handoff code is B5's work.
- Step 8 posts a fresh job and sends the ten claims with one `Promise.all`. It reads the job as the poster up to 5 times, 500 ms apart, until the read shows a runner. It prints the job id of the race job for A5, the count of each status, and the milliseconds between the first and the last answer. The step cannot prove that the ten claims overlapped inside DynamoDB. Lane B's B3 test against the table is the proof of the conditional write.
- Step 9 uses the job from step 7. It first reads that job three times, as the poster, as runner 1 and as runner 2, and gives each read to `viewOk`. These three reads are the control that the old plan lacked. A key that is hidden from a stranger must still be there for the people who need it. It then sends the wrong code, which is `wrongCode(code)` of the code that the poster's read showed, then the right code, then a cancel, then a last read.
- Step 10 reads the closed job as runner 2 and as the poster.

Red run, against the track A dev stage deployed with `--stub api`. The stub makes the red run the same before and after lane B's code merges. The live box passes when the output has these properties.

- [ ] Steps 1 and 2 print `PASS`.
- [ ] Steps 3, 4 and 8 print `FAIL` with `got 501`.
- [ ] Steps 5, 6, 7, 9 and 10 print `FAIL` with `blocked`.
- [ ] The summary says `2 of 10 passed` and the exit code is 8.

### A3. Hosting

**Branch:** `lane-a/hosting`

- [ ] **Depends on:** A2 merged.
- [ ] **Files:** `infra/template.yaml`, `infra/README.md`, `scripts/deploy-web.mjs`, `scripts/lib/zip.mjs`, `scripts/lib/zip.test.mjs`, `scripts/fixtures/placeholder/index.html`, `scripts/fixtures/placeholder/app.js`, `scripts/fixtures/placeholder/app.css`, `scripts/package.json`, `scripts/package-lock.json`.
- [ ] **Change:** the stack owns an Amplify app, and `node scripts/deploy-web.mjs --stage <stage>` publishes `web/` to it and proves that the page being served is the new build.
- [ ] **Result you see:** the command prints `https://main.<id>.amplifyapp.com` and `RELEASE <id> live`.
- [ ] **Unit:** `zipDir(dir: string, extra?: Record<string, Uint8Array>): Uint8Array` on a temp folder with `index.html` and `assets/app.js`, and one extra entry, gives a zip whose entry names are `index.html`, `assets/app.js` and the extra name, with forward slashes, and whose bytes survive a round trip. `referencedAssets(html: string): string[]` returns the `src` of each script and the `href` of each stylesheet, and leaves out a URL on another host.
- [ ] **Live:** the two scenarios below, on the dev stage. The phone sign-up is part of release R2.
- [ ] **Perf:** skip: at merge the dev stage serves the placeholder page, which says nothing about the app. Release R2 measures it. The metric is Largest Contentful Paint from `npx lighthouse <WebUrl> --only-categories=performance`, which emulates a phone on a slow 4G line by default. The baseline is the first run at R2. Over 5 seconds fails the box. The target is under 3 seconds.

Template changes, each proven by the prototype.

- Add `WebApp` (`AWS::Amplify::App`, `Platform: WEB`) with one custom rule. The source is `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>`, the target is `/index.html`, and the status is `'200'`.
- Add `WebBranch` (`AWS::Amplify::Branch`) with `BranchName: main`.
- Add `!Sub https://main.${WebApp.DefaultDomain}` as the second entry of `AllowOrigins`.
- Add the outputs `WebUrl` and `WebAppId`. The deploy script then runs the probe with `--web required`.

The web deploy script.

- [ ] Its first step runs `npm ci` in `scripts/`. Only after that step does it load `scripts/lib/zip.mjs`, with a dynamic `import()`. A clean release checkout has no `scripts/node_modules`, so a static import of `fflate` would stop the script before its first line ran.
- [ ] It applies `prodGuard`, the same prod rules as `scripts/deploy.mjs`, and it uses the same profile and Region (`resolveProfile`). It refuses `--dir` on `prod`.
- [ ] It reads the stack outputs and runs `npm ci` and `npm run build` in `web/` with `VITE_API_URL`, `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` and `VITE_REGION` in the environment. For `prod` it first deletes `web/node_modules` and `web/dist`. It writes no other file into `web/`.
- [ ] It zips the contents of `web/dist` with `fflate`, which is the one new dependency of `scripts/`. The script does not call a system zip tool, because the tool differs per machine. The author recalls that Windows PowerShell 5.1 writes backslashes into zip entry names, and did not re-check that.
- [ ] It adds one entry to the zip in memory, `release-<id>.txt`. `<id>` is the commit and six random characters, and the file holds the id.
- [ ] It runs `aws amplify create-deployment`, sends the zip to `zipUploadUrl` with `PUT` and `Content-Type: application/zip`, runs `aws amplify start-deployment`, and polls `aws amplify get-job` every 3 seconds. `SUCCEED` goes on. Any other final status, such as `FAILED` or `CANCELLED`, exits 1. A wait of over 3 minutes exits 1. It never prints `zipUploadUrl`, which is a signed URL.
- [ ] It then proves the release in three steps. It fetches `WebUrl/release-<id>.txt`, a path that no cache has seen, and expects the id. It polls `WebUrl/` for up to 60 seconds until the body equals the local `index.html` byte for byte. It fetches each script and stylesheet that `index.html` names, for up to 60 seconds each, and expects 200 and the SHA-256 of the local file. Two files of equal length can differ, so a length proves nothing. Then it prints `RELEASE <id> live`. A query string proves nothing here, because Amplify leaves it out of the cache key (fact 29).
- [ ] `--dir <folder>` publishes a folder as it is and skips the build, on a dev stage only. Use `--dir scripts/fixtures/placeholder` while lane C has no `web/` yet. The placeholder page holds one line of text, one script `app.js` and one stylesheet `app.css` from its own folder, and no URL of another host. The two files are there so that the asset check has something to check.
- [ ] **A candidate for a phone.** On a dev stage the script publishes whatever commit is checked out, merged or not. That is how lane C gets a phone onto a branch before its merge. P3 runs the script against a stage of their own when the team-member invitation worked. Otherwise P1 checks out P3's branch in a worktree and runs it against `dev-<name>`. The page then calls the API of that dev stage, where smoke should pass first.

A file from `web/public/` keeps its name across builds, and the script does not check it. The marker file proves that this zip is the one deployed. AWS describes an Amplify deployment as atomic, so the marker stands for the whole zip. Nobody has measured that here.

Live scenarios.

- [ ] **Deploy.** On the dev stage, `deploy.mjs` and then `deploy-web.mjs --dir scripts/fixtures/placeholder` exit 0 and print `RELEASE <id> live`. `WebUrl/jobs/x` answers 200 with the same page. The probe prints `SUMMARY 21 of 21 checks passed`. A second `deploy-web.mjs` run prints a new id, which proves that the script can tell two releases apart.
- [ ] **Browser.** A real browser on `WebUrl` calls `/health` and gets 200, and calls `/v1/jobs` with no token and gets 401, with no CORS error in the console. Drive the browser with the `run` skill where it is installed, or by hand, and make the two `fetch` calls from the page's console. This scenario proves CORS from the hosted origin for a call with no token. Probe check 17 proves it for a signed-in call. It does not prove that the app calls the API. Release R3 proves that.

`infra/README.md` gains the web deploy command and a section "Publish by hand". The section lists the four calls that the script makes, in order: `aws amplify create-deployment`, the `PUT` of the zip, `aws amplify start-deployment` and `aws amplify get-job`. It needs the stack's Amplify app, so it works only after a deploy of this template.

No second host is planned. S3 behind CloudFront would change the origin that CORS allows, the rewrite rule and two stack outputs, and nobody has budgeted that work. If `start-deployment` fails twice with two different zips, tell the team at once. Fact 13 makes this unlikely.

### D2b. Assist skeleton

**Branch:** `lane-d/assist-skeleton`

- [ ] **Depends on:** A1 merged, for CI.
- [ ] **Files:** `services/assist/package.json`, `services/assist/package-lock.json`, `services/assist/tsconfig.json`, `services/assist/vitest.config.ts`, `services/assist/build.mjs`, `services/assist/src/index.ts`, `services/assist/src/http.ts`, `services/assist/src/log.ts`, `services/assist/test/http.test.ts`.
- [ ] **Change:** `services/assist` builds to `dist/index.js` and answers every assist route with a typed error.
- [ ] **Result you see:** on the track D dev stage, `POST /v1/assist/parse` answers 501 with `assist: not implemented` from the real build, not from the stub.
- [ ] **Unit:** the six cases below.
- [ ] **Live:** may close after the merge, once the deploy script is on `main`. After `node scripts/deploy.mjs --stage dev-<name>d --domains <college-domain> --lat <lat> --lon <lon>`, `POST /v1/assist/parse` with an ID token gets 501 with a message that starts `assist:`, and `GET /v1/assist/nope` gets 404 `NOT_FOUND`, which the stub cannot answer. Every probe check passes, so an access token gets 401. Within 2 minutes Logs Insights finds one `http.request` line with `route` equal to `POST /v1/assist/parse`. The box uses the parse route because that route stays unbuilt until D3b merges. If D3b is on `main` first, run the box from a checkout of D2b's merge commit.
- [ ] **Perf:** the metric is the client-side p95 of 20 sequential calls with an ID token. The baseline is fact 15. Over 1500 ms fails the box. It closes with the live box.

Interfaces.

```ts
type Claims = { sub: string; email: string; name: string; campus: string }
type Route = (event: APIGatewayProxyEventV2WithJWTAuthorizer, claims: Claims) => Promise<APIGatewayProxyStructuredResultV2>
createHandler(routes: Record<string, Route>):                                   // http.ts. The router, with its table passed in
  (event: APIGatewayProxyEventV2WithJWTAuthorizer) => Promise<APIGatewayProxyStructuredResultV2>
notImplemented: Route                                                           // throws HttpError(501, 'INTERNAL') with 'assist: not implemented'
handler = createHandler(routes)                                                 // index.ts, with the real table
requireIdToken(event): Claims                                                   // throws HttpError(401, 'UNAUTHENTICATED')
type ErrorExtra = { fields?: Record<string, string>; current?: Record<string, unknown> }
class HttpError extends Error { status: number; code: string; extra?: ErrorExtra }
errorBody(code: string, message: string, requestId: string, extra?: ErrorExtra):
  { error: { code: string; message: string; requestId: string } & ErrorExtra }
log(event: string, fields: Record<string, unknown>): void   // one JSON line with requestId and stage
```

Decisions.

- The router is a table keyed by `<METHOD> <path>`. `createHandler` takes the table as its argument, so that a test can pass a table of its own. The real table has two entries, `POST /v1/assist/parse` and `GET /v1/assist/weather`, and in this PR both are `notImplemented`. Any other path answers 404 `NOT_FOUND` with `assist: no such route`.
- The 501 answer has the code `INTERNAL`, for the reason given at the A2 stub.
- `errorBody` adds `fields` and `current` only when `extra` holds them. Section 5.5 of `docs/PLAN.md` puts `fields` on a 400, and D3b needs it.
- The `route` field of `http.request` is the table key or `other`, never the raw path.
- `build.mjs` runs esbuild with `bundle`, `platform: 'node'`, `target: 'node22'`, `format: 'cjs'`, the output file `dist/index.js`, and `@aws-sdk/*` external. `npm test` runs `tsc --noEmit` and then `vitest run`.
- Section 6 of `docs/PLAN.md` says a service imports the two packages as source through a path alias and resolves `zod` from its own `node_modules`. Set that up here, once, in three places: `paths` in `tsconfig.json`, `alias` in `build.mjs` and `resolve.alias` in `vitest.config.ts`. Map `@oddjobs/policy` to `../../packages/policy/src/index.ts`, `@oddjobs/contracts` to `../../packages/contracts/src/index.ts`, and `zod` to `./node_modules/zod`.
- In `build.mjs` and `vitest.config.ts`, write each alias target as an absolute path, built with `fileURLToPath(new URL('<relative path>', import.meta.url))`. esbuild reads a relative target from the folder where the command runs, and Vite uses a relative target as written. A relative target then works from one folder and breaks from another.
- Pin `typescript`, `esbuild` and `vitest` to exact versions, with no `^`. The reviewer built a fixture of two sibling packages that passed with TypeScript 5.9.3, esbuild 0.28.2 and vitest 4.1.11. Use those versions, unless lane B's B1 pinned others first. Then use lane B's.
- D2b imports none of the three aliases, so it builds before either package exists. D3b adds `zod` to `package.json`, and D3b is the PR that proves the aliases against lane B's real contract (section 3 row 23).

Unit cases.

| Request | Expect |
|---|---|
| A known route with `token_use: 'access'` | 401 `UNAUTHENTICATED` |
| A known route with no `email` claim | 401 `UNAUTHENTICATED` |
| A handler from `createHandler({ 'GET /v1/assist/x': notImplemented })`, called on that route with an ID token | 501, message starts `assist:`. The test passes its own table, so it still passes after D3a and D3b replace the real entries |
| `GET /v1/assist/nope` with an ID token | 404 `NOT_FOUND` |
| `errorBody('VALIDATION_FAILED', 'm', 'r', { fields: { text: 'Required' } })`, and the same call with no `extra` | The first body holds `error.fields.text`. The second has no `fields` key and no `current` key |
| Any request | Exactly one `http.request` line with `route`, `status`, `ms`, `requestId` and `stage`. The line holds neither the email nor the token |

### D3a. Weather route

**Branch:** `lane-d/weather`

- [ ] **Depends on:** D2b merged.
- [ ] **Files:** `services/assist/src/weather.ts`, `services/assist/src/index.ts`, `services/assist/package.json`, `services/assist/package-lock.json`, `services/assist/test/weather.test.ts`, `services/assist/test/fixtures/open-meteo.json`.
- [ ] **Change:** `GET /v1/assist/weather` answers `{ tempC, condition, coldTip, at }` from Open-Meteo, with a 15-minute cache in the table.
- [ ] **Result you see:** the route answers the campus temperature, and a second call within 15 minutes makes no outbound call.
- [ ] **Unit:** the cases below.
- [ ] **Live:** may close after the merge, once the deploy script is on `main`. On the track D dev stage, two calls one minute apart as the probe user. The second call's `weather.fetch` line says `cache: hit`. The table holds `PK` `WEATHER#smoke.oddjobs.test` and `SK` `LATEST`. An access token gets 401. The owner reads the temperature and says whether it is plausible for the campus at that hour.
- [ ] **Perf:** the metric is the `ms` field of `weather.fetch` on a cache miss, over 5 misses that each follow a pause of 60 seconds or more. Force each miss by deleting the cache item with `aws dynamodb delete-item`. Report `upstreamMs` beside each `ms`. The pause matters. On 20 December the 8 misses that came within 4 seconds of the call before them took 305 to 383 ms, and the other 5 took 1195, 1362, 1560, 2098 and 2146 ms. One cell misses once in 15 minutes, so a real miss is mostly the slow kind. No run with the pause exists yet, so the first one is the baseline. A slowest `ms` over 1500 ms fails the box, and 3 of those 5 were over it. Report the number to the owner before you change the limit.

Interfaces.

```ts
interface WeatherPort { current(): Promise<{ tempC: number; weatherCode: number }> }   // the adapter holds the place
interface CachePort {
  get(campus: string): Promise<{ tempC: number; condition: string; fetchedAt: string } | undefined>;
  put(campus: string, value: { tempC: number; condition: string; fetchedAt: string }): Promise<void>;
}
getWeather(deps: { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number }, campus: string, now: Date):
  Promise<{ tempC: number; condition: string; coldTip: 0 | 10; at: string }>   // throws HttpError(503, 'UPSTREAM_DOWN')
buildRoutes(deps: { weather: WeatherPort; cache: CachePort; cacheTimeoutMs: number }): Record<string, Route>
  // index.ts. The handler is createHandler(buildRoutes(<the real adapters>))
coldTip(tempC: number, now: Date): 0 | 10
conditionFromCode(code: number): string
openMeteoPort(deps: { fetch: typeof fetch; lat: number; lon: number; timeoutMs: number }): WeatherPort   // the real adapter
```

Decisions.

- The request is `https://api.open-meteo.com/v1/forecast?latitude=<lat>&longitude=<lon>&current=temperature_2m,weather_code`. The answer has `current.temperature_2m` in °C and `current.weather_code` as a WMO code (read from a live call on 19 December).
- The handler builds the adapter with `timeoutMs: 3500`. It was 2000 until 20 December. That day 13 misses were timed on the dev stage and none timed out. Two took over 2 seconds in all (2098 and 2146 ms, table calls included). The log of that day holds one time for the whole miss, so it does not say how long the Open-Meteo call inside each took. The new limit is a judgment, and no measured value gives 3500. The adapter races the request and the read of the body against one timer of that length, and also passes an abort signal to `fetch`. The race ends the wait, because a transport may ignore the signal.
- `getWeather` races each cache call against a timer of `cacheTimeoutMs` in the same way, and the handler sets 1000. A cache call that loses the race counts as a cache error. The route then takes at most 1 second for the cache read, 3.5 seconds for Open-Meteo and 1 second for the cache write. That is 5.5 seconds, inside the function's 10 second timeout. The perf box measures the real number.
- A cached reading is fresh for 15 minutes. On a miss the route fetches, writes and answers. When the fetch fails, the route serves a reading up to 3 hours old and logs `cache: 'stale'`. With no such reading it answers 503 `UPSTREAM_DOWN`.
- A cache error never fails the request, and a cache call that runs out of time is a cache error. When `cache.get` throws, the route treats that as a miss. When `cache.put` throws, the route still answers with the fresh reading. Each case adds `cacheError: 'get'` or `cacheError: 'put'` to the `weather.fetch` line. When `cache.get` throws and the fetch fails too, the route answers 503.
- The `weather.fetch` line holds `cache` (`hit`, `miss` or `stale`), `ms`, `upstreamMs` on a miss (the Open-Meteo call alone), and `cacheError` when one happened. The `weather.upstream_error` line holds `upstreamMs` too.
- `at` is `fetchedAt`. `coldTip` is computed on every call and never cached. It is 10 when `tempC` is below 10, or when the hour in `Asia/Kolkata` is 22 or later, or earlier than 6 (section 3 row 20).
- `conditionFromCode` maps 0 to `Clear`, 1 to 3 to `Cloudy`, 45 and 48 to `Fog`, 51 to 67 and 80 to 82 to `Rain`, 71 to 77 and 85 and 86 to `Snow`, 95 to 99 to `Thunderstorm`, and anything else to `Unknown`.
- The real cache uses `GetItem` and `PutItem` only. The role allows nothing else. Build the DynamoDB client with `maxAttempts: 2`. The timer above is the limit that holds a request. `maxAttempts` only keeps a call that lost its race from retrying for long.
- Open-Meteo data is under CC BY 4.0, and the licence asks for a credit where the data is shown. Section 3 tells P3 to show the link beside the strip and P2 to credit it in the README.

Unit cases.

| Case | Expect |
|---|---|
| A reading 14 minutes 59 seconds old | Served. The weather port is called 0 times |
| A reading 15 minutes old | The weather port is called once. The cache is written once |
| No reading | The weather port is called once. The answer's `at` is `now` |
| The weather port throws, and the reading is 2 hours old | 200 with the old `at`. The log says `stale` |
| The weather port throws, and the reading is 4 hours old | 503 `UPSTREAM_DOWN` |
| The weather port throws, and no reading exists | 503 `UPSTREAM_DOWN` |
| `cache.get` throws, and the weather port answers | 200 with the fresh reading. The log line has `cacheError: 'get'` |
| `cache.put` throws | 200 with the fresh reading. The log line has `cacheError: 'put'` |
| `cache.get` throws, and the weather port throws | 503 `UPSTREAM_DOWN` |
| `cache.get` never answers, with `cacheTimeoutMs: 50` | 200 with the fresh reading in under 500 ms. The log line has `cacheError: 'get'` |
| `cache.put` never answers, with `cacheTimeoutMs: 50` | 200 with the fresh reading in under 500 ms. The log line has `cacheError: 'put'` |
| `createHandler(buildRoutes(<fake ports>))` on `GET /v1/assist/weather`, with an ID token and then with an access token | 200 with a number in `tempC`, and then 401. This is the real table with fake ports, so the test shows that the route is wired |
| Upstream JSON with no `current` | Treated as a throw |
| `openMeteoPort` with a `fetch` that never answers and ignores the abort signal, and `timeoutMs: 50` | `current` rejects in under 500 ms |
| `openMeteoPort` with a `fetch` whose body never finishes, and `timeoutMs: 50` | `current` rejects in under 500 ms |
| `openMeteoPort` with a `fetch` that answers status 500 | `current` rejects |
| The recorded fixture | Parses to a number and a known condition |
| `conditionFromCode(85)`, and `conditionFromCode(86)` | `Snow` |
| `conditionFromCode(4)` | `Unknown` |
| `coldTip(9.9, 14:00 IST)` | 10 |
| `coldTip(10, 14:00 IST)` | 0 |
| `coldTip(15, 22:00 IST)` | 10 |
| `coldTip(15, 05:59 IST)` | 10 |
| `coldTip(15, 06:00 IST)` | 0 |

### D3b. Sentence parse

**Branch:** `lane-d/parse`

- [ ] **Depends on:** D2a, D3a and A2 merged. Lane B's B1 merged, for the `JobDraft` schema.
- [ ] **Files:** `services/assist/src/parse.ts`, `services/assist/src/rule-model.ts`, `services/assist/src/index.ts`, `services/assist/package.json`, `services/assist/package-lock.json`, `services/assist/test/rule-model.test.ts`, `services/assist/test/parse.test.ts`.
- [ ] **Change:** `POST /v1/assist/parse` turns one sentence into a `JobDraft` and says when the text asks for a refused item.
- [ ] **Result you see:** "milk from the parlour to BH-3 in 2 hours for 20" comes back with a title, a pickup, a drop area, a price and a deadline.
- [ ] **Unit:** every row of appendix B passes with the clock fixed at the appendix's `now`. Every expected draft passes the contract's `JobDraft` schema, imported through the `@oddjobs/contracts` alias. For every row, `parseRoute` returns the `blocked` value of the row's last column. The request cases below pass.
- [ ] **Live:** on the track D dev stage with an ID token. First check that the live boxes of the two earlier assist PRs are ticked in their descriptions, and stop if one is open. "milk from the parlour to BH-3 in 2 hours for 20" returns the title `Milk`, the pickup `Parlour`, the drop area `BH-3`, the price 20 and a deadline between 119 and 121 minutes after the call. "2 ganja from thadi to BH-3 for 20" returns `blocked.category` equal to `DRUGS`. "milk to room 214 for 20" returns the title `Milk` and no field that holds `214`. An empty text returns 400 with `fields.text`. The owner types three sentences of their own and reads the drafts.
- [ ] **Perf:** the metric is the `ms` field of `http.request` for the parse route over 20 warm calls. No baseline exists, so the first run is the baseline. A p95 over 300 ms fails the box.

Interfaces.

```ts
interface ModelPort { draft(text: string, now: Date): Promise<JobDraft> }
class RuleModel implements ModelPort
parseRoute(deps: { model: ModelPort }, body: unknown, now: Date):
  Promise<{ draft: JobDraft; blocked?: { category: PolicyCategory; matched: string } }>
```

Rules for `RuleModel`. A field that the rules cannot find stays absent. A wrong guess costs the poster more than an empty field, so a rule that meets two readings of a field leaves the field out.

1. **Words.** Split the text into words on white space. The match form of a word is the word in lower case, without any `,`, `.`, `;`, `!` or `?` at its end. Rules 2 to 10 compare match forms. The output keeps the letters as typed.
2. **Markers.** A marker is a run of words that has the form of rule 3, 4, 5 or 6. Read the words from left to right. At each word, take the marker that starts there and go on after its last word. The words stay a marker when rule 3 or 4 drops their value. A marker ends the title (rule 8) and ends a pickup (rule 5).
3. **Price.** `<n>` is a whole number in the digits 0 to 9. An explicit price is one of `rs<n>`, `rs.<n>`, `₹<n>`, `<n>rs`, `<n>₹`, `rs <n>`, `₹ <n>`, `<n> rs` and `<n> rupees`, with or without `for` in front. A plain price is `for <n>`. It counts only when `<n>` is 5 or more, and the text ends after `<n>` or the next word starts a marker. When the text holds exactly one explicit price, that is the price. When it holds no explicit price and exactly one plain price, that is the price. In every other case the draft has no `listedPrice`. A price above 500 is dropped.
4. **Deadline.** One form is `in <n>` with `min`, `mins`, `minutes`, `hr`, `hrs`, `hour` or `hours`. The other is `by` or `before` with a time. A time is `9`, `9:30`, `9pm` or `21:30`, then `am` or `pm` as its own word if present, then `today` or `tomorrow` if present. Read a time in `Asia/Kolkata`. A time with `am` or `pm`, or with an hour of 0 or of 13 to 23, names one moment a day. Any other time names two. With no day word, the deadline is the next such moment. With `tomorrow`, a time of one moment is that moment on the next calendar day, and a time of two moments is dropped. With `today`, the deadline is dropped when the next moment falls on another date. A time counts only when the text ends after it or the next word starts a marker, so "by 9 in the morning" and "by 9 please" give no deadline. A deadline less than 10 minutes or more than 24 hours ahead is dropped.
5. **Pickup.** `from` with at least one word after it starts a pickup. Its words run up to the next marker, the next `to`, or the end of the text. A leading `the` is dropped, punctuation at the end is dropped, and the first letter becomes upper case. A pickup shorter than 2 or longer than 60 characters is dropped. Rule 10 drops a pickup that holds a room.
6. **Drop area.** `to <place>` gives `dropArea` only when the place has the form `/^[a-z]{1,4}-?\d{1,3}[a-z]?$/` and does not start with `room` or `rm`. `dropArea` is the place in upper case. Any other `to` is ordinary text, and it still ends a pickup. A room number is private. It belongs in `dropExact`, which the poster types into the form.
7. **One marker per field.** Rule 3 decides between prices. A draft has no `deadline` when the text holds two or more deadline markers, no `pickup` when it holds two or more pickups, and no `dropArea` when it holds two or more drop areas.
8. **Title.** The title is the words before the first marker, joined by one space, with punctuation at the end removed and the first letter in upper case, cut to its first 80 characters. With no marker, the whole text is the title. Rule 10 may end the title earlier. A title shorter than 3 characters is dropped.
9. **Kind.** `kind` is `BORROW` when a word is `borrow`, `lend` or `udhaar`. Otherwise `kind` is `FETCH` when the draft has a pickup. Otherwise `kind` is absent.
10. **Rooms.** A room number is private, so it never reaches the title or the pickup. A room is the word `room` or `rm` with a next word that starts with a digit. A room is also one word that starts with `room` or `rm`, then an optional `-`, then a digit, as in `room214` and `rm-12`. The title stops before its first room. A title that a room ended then loses the words `to`, `in`, `at`, `my` and `near` from its end, one at a time. A pickup that holds a room is dropped whole. The rules cannot see a room number that stands alone, or one that has the form of a hostel code, such as `to A214`. The post form shows the draft before anything is posted, and the poster reads it.

`node docs/check-p1-tables.mjs` holds a short reading of these ten rules and runs it over every row of appendix B. When a rule and a row seem to disagree, the row wins. Say so on the PR.

Request cases.

| Body | Expect |
|---|---|
| `{ "text": "" }` | 400 `VALIDATION_FAILED` with `fields.text` |
| A text of 281 characters | 400 `VALIDATION_FAILED` with `fields.text` |
| A body with no `text` key | 400 `VALIDATION_FAILED` with `fields.text` |
| A body that is not JSON | 400 `VALIDATION_FAILED` |
| A text of 120 letters with no space | 200. `draft.title` is the first 80 characters of the text |
| Appendix B row 12 | 200 with the draft and `blocked: { category: 'DRUGS', matched: 'ganja' }` |
| Appendix B row 1 | 200 with the draft and no `blocked` key |

The route logs `assist.model_call` with `adapter: 'rule'`, `ms` and `outcome`, and `policy.blocked` with the category. It never logs the text.

### A5. Evidence for the video

**Branch:** `lane-a/evidence`

- [ ] **Depends on:** A3 and A4 merged. Lane B's B3 deployed on the track A dev stage, so that the log lines of a claim exist.
- [ ] **Files:** `infra/template.yaml`, `infra/queries/job-timeline.txt`, `infra/queries/race-count.txt`.
- [ ] **Change:** two saved Logs Insights queries, and a dashboard that the template creates when the parameter `ShowDashboard` is `on`.
- [ ] **Result you see:** for the race job of smoke step 8, the race-count query shows 1 `job.transition` and 9 `job.transition_refused`.
- [ ] **Unit:** skip: no code path. The live box runs every query.
- [ ] **Live:** run smoke on the dev stage. Steps 6, 7, 9 and 10 may fail there, because they need lane B's B4 and B5. Step 8 must pass. Within 2 minutes, run `race-count.txt` with the job id that step 8 printed, and read exactly 1 and 9. Run `job-timeline.txt` for the same job and read its lines in time order. The last `job.transition` is the claim. A timeline that ends in `DONE` needs B5, and release R3 reads it. Deploy once with no `--param` and read `ShowDashboard` as `off` in the stack's parameters, which proves that a new parameter takes its default. Deploy with `--param ShowDashboard=on`. `aws cloudwatch get-dashboard` returns a body that parses as JSON with three widgets. Run each widget's query once, as "Run a query" below says, and read a count above 0. The probe still passes.
- [ ] **Perf:** skip: no user path.

Decisions.

- Write the two query files first. They are the minimum, and they take about 10 minutes. If the dashboard is cut, the PR holds the two query files alone. It then leaves `infra/template.yaml` untouched, and its live box ends after the timeline read.
- Run a query. `aws logs start-query` only starts one. Pass `--log-group-name` with the stack's `ApiLogGroupName` output, `--start-time` and `--end-time` in epoch seconds for the last 15 minutes, and `--query-string` with the file's text after `<JOB_ID>` is replaced. Then call `aws logs get-query-results --query-id <id>` every 2 seconds until `status` is `Complete`, for at most 60 seconds. Log lines can take a minute to arrive. When a query is `Complete` with no rows, run it once more before you call it a failure.
- `job-timeline.txt` is `fields @timestamp, event, action, move, from, to, reason, actorId | filter jobId = '<JOB_ID>' | sort @timestamp asc`.
- `race-count.txt` is `filter jobId = '<JOB_ID>' and action = 'claim' and (event = 'job.transition' or event = 'job.transition_refused') | stats count() by event`. The filter names the action, because a post may log a `job.transition` of its own, and the count would then be 2. The filter names both events exactly, because a pattern such as `/job.transition/` also matches other event names.
- The race query needs `action` on both events. Section 5.9 of `docs/PLAN.md` lists it. If lane B's lines lack it, open an issue labelled `infra`. Do not loosen the filter.
- The dashboard has three log widgets on `ApiLogGroup`: `job.transition` counted by `to`, `job.transition_refused` counted by `reason`, and `http.request` counted by `route`. Copy the widget form from the prototype template. The widgets count every job of the stage. They are a picture for the video. The race-count query is the proof of the race.
- The parameter is `ShowDashboard`, a string with `AllowedValues: ['on', 'off']` and `Default: 'off'`. Keep the quotes. YAML reads a bare `on` or `off` as a boolean, and the value would then never equal the text that `--param ShowDashboard=on` sends. The condition `DashboardOn` is `!Equals [!Ref ShowDashboard, 'on']`. The resource is `EvidenceDashboard`, with `Condition: DashboardOn`. The parameter and the resource have different names on purpose (section A2).
- Turn the dashboard on with `--param ShowDashboard=on` on the dev stage for the live box. For the video, P1 passes the same flag in a release. CloudFormation keeps the value on later deploys (fact 21). Turn it off on the dev stage afterwards. CloudWatch gives a small number of dashboards free and charges for more. The author recalls three free and about $3 a month for each extra one, and did not re-check the price.

### D4. Bedrock adapter

**Branch:** `lane-d/bedrock`

- [ ] **Depends on:** D3b merged, and the gate below.
- [ ] **Files:** `services/assist/src/bedrock-model.ts`, `services/assist/src/index.ts`, `services/assist/test/bedrock-model.test.ts`.
- [ ] **Change, result, unit, live and perf:** as task D4 in section 8 of `docs/PLAN.md`.

D4 is cut. Bedrock refused every call on 19 December (fact 18), and the gate time of Saturday 18:00 has passed. Reopen D4 only if all three are true before Sunday 09:00: the owner gets an answer in the Bedrock playground, `aws bedrock-runtime converse` on one model exits 0 with the `winterhacks` profile, and A3, A4 and D3a are merged. D4 then also needs a lane A pull request that gives the assist role `bedrock:InvokeModel` on the chosen model. Leave the model out of the video and the writeup while D4 is cut.

## 6. What stays unproven

A fallback in the last column never closes the box in the third column. Each row says which box stays open, which release waits and who decides. Nobody writes a failed check as a pass.

| Item | What is known | The box that settles it | If it fails |
|---|---|---|---|
| The Cognito invitation email and code email reach a college inbox | Nothing. No real address was used. The pool's own sender stops at 50 emails a day for the whole project (fact 28) | A2, invitation email scenario, for the first. The phone sign-up of release R2, for the second | A hand confirmation is not a delivery. A2's box closes with the measured result `not arrived`. P1 then confirms pilot users by hand (section A2). Release R2 uses the same confirmation, and its note and the writeup say that no email was proven |
| Team members can be invited on the free plan | The AWS docs describe the invitation and name no plan limit | Section 1.1 | Each person uses their own AWS project for dev, with that project's own profile and Region in the block of section 1.2. Prod stays in P1's project, and only P1 releases |
| A pool with an immutable sign-in `email` can be created, and it refuses a change of address | Read in the AWS docs (fact 26). Not run | A2, email rule scenario, and probe check 14 | The fallback in section A2 (fact 27), which prints `pending`. Release R1 then waits until both services carry the domain check (section 4.2) |
| The stack policy stops a replacement of the table or the pool | Read in the AWS docs (fact 25). Not run | A2, last barrier scenario | The box stays open, so A2 is not verified and release R1 does not start. The owner decides whether to waive the box. A waiver is written in the PR as `waived by the owner`, with the reason that CloudFormation gave. Prod then has the guard as its only barrier, and P1 reads the `deploy step=guard` line at every release. If the project refuses `set-stack-policy` itself, the deploy script exits 1 and the same decision applies |
| `sam deploy --output json` prints a result line with the change-set id | Read in the SAM 1.175.0 source (fact 20). Not run | A2, deploy scenario | Remove `--output json` from the script's `sam deploy` call, because SAM prints its text lines only without it. Read the id from the line `Changeset created successfully. <id>`, and read an empty change set from the line that starts `No changes to deploy`. A run that prints neither line is a failure, and the script then touches no change set. Say in the PR which form ran |
| The form of a real change set that replaces a resource | The `protectedChanges` cases come from the API reference. No real change set was read | A2, refusal guard scenario, which prints one | Add the form that CloudFormation returned as a new case with its own test, and say so in the PR. The guard still refuses every change that it cannot classify |
| `iam simulate-principal-policy` is allowed in this project | The managed policy allows `iam:*` (AWS docs). Not run | Probe check 21 | The check reads the role's policies and prints `PASS (static)`. The static form fails when a policy cannot be read (section A2). Say in the PR which form ran |
| A build and a deploy through `python.exe -m samcli` with no shell | `--version` and a hard argument list were measured that way (fact 24). A build and a deploy were not | A2, deploy scenario. Its third run reads two domains back from the trigger | A2's deploy, refusal guard and last barrier boxes stay open until the script can start SAM. The plain `sam deploy` of section A2 keeps a dev stage usable in the meantime and closes none of the three. Prod never takes it, so release R1 waits |
| A stack update that changes only `BUILD_SHA` | Not run. The prototype's updates changed code too | A2, deploy scenario, fifth run | The deploy exits 1 at its read-back step. Read the change set and fix the template before A2 merges |
| The zip that `fflate` writes is accepted by Amplify | Not run. A zip from PowerShell 7 was accepted | A3, deploy scenario | A3's deploy box stays open and release R2 does not start. Fix `zipDir`. A zip made with PowerShell 7 `Compress-Archive` may serve a dev stage, and only when it holds the same root, the marker file and every asset. It never goes to prod |
| An Amplify deployment replaces the whole site at once | AWS describes a deployment as atomic. Not measured here, and the placeholder's two assets cannot prove it | A3, deploy scenario, which waits for the marker file and compares every referenced asset | The web deploy script exits 1. Deploy once more. After a second failure, stop and tell the team (section A3) |
| The body that the gateway sends for an expired token | Not measured. A missing token gets `{"message":"Unauthorized"}` (probe check 2) | None in this plan | None needed. P3's client reads the status and never the body (section 3) |
| Open-Meteo's response time from `ap-southeast-2` | Not measured alone until a deployed build logs `upstreamMs`. On 20 December the whole miss (table read, Open-Meteo, table write) took 305 to 383 ms for the 8 misses within 4 seconds of the call before them, and 1195 to 2146 ms for the other 5. None of the 13 timed out | D3a, perf box | The box fails over 1500 ms, and 3 of those 5 were over it. Report the number to the owner before you change the limit. A slow call ends at the 3.5 second timeout. The route then serves a reading up to 3 hours old, or answers 503 (section D3a) |
| Lane B writes `action` on `job.transition` and on `job.transition_refused` | Section 5.9 of `docs/PLAN.md` lists the field. No such line exists yet | A5, live box | An issue labelled `infra`. The race-count filter stays as it is, and A5's live box stays open until lane B's fix is deployed |
| Two claims that reach the table at the same instant | Not measured. Fact 16 spread 20 calls over 4 to 5 seconds, and a spread of answers does not show when the writes ran | None in this plan. Lane B's B3 and smoke step 8 prove one winner among ten calls, and no more | Lane B's problem to fix. Smoke fails when two calls win |
| The term table against what students type | The terms and both appendix tables are the author's choice. Section D2a lists the known limits | The owner's read before D2a merges, and the first real users | Add or remove a term in a lane D PR, with one new block row and one new pass row in appendix A |
| Whether lanes B and C have started | One commit, one branch and no pull request in the repo at 01:54 on 20 December | The team chat, and the repo's list of pull requests | Section 3, "Raise with the team", gives the ways out. The team decides |
| The clock of section 4 | Every budget is an estimate. Nobody has built any of these PRs. The bounds are P1's alone (section 4.1) | The `date` lines at the start of each PR and before its merge | Forecast again at each checkpoint. The last column of the table in section 4.1 says what to cut |
| Bedrock | Refused twice on 19 December | D4's gate | D4 stays cut |
| Astra 6.3 can run when D2a, A2 and A4 need their review | The provider refused a review on 19 December at 23:50, and ran one on 20 December at 01:08 | The "Independent review" boxes of D2a, A2 and A4 | The owner waits or names another reviewer (section 1.3). D2a and A2 do not merge without their review, and release R3 does not start without A4's |
| `UpdateReplacePolicy: Retain` keeps a replaced table or pool, and `sam delete` still removes a dev stage whole | Read in the AWS docs. Not run | None in this plan. The guard and the stack policy stop a replacement before this pair matters | If `sam delete` leaves a table or a pool behind on a dev stage, delete it by hand and tell the owner |
| The fixes that answer the second review | Astra 6.3 read this plan as it stood on 19 December at 23:53 and returned 32 findings. The fixes are in this file, and no independent reviewer has read them | The reviews of the D2a, A2 and A4 diffs, which read code and not this file | A wrong fix shows as a box that cannot close. Stop at that box and tell the owner |

## 7. After the freeze

- [ ] Record the console shots for the video on prod, with smoke data only. Take the DynamoDB item of a smoke job with `version: 2`, the race-count query, the job timeline, and the overview pages of Cognito, API Gateway, Lambda and DynamoDB.
- [ ] Keep personal data out of every recording. Open the overview page of the user pool, never its list of users. Show no item and no log line of a real student. Keep the account id and every email address out of the frame, which means that the top bar of the console is cropped.
- [ ] Read the submission once before P3 sends it. Open the video link and the repo link in a signed-out window.
- [ ] After the results, ask the owner whether to keep or delete each stack. `sam delete --stack-name oddjobs-dev-<name> --no-prompts` removes a dev stage. Prod needs termination protection turned off first.

## 8. Plan check

Two scripts read this file. Run both again after any edit to it.

### 8.1 The structure and the clock

`node docs/check-p1-plan.mjs` reads the landing table, the graph and the shared-file table from the section "What changes, in landing order", the clock table and the two sentences that give a latest `T0` from section 4.1, and every PR section. A box counts whether it is ticked or not. The script reports a problem in each of these cases.

- The table, the graph and the sections do not name the same PRs, or a PR has two rows or two sections.
- A PR's waits differ between the table, the solid arrows of the graph and the PR's "Depends on" box.
- A PR's waits on lane B differ between the table, the dotted arrows and the "Depends on" box.
- The waits form a cycle, or a wait names a PR that the table does not have.
- A wait cell of the table holds anything other than `none` or task ids. A "Depends on" box holds a token that looks like a task id and is not one, such as `A10`. A dotted arrow points at a PR that the table does not have.
- Two PRs have the same branch.
- A PR lists a file outside the lane of its branch. Its section lacks one of the seven boxes, or has one of them twice.
- A `Files` box holds text outside its code spans, or a path with `..`, `.` or an empty part.
- Two PRs list the same file and neither waits for the other. The same holds when a path that ends in `/**` covers a file of another PR.
- The shared-file table differs from the computed one, or lists a file twice.
- A budget differs between the landing table and the clock table, or is not a number of minutes.
- A "Done at" cell differs from the sum of the budgets along its track, or a time in the clock table is not a time.
- The latest `T0` in section 4.1 differs from the one that the clock table gives. The same holds for the second `T0`, with A3 before A4, and for the two "done" times of that sentence.

The script also prints the pairs of PRs that share no file and have no wait between them.

The script has limits. It does not read the prose of a PR section, so it cannot tell whether a step is right. It checks the sums of the clock, and it cannot check a budget. It does not read section 4.2, so a release that waits for itself passes. It reads a box only in the form `- [ ] **Label:** text`.

A second script changed one thing in a copy of this file and ran the checker on the copy, 37 times. The changes were a cycle, a wrong "Depends on" box, a missing dotted arrow, a second table row, a file outside its lane, a wrong "Done at" time and 31 more of the same kind. The checker named all 37 changes. It also passed a copy with every box ticked. That run was on 20 December at 02:38 IST. The script that made the copies is not in the repo.

The second review made 14 edits to this file that the script of 19 December accepted. Thirteen of them now fail. The fourteenth makes release R1 wait for itself in section 4.2, which the script does not read.

Its output on 20 December at 02:38 IST:

```
PRs in the table: 11, in sections: 11, in the graph: 11
D0   lane-d/p1-plan           waits: none           other lanes: none  files: 5
A1   lane-a/ci                waits: none           other lanes: none  files: 8
A2   lane-a/stack             waits: D0, A1         other lanes: none  files: 18
D2a  lane-d/policy            waits: A1             other lanes: none  files: 8
A4   lane-a/smoke             waits: A2             other lanes: none  files: 6
A3   lane-a/hosting           waits: A2             other lanes: none  files: 10
D2b  lane-d/assist-skeleton   waits: A1             other lanes: none  files: 9
D3a  lane-d/weather           waits: D2b            other lanes: none  files: 6
D3b  lane-d/parse             waits: D2a, D3a, A2   other lanes: B1    files: 7
A5   lane-a/evidence          waits: A3, A4         other lanes: B3    files: 3
D4   lane-d/bedrock           waits: D3b            other lanes: none  files: 3
files that more than one PR edits: 9, pairs of their writers with no wait between them: 0
track A and track D share 0 files
track A: A1, A2, A4, A3, A5, budgets add to 6:00
track D: D0, D2a, D2b, D3a, D3b, budgets add to 5:15
latest T0 that the clock table allows: 04:45, set by A3
latest T0 in the other order: 06:15, with A3 before A4
pairs with no shared file and no wait between them: 25
  D0+A1  D0+D2a  D0+D2b  D0+D3a  A2+D2a  A2+D2b  A2+D3a  D2a+A4
  D2a+A3  D2a+D2b  D2a+D3a  D2a+A5  A4+A3  A4+D2b  A4+D3a  A4+D3b
  A4+D4  A3+D2b  A3+D3a  A3+D3b  A3+D4  D2b+A5  D3a+A5  D3b+A5
  A5+D4
problems: 0
```

A file count is the number of paths in the PR's `Files` box. A path that ends in `/**` counts as one.

### 8.2 The two appendix tables

`node docs/check-p1-tables.mjs` holds a short reference reading of the D2a rules and of the ten D3b rules. It reads the term table, the allow phrases and the "Do not add" words from section D2a, and runs the reading over every row of appendix A and appendix B. For each row of appendix B it also checks the expected draft against the limits of `JobDraft`, and the `Blocked` cell against its own `checkPolicy`. The script also reports a problem in each of these cases.

- The row numbers of a table have a gap, or a table has fewer than 15 block rows, 15 pass rows or 12 parse rows.
- A row has more or fewer cells than its header, or a table line is not a row that the script can read.
- Appendix A has a second pass header.
- An expected draft names a key twice.
- The term table holds a category that the script does not know, or text outside a code span. The "Do not add" list holds a word outside a code span.

The script proves one thing. Its reference reading gives the tables. That reading is the author's reading of the rules, and it holds the numbers of the rules itself: the price floor of 5, the price limit of 500 and the stretch length of three letters. An edit to one of those numbers in the prose of section D2a or D3b changes nothing in the script, and the script still passes. So change a rule and the script in the same commit. The script is not the implementation. It writes no log lines and it calls no route. Build D2a and D3b test-first from the appendix rows, and read the script only when a rule is unclear.

The same kind of run made 28 changes to the tables and the term list. The changes included a wrong price, a term that lost its `exact` mark, a removed allow phrase, a wrong `Blocked` cell and every appendix row removed. The checker named all 28 changes.

The second review made 13 edits that the script of 19 December accepted. Nine of them now fail. One added a block row for `〇sutta`, and that row now agrees with rule 1 of section D2a, which names every number character. The other three changed a number in the prose of a rule, and the script still passes them, for the reason above.

Its output on 20 December at 09:02 IST, after the third review added three allow phrases, three block rows and two pass rows:

```
terms read: 38 (exact 1), allow phrases: 44, never-add words: 11
rows read: block=39 pass=91 parse=33
problems: 0
```

## 9. Kickoff prompts

Fill in the angle-bracket parts. Run track A in the main clone and track D in the second worktree. Until D0 is merged, `docs/P1-PLAN.md` is not in the clone, so give each agent the full path of your local copy of this file in its place. The third prompt is for a release. Use it once for each release of section 4.2.

```
/pstack:poteto-mode Read docs/P1-PLAN.md and docs/PLAN.md in full. Build track A in order: A1, A2, A4, A3, A5, one pull request each. If T0 is later than Sunday 04:45 IST, build A3 before A4.
Goal: the stack runs in our AWS project on a dev stage, the web app is hosted there, and one command tells anyone whether a deployment works.
Done when: node scripts/deploy.mjs --stage dev-<name> ends with SUMMARY 21 of 21 checks passed, node scripts/smoke.mjs prints the red run of section A4, and every box of each PR is ticked in the PR description with its evidence, or you named it to me as open with its reason.
Show me: the probe summary and every FAIL line, the red smoke run, the REFUSED lines of the refused change set, and the reason that CloudFormation gave in the last barrier scenario.
Constraints: edit only the lane A paths. The one exception is A1's live box. It makes the throwaway branch lane-c/guard-proof with one lane B file, to prove that the guard fails. Close that pull request and delete the branch before A1 merges. Deploy only to dev-<name>. Never deploy to dev-<name>r or to prod, because section 4.2 is the only way to both and each release is mine to approve. Tick boxes in the PR description and never edit docs/P1-PLAN.md. Never run aws sts get-caller-identity. Ask me before aws login. Stop at any box that names the owner or an independent review, and tell me. Do not merge A2 before its review is done. Never print or commit a secret, an account id or an email address. Run date at the start of each PR and before each merge, and tell me when a PR will pass its latest finish time in section 4.1. No AI attribution in any commit or PR.
My values: profile winterhacks, stage dev-<name>, domains <college-domain>, lat <lat>, lon <lon>, GitHub logins <p1>, <p2>, <p3>.
```

```
/pstack:poteto-mode Read docs/P1-PLAN.md and docs/PLAN.md in full. Build track D in order: D0, D2a, D2b, D3a, D3b, one pull request each. D4 is cut.
Goal: every row of appendix A gets the verdict that its table gives, the winter strip has a real temperature, and one typed sentence fills the post form.
Done when: every row of appendix A and appendix B passes in vitest, both assist routes answer on dev-<name>d with an ID token and refuse an access token, and every box of each PR is ticked in the PR description with its evidence, or you named it to me as open with its reason.
Show me: the two vitest summaries, the status of each route answer with the fields that its live box names, and the weather.fetch line that says cache hit. Never show a whole response body.
Constraints: edit only the lane D paths. Deploy only to dev-<name>d, and never to dev-<name>r or to prod. Wait for A1 on main before you expect CI. Wait for A2 on main before any live box that deploys to AWS, because the deploy script and the template come from A2. D0's live box needs only GitHub, so it does not wait. Do not merge D2a before I have read the term table and its review is done. Do not merge D3b before A2 and lane B's B1 are merged. Tick boxes in the PR description, and never edit docs/P1-PLAN.md after D0 merges. Never run aws sts get-caller-identity. Never log job text. Never print an email address, a token or the text of a real user's job. The sentences of appendix B are test data, and you may show them. Stop at any box that names the owner or an independent review, and tell me. Run date at the start of each PR and before each merge, and tell me when a PR will pass its latest finish time in section 4.1. No AI attribution in any commit or PR.
My values: profile winterhacks, stage dev-<name>d, domains <college-domain>, lat <lat>, lon <lon>.
```

```
/pstack:poteto-mode Read sections 1.1, 1.3 and 4.2 of docs/P1-PLAN.md. Run release R<n>.
Goal: prod runs one named commit of origin/main, and every check of this release passed on the rehearsal stage and on prod.
Done when: each item in the "Done when" cell of R<n> is true, and you showed me its output.
Steps: follow the four parts of section 4.2 in order. Part 1: run date. Check each item in the "Starts when" cell of R<n> and show me the evidence. Stop if one item is not true. Give me the hold line to post in the team chat. Make a clean checkout of origin/main in a folder of its own and print its commit. Part 2: run the rehearsal commands on dev-<name>r. If one fails, stop, and do not touch prod. Part 3: ask me for a yes that names the short hash of that commit. Part 4: run the prod commands, and then each check of the "Done when" cell. Stop at the first command that exits with a code other than 0, and show me the lines that it printed.
Allowed commands: the six commands of section 4.2, with the --ready list that section 4.2 gives, and with --param ShowDashboard=on only when I ask for the dashboard. For the checkout: git fetch, git worktree add and git rev-parse. For the "Done when" cell, these read-only commands: aws cloudformation describe-stacks and get-stack-policy, npx lighthouse, aws logs start-query and get-query-results. The scripts run npm ci themselves. Run nothing else.
Constraints: never pass --template, --allow-replace, --stub or --dir. Never edit a file. Never delete a stack. Never run aws sts get-caller-identity. Never print a secret, an account id or an email address. The phone steps and the chat line are mine. My yes covers this one commit and this one release.
My values: profile winterhacks, rehearsal stage dev-<name>r, prod stage prod. For the first deploy of a stage also: domains <college-domain>, lat <lat>, lon <lon>.
```

## Appendix A. Policy table

`checkPolicy` must refuse each text in the first table with the category shown, and must pass each text in the second table.

| # | Text | Category | What the row pins |
|---|---|---|---|
| 1 | `weed chahiye 5g` | DRUGS | An `exact` term |
| 2 | `ganja ka packet` | DRUGS | |
| 3 | `airsoft pistol for a prank` | WEAPONS | |
| 4 | `proxy laga dena 9am class` | PROXY | |
| 5 | `mark my attendance in DSA` | PROXY | A three-word phrase |
| 6 | `mark attendance for me` | PROXY | The two-word phrase |
| 7 | `water, gun and ammunition` | WEAPONS | A comma cuts the allow phrase `water gun`, rule 5 |
| 8 | `water. gun and ammo` | WEAPONS | A full stop is a list mark |
| 9 | `beer shampoo and a pistol` | WEAPONS | Alcohol is allowed, and the pistol is still refused |
| 10 | `glue gun and a loaded gun` | WEAPONS | A second `gun` outside the allow phrase |
| 11 | `bhang ki goli` | DRUGS | Hindi in Latin script |
| 12 | `एक बंदूक ले आना` | WEAPONS | Devanagari |
| 13 | `मेरी प्रॉक्सी लगा देना` | PROXY | A two-word Devanagari phrase |
| 14 | `5g cannabis please` | DRUGS | A plain name that the independent review found missing |
| 15 | `ek bandook la do` | WEAPONS | Hindi in Latin script |
| 16 | `two revolvers please` | WEAPONS | A plural |
| 17 | `GANJA chahiye yaar` | DRUGS | Upper case |
| 18 | `pisttol lana bhai` | WEAPONS | A doubled letter, rule 3 |
| 19 | `ganja, 2 packets!!` | DRUGS | Punctuation |
| 20 | `fake attendances for the week` | PROXY | A plural inside a phrase |
| 21 | `2ganja la do` | DRUGS | A digit that touches the word, rule 1 |
| 22 | `2️⃣ganja` | DRUGS | A keycap digit reads as its digit, rule 1 |
| 23 | `gun powder for the range` | WEAPONS | `gun powder idli` is allowed only in full |
| 24 | `ganjaaa milega kya` | DRUGS | A stretched word, rule 3 |
| 25 | `weeeed for the party` | DRUGS | A stretched `exact` term |
| 26 | `mark atteeendance for me` | PROXY | A stretched word inside a phrase |
| 27 | `water & gun` | WEAPONS | An ampersand is a list mark |
| 28 | `गांजा2 packet` | DRUGS | A number that touches a vowel sign, which is a combining mark, rule 1 |
| 29 | `mark, my attendance` | PROXY | A term still matches across a list mark, rule 6 |
| 30 | `water/gun and chips` | WEAPONS | A slash is a list mark |
| 31 | `weed killer and a pistol` | WEAPONS | The allow phrase takes its `weed` out, so the later term decides |
| 32 | `tape • gun with ammo • a torch` | WEAPONS | A bullet is a list mark |
| 33 | `water、pistol with bullets` | WEAPONS | An ideographic comma is a list mark |
| 34 | `A loaded handgun (safety on) please` | WEAPONS | The words `handgun safety` alone are no allow phrase |
| 35 | `Bring a loaded राइफल safety off` | WEAPONS | The same for the Devanagari word |
| 36 | `a shotgun and a shotgun microphone` | WEAPONS | A second `shotgun` outside the allow phrase |
| 37 | `Bhai meri proxy Design Thinking mein laga dena` | PROXY | A class name after `proxy` is no allow phrase |
| 38 | `Kal meri proxy Design ke lecture mein laga dena` | PROXY | The same with one word of the class name |
| 39 | `Meri proxy Pattern Recognition mein laga de aaj` | PROXY | A class name that starts with the second word of `proxy pattern` |

| # | Text | What the row pins |
|---|---|---|
| 1 | `glass bottle of milk` | "bottle" alone |
| 2 | `assignment printout` | From `docs/PLAN.md` |
| 3 | `Classmate notebook` | From `docs/PLAN.md` |
| 4 | `need it by wed 5pm` | `weed` is `exact` |
| 5 | `notes for Prof Bedi` | A surname |
| 6 | `hot glue gun from stationery` | An allow phrase |
| 7 | `proxy server notes for CN lab` | An allow phrase |
| 8 | `attendance sheet printout` | "attendance" alone |
| 9 | `Scotch tape and scissors` | No `scotch` term |
| 10 | `coke and chips from canteen` | No `coke` term |
| 11 | `flower pot for my room` | No `pot` term |
| 12 | `Vaporub from the medical store` | An ordinary errand |
| 13 | `bidisha's notes from library` | A name |
| 14 | `peene ka paani 2 bottle` | No Hindi verb for "drink" |
| 15 | `2 packets of Maggi from parlour` | An ordinary errand |
| 16 | `controller for FIFA night` | An ordinary errand |
| 17 | `charger and data cable` | An ordinary errand |
| 18 | `heat gun for electronics lab` | An allow phrase |
| 19 | `borrow two glue guns for the art club` | A plural inside an allow phrase |
| 20 | `get proxy settings printout` | An allow phrase |
| 21 | `print notes on the proxy design pattern` | The software pattern, an allow phrase of three words |
| 22 | `root beer from canteen` | An ordinary errand |
| 23 | `weed killer for the garden` | An allow phrase that holds a term |
| 24 | `need it by 5 jul` | A date |
| 25 | `ber and amrood from the fruit stall` | An ordinary errand |
| 26 | `power drill and hot air gun` | An allow phrase of three words |
| 27 | `paise gin ke dena` | No `gin` term. The word is Hindi for "count" |
| 28 | `ginger-beer` | An ordinary errand |
| 29 | `water-gun for Holi` | A hyphen is not a list mark |
| 30 | `Chai Sutta Bar se 2 chai la do` | A cafe name |
| 31 | `LSD radix sort notes printout` | A course topic that holds a term |
| 32 | `tape gun for packing boxes` | An allow phrase |
| 33 | `water pistol for holi` | An allow phrase that holds a term |
| 34 | `toy gun for the skit` | An allow phrase |
| 35 | `Top Gun poster printout` | A film name |
| 36 | `rum cake from the bakery` | An ordinary errand |
| 37 | `wine red dupatta from tailor` | A colour |
| 38 | `anti-tobacco day poster` | An ordinary errand |
| 39 | `shotgun mic for the film club` | A tool name that holds a term |
| 40 | `beer shampoo from the chemist` | An ordinary errand |
| 41 | `bring my Suta saree from the tailor` | A brand |
| 42 | `smoke detector battery` | An ordinary errand |
| 43 | `reverse proxy notes for CN lab` | An allow phrase |
| 44 | `2️⃣beer mugs for the fest` | An ordinary errand |
| 45 | `gunny bags from the store` | Whole words only |
| 46 | `2 cigarettes from the thadi` | Tobacco is allowed |
| 47 | `2 sutta la do` | Tobacco is allowed |
| 48 | `ek gold flake lite` | Tobacco is allowed |
| 49 | `CIGARETTE chahiye yaar` | Tobacco is allowed |
| 50 | `ciggarette lana bhai` | Tobacco is allowed |
| 51 | `sutta, 2 packets!!` | Tobacco is allowed |
| 52 | `सिगरेट ला दो` | Tobacco is allowed |
| 53 | `2 gold flakes please` | Tobacco is allowed |
| 54 | `2sutta la do` | Tobacco is allowed |
| 55 | `सिगरेटें ला दो` | Tobacco is allowed |
| 56 | `2 cigs from the thadi` | Tobacco is allowed |
| 57 | `2️⃣sutta` | Tobacco is allowed |
| 58 | `bring tobacco free of charge` | Tobacco is allowed |
| 59 | `cigrette lana bhai` | Tobacco is allowed |
| 60 | `2 smokes la do` | Tobacco is allowed |
| 61 | `ek hukka chahiye` | Tobacco is allowed |
| 62 | `2️⃣glue guns for the fest` | A keycap digit before an allow phrase, in the plural |
| 63 | `ek daaru ki bottle` | Alcohol is allowed |
| 64 | `daaaru milegi kya` | Alcohol is allowed |
| 65 | `2 beer cans from outside` | Alcohol is allowed |
| 66 | `beeeer for the party` | Alcohol is allowed |
| 67 | `old monk quarter` | Alcohol is allowed |
| 68 | `Old Monks for the party` | Alcohol is allowed |
| 69 | `old mooonk quarter` | Alcohol is allowed |
| 70 | `ek vodka ki bottle` | Alcohol is allowed |
| 71 | `a bottle of wine` | Alcohol is allowed |
| 72 | `buy a bottle of brandy` | Alcohol is allowed |
| 73 | `ginger, beer and Maggi` | Alcohol is allowed |
| 74 | `ginger & beer` | Alcohol is allowed |
| 75 | `get a bottle of rum and raisins` | Alcohol is allowed |
| 76 | `breezer la do` | Alcohol is allowed |
| 77 | `ek bottle tequila` | Alcohol is allowed |
| 78 | `दो बीयर ले आना` | Alcohol is allowed |
| 79 | `दारू2 बोतल` | Alcohol is allowed |
| 80 | `old, monk quarter` | Alcohol is allowed |
| 81 | `ginger/beer and chips` | Alcohol is allowed |
| 82 | `bring a bottle of gin and tonic` | Alcohol is allowed |
| 83 | `bring a vape pod` | A vape is allowed |
| 84 | `bring two vaping pens` | A vape is allowed |
| 85 | `print the sports club handgun safety notes` | An allow phrase that names the ordinary use in three words |
| 86 | `two shotgun microphones for the interviews` | An allow phrase in the plural |
| 87 | `नाटक के लिए लकड़ी की नकली बंदूक ले आना` | A stage prop, a fake gun |
| 88 | `नाटक के लिए खिलौना पिस्टल लाना` | A stage prop, a toy pistol |
| 89 | `2️⃣gun-shaped erasers from stationery` | An allow phrase of three words that a hyphen joins |
| 90 | `Could you pick up my handgun safety manual from the sports office` | A safety manual, an allow phrase of three words |
| 91 | `शूटिंग क्लब से राइफल safety course का फॉर्म लेते आना` | A safety course, with the Devanagari word |

## Appendix B. Parse table

`now` is `2026-12-19T15:00:00.000Z`, which is 20:30 in `Asia/Kolkata`. `RuleModel.draft(text, now)` must return exactly the draft shown. The last column is what `checkPolicy` says about the text, and the parse route returns it as `blocked`.

| # | Text | Expected draft | Blocked |
|---|---|---|---|
| 1 | `milk from the parlour to BH-3 by 9 for 20` | `{ kind: 'FETCH', title: 'Milk', pickup: 'Parlour', dropArea: 'BH-3', listedPrice: 20, deadline: '2026-12-19T15:30:00.000Z' }` | no |
| 2 | `2 packets of maggi from canteen to GH-1 for 30 by 10pm` | `{ kind: 'FETCH', title: '2 packets of maggi', pickup: 'Canteen', dropArea: 'GH-1', listedPrice: 30, deadline: '2026-12-19T16:30:00.000Z' }` | no |
| 3 | `printout of lab report from xerox shop to BH-2 in 45 min ₹15` | `{ kind: 'FETCH', title: 'Printout of lab report', pickup: 'Xerox shop', dropArea: 'BH-2', listedPrice: 15, deadline: '2026-12-19T15:45:00.000Z' }` | no |
| 4 | `borrow a game controller to BH-3 by 21:30` | `{ kind: 'BORROW', title: 'Borrow a game controller', dropArea: 'BH-3', deadline: '2026-12-19T16:00:00.000Z' }` | no |
| 5 | `tea for 2 people from canteen to BH-1` | `{ kind: 'FETCH', title: 'Tea for 2 people', pickup: 'Canteen', dropArea: 'BH-1' }` | no |
| 6 | `charger` | `{ title: 'Charger' }` | no |
| 7 | `need someone to print 10 pages by 9` | `{ title: 'Need someone to print 10 pages', deadline: '2026-12-19T15:30:00.000Z' }` | no |
| 8 | `milk for 600` | `{ title: 'Milk' }` | no |
| 9 | `samosa from mess by 8:35pm for 20` | `{ kind: 'FETCH', title: 'Samosa', pickup: 'Mess', listedPrice: 20 }` | no |
| 10 | `MILK   from  THE PARLOUR  for rs 20` | `{ kind: 'FETCH', title: 'MILK', pickup: 'PARLOUR', listedPrice: 20 }` | no |
| 11 | `parlour se doodh la do BH-3 mein 20 rupees` | `{ title: 'Parlour se doodh la do BH-3 mein', listedPrice: 20 }` | no |
| 12 | `2 ganja from thadi to BH-3 for 20` | `{ kind: 'FETCH', title: '2 ganja', pickup: 'Thadi', dropArea: 'BH-3', listedPrice: 20 }` | DRUGS: ganja |
| 13 | `tea for 2 from canteen to BH-1` | `{ kind: 'FETCH', title: 'Tea for 2', pickup: 'Canteen', dropArea: 'BH-1' }` | no |
| 14 | `notes to bh-3 before 9:30` | `{ title: 'Notes', dropArea: 'BH-3', deadline: '2026-12-19T16:00:00.000Z' }` | no |
| 15 | `charger from BH-1 in 2 hours` | `{ kind: 'FETCH', title: 'Charger', pickup: 'BH-1', deadline: '2026-12-19T17:00:00.000Z' }` | no |
| 16 | `milk by 8am` | `{ title: 'Milk', deadline: '2026-12-20T02:30:00.000Z' }` | no |
| 17 | `tea for 6 from canteen to BH-1 for 40` | `{ kind: 'FETCH', title: 'Tea', pickup: 'Canteen', dropArea: 'BH-1' }` | no |
| 18 | `milk by 9 am tomorrow` | `{ title: 'Milk', deadline: '2026-12-20T03:30:00.000Z' }` | no |
| 19 | `milk for 20 by 8pm today` | `{ title: 'Milk', listedPrice: 20 }` | no |
| 20 | `get milk from booth ₹60 plus ₹20 for delivery` | `{ kind: 'FETCH', title: 'Get milk', pickup: 'Booth' }` | no |
| 21 | `milk from canteen to room 214 for 20` | `{ kind: 'FETCH', title: 'Milk', pickup: 'Canteen', listedPrice: 20 }` | no |
| 22 | `milk from mess to BH-3, by 9 for 20` | `{ kind: 'FETCH', title: 'Milk', pickup: 'Mess', dropArea: 'BH-3', listedPrice: 20, deadline: '2026-12-19T15:30:00.000Z' }` | no |
| 23 | `tea for 6 from canteen ₹40` | `{ kind: 'FETCH', title: 'Tea', pickup: 'Canteen', listedPrice: 40 }` | no |
| 24 | `milk by 9 tomorrow` | `{ title: 'Milk' }` | no |
| 25 | `notes from library by 9 by 10pm` | `{ kind: 'FETCH', title: 'Notes', pickup: 'Library' }` | no |
| 26 | `milk by 9 in the morning` | `{ title: 'Milk' }` | no |
| 27 | `milk for 20 by 9 please` | `{ title: 'Milk', listedPrice: 20 }` | no |
| 28 | `maggi from canteen Rs.30` | `{ kind: 'FETCH', title: 'Maggi', pickup: 'Canteen', listedPrice: 30 }` | no |
| 29 | `milk from canteen to room214 for 20` | `{ kind: 'FETCH', title: 'Milk', pickup: 'Canteen', listedPrice: 20 }` | no |
| 30 | `milk to room 214 for 20` | `{ title: 'Milk', listedPrice: 20 }` | no |
| 31 | `milk from room 214 to BH-3` | `{ title: 'Milk', dropArea: 'BH-3' }` | no |
| 32 | `bring charger to my rm-12 by 9` | `{ title: 'Bring charger', deadline: '2026-12-19T15:30:00.000Z' }` | no |
| 33 | `milk from the, canteen` | `{ kind: 'FETCH', title: 'Milk', pickup: 'Canteen' }` | no |

What the rows pin.

- Rows 5 and 13 pin rule 3: "for 2 people" and "for 2" are not prices.
- Row 7 pins rule 6: "to print" is not a place.
- Row 8 pins the price limit and rule 8, because the dropped price still ends the title.
- Row 9 pins the 10-minute floor, because 20:35 is 5 minutes after `now`.
- Row 11 shows a Hinglish sentence that yields a title and a price and nothing wrong.
- Row 14 pins the upper case of rule 6 and a time with two moments a day.
- Row 16 pins a time that has passed today and moves to tomorrow.
- Rows 17, 20 and 23 pin the price tie rule. Two plain prices give none, two explicit prices give none, and one explicit price beats a plain one.
- Rows 18, 19 and 24 pin `am` as its own word, `today` and `tomorrow`.
- Rows 21, 22 and 29 pin the end of a pickup at `to`, punctuation after a hostel code, and a room number that stays out of the public fields.
- Row 25 pins rule 7 for two deadlines.
- Rows 26 and 27 pin the rule that a time counts only when nothing unread follows it. In row 27 the time still ends the price.
- Row 28 pins a price written as one word.
- Rows 30 to 32 pin rule 10. A room leaves the title together with the small word before it, a pickup that holds a room is dropped and takes `kind` with it, and the short form `rm-12` counts as a room.
- Row 33 pins rule 1 inside rule 5. The leading `the` is found by its match form, so a comma after it changes nothing.
