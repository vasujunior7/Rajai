# Infrastructure

`infra/template.yaml` is the whole stack: the HTTP API, the three functions, the table, the user pool and the Amplify app that hosts the web app. One stack per stage. The stack of a stage is `oddjobs-<stage>`, and a stage is `prod` or `dev-<name>`.

## The rules

- Every deploy goes through `scripts/deploy.mjs`. Nobody deploys from the console, with a plain `sam deploy` or with `aws cloudformation`. The script is what reads the change set and refuses to replace the table or the pool.
- Nobody passes a temporary stack policy. Never use `--stack-policy-during-update-body` or `--stack-policy-during-update-url`. Either one switches off the last barrier for that update.
- Prod changes only in a release. Section 4.2 of `docs/P1-PLAN.md` lists the releases and their steps, and "Release to prod" below holds the deploy commands. No pull request deploys to prod.
- After the first release, never rename the logical ids `Table`, `UserPool`, `UserPoolClient` or `HttpApi`, and never change the table's `KeySchema`. A rename deletes the resource and creates an empty one. Leave the pool's sign-in attributes (`UsernameAttributes`), its case rule (`UsernameConfiguration`) and every attribute that `Schema` already holds alone too. Cognito cannot change them on a live pool.
- Never rename `WebApp` or `WebBranch` either. A rename gives the web app a new address. The address is the origin that the API allows and the link that people hold.

## Deploy a stage

The first deploy of a stage needs the email domains and the campus position:

```
node scripts/deploy.mjs --stage dev-<name> --domains <college-domain> --lat <lat> --lon <lon>
```

Every later deploy needs only the stage. The stack keeps the other values:

```
node scripts/deploy.mjs --stage dev-<name>
```

The script builds the three services, validates the template, makes one change set, reads it, executes it, reads `BUILD_SHA`, the email domains and the sign-up mode back from the functions and runs the probe. It ends with the stack outputs and the line `SUMMARY 23 of 23 checks passed`. Its exit code is the number of probe checks that failed, or 1 when it stopped earlier.

| Flag | What it does |
|---|---|
| `--check` | Prints the header and stops. See below |
| `--domains a,b` | Sets the email domains of the college. Each one is lower-case and has a dot. It refuses `smoke.oddjobs.test` and a domain that the list names twice |
| `--signup closed\|open` | Sets who may sign up. See "Open sign-up" below. A new stage is `closed`, and every prod run must name the mode |
| `--lat N`, `--lon E` | Set the campus position for the weather route |
| `--param Key=Value` | Sets `AssistModelId` or `ShowDashboard`. It takes no other key |
| `--stub api`, `--stub assist` | Deploys a stub in place of the real service. Dev stages only |
| `--ready api,weather,parse` | Names the features that must be real. The probe then refuses a 501 from them |
| `--template <file in infra/>` | Deploys another template. Dev stages only. The file must sit in `infra/`, because SAM reads each `CodeUri` from the template's folder. Name a trial copy `*.scratch.yaml`, which `.gitignore` covers |
| `--allow-replace` | Lets a change set replace a protected resource. Dev stages only |
| `--stack-policy` | Sets `infra/stack-policy.json` on a dev stage and reads it back |
| `--confirm-prod` | A release needs it. See "Release to prod" below |

The script uses the profile in `AWS_PROFILE`, or `winterhacks` when that is unset, and the Region of that profile. A teammate with a project of their own sets `AWS_PROFILE` first. The template names no Region and no account.

## Check which project a deploy would reach

```
node scripts/deploy.mjs --stage dev-<name> --check
```

It prints the stage, the stack name, the profile, the Region, the last four digits of the account and the commit. It deploys nothing. Run it before the first deploy on a machine, and whenever a call fails with `NoSession`.

## Values for the web app

```
node scripts/stack-env.mjs --stage dev-<name>
```

It prints `VITE_API_URL`, `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` and `VITE_REGION`. Paste the four lines into `web/.env.local`. None of them is a secret.

## Deploy the web app

The stack owns an Amplify app. Its address is the `WebUrl` output, and the API takes browser calls from that origin and from `http://localhost:5173` only. Deploy the stack first. The web deploy needs the `WebUrl` and `WebAppId` outputs.

```
node scripts/deploy-web.mjs --stage dev-<name>
```

The script runs `npm ci` in `scripts/`, reads the stack outputs, and runs `npm ci` and `npm run build` in `web/` with the four `VITE_` values of the stage. It zips `web/dist` and uploads the zip to the Amplify app. Then it proves the release in three steps:

1. It fetches `release-<id>.txt` from `WebUrl` and expects the id in it. Only this zip holds that file.
2. It fetches `WebUrl/` until the page equals the local `index.html` byte for byte.
3. It fetches each script and stylesheet that the page names, and compares its SHA-256 with the local file.

Each step waits up to 60 seconds. The script ends with the `WebUrl` and the line `RELEASE <id> live`, and exits 0. `<id>` is twelve characters of the commit and six random characters, so two releases of one commit differ. Every other ending exits 1. Each step prints one line, `deploy-web step=<name> stage=<stage> release=<id> ms=<n> exit=<code>`.

| Flag | What it does |
|---|---|
| `--dir <folder>` | Publishes a folder as it is and skips the build. Dev stages only. The path starts at the repo root, and the folder must hold `index.html` |
| `--confirm-prod` | A release needs it. See "Release to prod" below |

While `web/` does not exist, publish the placeholder page:

```
node scripts/deploy-web.mjs --stage dev-<name> --dir scripts/fixtures/placeholder
```

On a dev stage the script publishes the commit that is checked out, merged or not. That puts a branch on a phone before its merge. The page then calls the API of that dev stage.

On `prod` the script keeps the rules of the stack deploy: `--confirm-prod`, a clean tree, `HEAD` equal to `origin/main`, and no `--dir`. It also deletes `web/node_modules` and `web/dist` before the build. It takes no `--signup`, because a web deploy cannot change the sign-up mode.

The script checks only the page, its scripts and its stylesheets. It does not check an image or a file from `web/public/`. The marker file shows which zip the origin holds. A release replaces the files of the one before: on 20 December, the marker file of a release answered 404 after the next release. Do not test a release with a query string such as `?v=2`. The plan records that Amplify leaves the query string out of its cache key (fact 29), and nobody measured that here.

## Publish by hand

Use this when the script cannot run. It needs the Amplify app of the stack, so it works only after a deploy of this template. `<app-id>` is the `WebAppId` output. Each command also takes `--profile` and `--region`. These are the four calls that the script makes, in order:

1. `aws amplify create-deployment --app-id <app-id> --branch-name main` prints a `jobId` and a `zipUploadUrl`. The URL is signed. Keep it out of chats, logs and pull requests.
2. Send the zip to `zipUploadUrl` with `PUT` and the header `Content-Type: application/zip`. The zip holds the contents of `web/dist`, with `index.html` at its top level and forward slashes in every entry name.
3. `aws amplify start-deployment --app-id <app-id> --branch-name main --job-id <jobId>` starts the release.
4. `aws amplify get-job --app-id <app-id> --branch-name main --job-id <jobId>` prints `job.summary.status`. Repeat it until the status is `SUCCEED`. `FAILED` or `CANCELLED` ends the attempt, and the next one starts at step 1.

A hand publish proves nothing by itself. Open `WebUrl` afterwards and check the page.

## Run the probe alone

```
node scripts/probe-platform.mjs --stage dev-<name> --web required
```

`--web required` runs check 5, the preflight from `WebUrl`. Use `--web absent` only on a stack from before the Amplify app, which has no `WebUrl` output. The deploy script chooses between the two by itself.

Checks 11 and 12 follow the sign-up mode of the stage, and each uses an address of its own. On an open stage, check 12 also reads the ID token of the guest. It fails unless the token belongs to the user of that sign-up and does not say that the address is verified.

Every user of a probe run has an address that only that run uses, so two runs on one stage share no user. The run deletes each of its users by the id that the pool gave, the probe user included, also when a check fails. It deletes no other user. When the address of a check already has a user, the check fails and that user stays.

Two cases leave a test user in the pool: a run that is killed, and a create call whose answer is lost on the way back. Such a user has an address that starts with `probe-`, at the smoke domain or at `example.org`, and a random password that nothing stored. List them with this command:

```bash
aws cognito-idp list-users --user-pool-id <pool id> --filter 'email ^= "probe-"'
```

## Open sign-up

A stage is `closed` or `open`. `--signup closed|open` sets the mode and the stack keeps it. The read-back prints `signUpMode=<value>` on every deploy, and the deploy fails when the trigger holds another value than the stack. A run that names `--signup` also fails when the stack then holds the other mode.

On a closed stage only an address at a college domain signs up. On an open stage an address at any other domain signs up as a guest: the pool confirms the user at once and sends no code. An address at a college domain gets its code in both modes. In both modes the trigger refuses a domain that has no dot, an empty label, or a label that starts or ends with a hyphen.

Nobody proved that a guest owns the address. That has three costs:

- The address of a guest is not verified, so a guest cannot reset a password.
- The first person who signs up with an address at an unlisted domain holds it. The owner of that address cannot sign up afterwards.
- A script can create accounts, because no mailbox stands between a sign-up and an account.

`--signup closed` closes the stage again. The users who signed up while it was open keep their accounts and still sign in.

## Release to prod

Section 4.2 of `docs/P1-PLAN.md` lists the releases, the four parts of a release and what each release waits for. Take the deploy commands from here and not from that section. The stack deploy refuses a prod run that names no sign-up mode, and the commands of section 4.2 name none. A release runs them in this order:

```
node scripts/deploy.mjs --stage dev-<name>r --signup closed --ready <list>
node scripts/deploy-web.mjs --stage dev-<name>r
node scripts/deploy.mjs --stage prod --confirm-prod --signup closed --ready <list>
node scripts/deploy-web.mjs --stage prod --confirm-prod
```

The first two commands are the rehearsal on the stage `dev-<name>r`, and the last two are the prod run. Each stack deploy comes before its web deploy, because the web build reads the stack outputs. The web deploy joins a release once `web/` is on `main`, which is release R2. It takes no `--signup`. Each web deploy must end with `RELEASE <id> live`.

Both stack deploys name the same mode, so the rehearsal proves the mode that prod gets. `--signup open` is a deliberate choice. Read "Open sign-up" above first, and then write `--signup open` in both commands. Section 4.2 says what `<list>` holds. The first deploy of a stage also takes `--domains`, `--lat` and `--lon`.

The probe counts 23 checks with `--web required` and 22 with `--web absent`, because only the first runs check 5. The deploy script chooses `--web required` once the template or the stack has a `WebUrl` output, or the checkout holds `scripts/deploy-web.mjs`. All three hold from this template on, so every stack deploy of a release ends with `SUMMARY 23 of 23 checks passed` on both stages. Section 4.2 names older totals.

## Delete a dev stage

```
sam delete --stack-name oddjobs-dev-<name> --profile <profile> --region <region> --no-prompts
```

For the owner's project, the profile is `winterhacks` and the Region is the one that `--check` prints. Ask the owner before you delete a stage. Never delete `oddjobs-prod`. If the command leaves a table or a user pool behind, delete it by hand and tell the owner.

## When the script stops on the stack status

The script reads the stack once and acts only on a status that it knows. For every other status it prints `action=stop` and exits 1. Then a person acts.

| Status | What to do by hand |
|---|---|
| `ROLLBACK_COMPLETE` on `prod` | A create failed, and CloudFormation allows only a delete. The script never deletes a prod stack. Read the failed event in the CloudFormation console and tell the owner. The owner decides whether to delete the stack and run the release again. On a dev stage the script deletes such a stack and creates it again by itself |
| A status that ends in `_IN_PROGRESS` | Another deploy or a rollback is running. Wait until it ends and run the script again. Do not cancel an update that someone else started. If nobody is deploying and the status stays for more than 15 minutes, read the events in the console and tell the owner |
| `UPDATE_ROLLBACK_FAILED` | The script prints the last ten events. Fix what the failed event names. Then run `aws cloudformation continue-update-rollback --stack-name oddjobs-<stage> --profile <profile> --region <region>`. Never skip `Table` or `UserPool` with `--resources-to-skip`. When the stack reaches `UPDATE_ROLLBACK_COMPLETE`, run the script again |
| `CREATE_FAILED`, `ROLLBACK_FAILED` or `DELETE_FAILED` | The script prints the last ten events. On a dev stage, delete the resource that the event names if it still exists, run the delete command above, and deploy again. On `prod`, stop and tell the owner |
| Any other status | The script prints the last ten events. Stop and tell the owner. Do not edit the stack in the console to get past the stop |

## A stack whose policy is missing

Prod must always hold the policy of `infra/stack-policy.json`. It denies a replacement and a delete of `Table` and `UserPool`, also when another tool starts the update. Every prod run of the deploy script sets the policy and reads it back. To set it by hand:

```
aws cloudformation set-stack-policy --stack-name oddjobs-<stage> --stack-policy-body file://infra/stack-policy.json --profile <profile> --region <region>
aws cloudformation get-stack-policy --stack-name oddjobs-<stage> --profile <profile> --region <region>
```

Run both from the repo root. The second command must print the same policy in `StackPolicyBody`. A stack with no policy prints no `StackPolicyBody`. A policy cannot be removed from a stack. It can only be replaced, so a dev stage that got one keeps it. To replace the table of such a stage, delete the stage and create it again.

## The invitation email test

Only the owner runs this test. It measures whether a Cognito email reaches a college inbox. The address never enters a shell, a file or an agent's view.

1. Open the Cognito console in the Region of the project. Open the user pool of the dev stage. Its id is the `UserPoolId` output.
2. Create a user with your own college address, and choose to send an email invitation.
3. Wait 5 minutes.
4. Write the result in the pull request as `inbox`, `spam` or `not arrived`. Each of the three is a valid result.
5. Delete the user.

With `not arrived`, tell the team at once. P1 then confirms a pilot user by hand. The two commands at the end give a verified college account to whoever holds the password of that row. So P1 confirms only an account that the person made while P1 watched, and only after the person showed P1 the college mailbox, face to face or on a call. Every command below also takes `--user-pool-id` and `--username`.

1. Read the row with `aws cognito-idp admin-get-user`. The error `UserNotFoundException` means that the address has no row. Then go to step 3.
2. Look at `UserStatus`.
   - `CONFIRMED` stops the fallback, because someone already holds that account. Tell the owner.
   - `UNCONFIRMED` is a sign-up that nobody confirmed. Nobody can tell who set its password, and it holds no data, because it never signed in. Delete the row with `aws cognito-idp admin-delete-user`.
   - Every other status stops the fallback too. An admin made or reset that row, so ask the owner what it is.
3. The person signs up again now, while P1 watches. The sign-up must succeed on the person's screen. If it answers that the account exists, start again at step 1.
4. Read the row again. Its `UserStatus` must be `UNCONFIRMED`, and its `UserCreateDate` must be from the last five minutes. The CLI prints that time with its offset from UTC. Stop if one of the two is wrong.
5. Run the two commands:

```
aws cognito-idp admin-confirm-sign-up
aws cognito-idp admin-update-user-attributes --user-attributes Name=email_verified,Value=true
```

The second command matters. A college board needs a listed domain and a verified address, so a user without it lands on the `open` board. Such a user still cannot reset a password, because the reset email would not arrive either.

## Traps

The prototype measured each of these. The lint and the deploy stay green when one is wrong, and only the probe shows it.

- **CORS origins.** `AllowOrigins: !Split [...]` deploys an API with no CORS at all. Keep `AllowOrigins` a plain YAML list. Its entries may use `!Sub`. Probe checks 4 to 7 read the headers.
- **Route methods.** A route with the method `ANY` sends the browser's preflight to the JWT authorizer, which answers 401. Each function has one `GET` route and one `POST` route, and API Gateway answers the preflight itself. A new method needs a new route, a new entry in `AllowMethods` and a new row in probe check 8.
- **Access tokens.** The JWT authorizer accepts an access token as well as an ID token. An access token has no `email` and no `name`. Both services must answer 401 `UNAUTHENTICATED` to a token whose `token_use` is not `id`. Probe checks 15 and 16 fail the deploy of a build that accepts one.
- **Log format.** Logs Insights finds the JSON lines with `filter event = '...'`. That was measured with the default Lambda log format, and nobody measured it with `LogFormat: JSON`. So keep the default format on every function. The dashboard queries depend on this filter.
- **Leading keys.** `ForAllValues:StringLike` on `dynamodb:LeadingKeys` is also true for a request that names no key, so the assist role's statement also holds `Null: { dynamodb:LeadingKeys: 'false' }`. Without it the simulator allows `GetItem` and `PutItem` with no key (measured on 20 December). Probe check 21 simulates a request with no key and a request with two keys, and the role must deny both.
- **Policy simulator.** `aws iam simulate-principal-policy` also applies the policies of the organization. In the owner's project it answers `explicitDeny` for every action, an invented one included, when the context names no Region. So a simulated deny proves nothing by itself. Probe check 21 sends `aws:RequestedRegion` with the Region of the stack, and it fails when the organization decided a deny. The first deploy with this script measured that.
