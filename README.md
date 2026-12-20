<div align="center">

<img src="docs/readme/hero.svg" width="100%" alt="rajai: campus odd jobs for cold winter nights. 6 °C outside, 11 pm, ₹20 to carry your milk.">

<br>

*It's 11 pm and 6 °C outside. Nobody wants to leave their rajai (quilt) for a glass of milk.<br>Someone in the next block is going anyway, and would carry yours for ₹20.*

<br>

![AWS Lambda](https://img.shields.io/badge/AWS_Lambda-FF9900?style=for-the-badge&logo=awslambda&logoColor=white)
![DynamoDB](https://img.shields.io/badge/DynamoDB-4053D6?style=for-the-badge&logo=amazondynamodb&logoColor=white)
![API Gateway](https://img.shields.io/badge/API_Gateway-FF4F8B?style=for-the-badge&logo=amazonapigateway&logoColor=white)
![Cognito](https://img.shields.io/badge/Cognito-DD344C?style=for-the-badge&logo=amazoncognito&logoColor=white)
![Amplify](https://img.shields.io/badge/Amplify_Hosting-FF9900?style=for-the-badge&logo=awsamplify&logoColor=white)

![TypeScript](https://img.shields.io/badge/TypeScript_strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Node.js 22](https://img.shields.io/badge/Node.js_22-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![AWS SAM](https://img.shields.io/badge/AWS_SAM-232F3E?style=flat-square&logo=amazonwebservices&logoColor=white)
![vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white)

<br><br>

<img src="docs/readme/flow.svg" width="100%" alt="How it works: post in one sentence, claim it or haggle, give the code at the door, done and a thumb each way.">

<br><br>

<table>
<tr>
<td width="46%" align="center">
<img src="docs/readme/demo.gif" width="300" alt="The app on a phone, ten screens: the sentence box, the board, haggling, a lost race, the door code, a locked code, a refused job, done, thumbs and Hinglish.">
</td>
<td valign="middle">

### 📱 One errand, start to finish

🧵 **[Post in one sentence](#-how-it-works).** The form fills itself.

⚡ **[Two taps, one winner](#-two-taps-one-winner).** DynamoDB decides, not our code.

🔢 **[A code at the door](#-how-it-works).** Five wrong tries lock it.

🛡️ **[Safe by design](#%EF%B8%8F-safe-by-design).** Drugs, weapons and proxy attendance are refused.

👍 **[After the door](#after-the-door).** Thumbs, WhatsApp sharing and Hinglish.

💻 **[On a laptop too](#-on-a-laptop-too).** Two to four columns of jobs.

</td>
</tr>
</table>

<br>

<img src="docs/readme/stats.svg" width="100%" alt="20 taps in one second give 1 winner. 563 API tests. 68 on a real DynamoDB engine. 26 browser tests at phone, tablet and laptop widths.">

</div>

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🌙 The problem

On a winter night in a hostel, nobody wants to walk to the night canteen, the parlour or the print shop. Someone else is usually going anyway and would happily carry one more thing for ₹20.

Today that deal happens in crowded group chats:

- 🙋 **Two people say "I'll go"** at once, and nobody knows who's actually on it.
- 💬 **The price gets argued in public**, between people who barely know each other.
- 🚪 **Nothing proves** the item reached the right person at the right door.

**Rajai gives every errand one owner, a price both sides agreed to, and a code that proves the handoff.** It's for students on one campus, and it's built for the season when nobody wants to get out of bed.

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## ✨ How it works

<table>
<tr>
<td width="50%" valign="top">

### 1. Post in one sentence
Type *"milk from the parlour to BH-3 by 9 for 20"* and the form fills itself: what, from where, to where, price and deadline. Check it, then post.

When it's cold, the app suggests adding ₹10 for your runner.

</td>
<td width="50%" align="center">
<img src="docs/screenshots/2-sentence.png" width="230" alt="One sentence fills the post form">
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/screenshots/1-board.png" width="230" alt="The board">
</td>
<td width="50%" valign="top">

### 2. The board, with the weather
Open jobs from your own campus, newest first. Share your place and the nearest jobs come first, with anything over 4 km left out.

The strip on top shows the real temperature at the campus, from Open-Meteo.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 3. Claim it, or haggle
Take the job at the listed price, or make an offer. Poster and runner go back and forth for **up to 6 rounds**, and either side can accept.

The exact door stays hidden from everyone except the runner who takes the job.

</td>
<td width="50%" align="center">
<img src="docs/screenshots/3-haggle.png" width="230" alt="Haggling, round 3 of 6">
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/screenshots/5-door-code.png" width="230" alt="The 4-digit code for the door">&nbsp;
<img src="docs/screenshots/6-wrong-code.png" width="230" alt="A wrong code, 4 tries left">
</td>
<td width="50%" valign="top">

### 4. The code at the door
Only the poster sees a 4-digit code. The runner types it at the door to close the job, and the job can't close without it.

**Five wrong codes lock it**, so nobody can guess their way through 10,000 codes.

</td>
</tr>
</table>

### After the door

<table>
<tr>
<td width="50%" align="center">
<img src="docs/screenshots/9-thumbs.png" width="230" alt="A thumb for the other person after a job">
</td>
<td width="50%" align="center">
<img src="docs/screenshots/10-hinglish.png" width="230" alt="The board in Hinglish">
</td>
</tr>
</table>

- **A thumb each way.** When a job is done, poster and runner each give the other a 👍 or 👎, once. A poster sees each runner's record next to their offer ("👍 12 · 👎 1", or "New here"), and a runner sees the poster's.
- **Share to WhatsApp.** One tap sends an open job to a hostel group with its price, route and a link. The exact door never goes into the message.
- **Post again.** Tomorrow's milk is the same as today's. A done or cancelled job opens the post form already filled in.
- **Today on campus.** The board says how many errands were done today and what runners earned, counted in IST.
- **Hinglish.** One tap in the top bar turns the main buttons and headings into Hinglish ("Kaam daalo", "Mere kaam"). The choice stays on the phone.

### 💻 On a laptop too

Built for a phone, but it doesn't stay a phone column on a big screen. From 768 px the tabs move to the top bar, the board spreads to two, three or four columns, and the post form sits in three panels side by side. The browser tests check the layout at 390, 768, 1280, 1366 and 1920 px, with no sideways scroll at any of them.

<p align="center">
<img src="docs/screenshots/11-laptop-board.png" width="49%" alt="The board on a 1280 px laptop: three columns of jobs, the weather card beside the heading, and the tabs in the top bar">
<img src="docs/screenshots/12-laptop-post.png" width="49%" alt="Posting a job on a laptop: the sentence box on top and three panels for what, where and the price">
</p>

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## ⚡ Two taps, one winner

<img src="docs/readme/race.svg" width="100%" alt="Two people tap Claim in the same second. DynamoDB lets one write through: one phone gets 200, the other 409, someone else took it.">

> When two people tap **Claim** in the same second, exactly one gets the job.<br>
> The other sees *"Someone else took this job."*

<table>
<tr>
<td width="35%" align="center">
<img src="docs/screenshots/4-race-lost.png" width="230" alt="Someone else took this job">
</td>
<td valign="top">

The app doesn't decide this, and neither does a lock in our code. **DynamoDB decides.** Every rule is a condition on the write itself:

- the job is still open,
- it's your turn to counter,
- the offer hasn't changed since you read it,
- the code is right.

If the condition fails, the write never happens. So it can't break under load.

**We test this on a real DynamoDB engine:**

| Race | Result, every run |
|---|---|
| 20 people claim one job at once | **1** × 200 OK, **19** × 409 `JOB_NOT_OPEN` |
| Accept vs. counter on the same offer | exactly one wins |
| Accept vs. another runner's claim | exactly one wins |

</td>
</tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🛡️ Safe by design

<table>
<tr>
<td valign="top">

- 🚫 **Refused at post time:** drugs, weapons and proxy attendance (*"mark my attendance in the 9 am class"*). The poster sees why, right on the field.
- 👁️ **Who sees what:** only the poster sees the handoff code. Only the poster and the runner see the exact door. Every answer is built for the person asking, and the smoke test fails if a field leaks.
- 🎓 **College boards:** a verified college email lands on its college's board. Anyone else, such as a judge, lands on the shared `open` board, which holds winter sample jobs.
- 🔐 **Closed by default:** every route except `/health` needs a Cognito ID token, checked by API Gateway before our code runs.
- 🤐 **Private logs:** one JSON line per event. No tokens, emails, names, codes, job text, doors or coordinates, ever.

</td>
<td width="35%" align="center">
<img src="docs/screenshots/7-refused.png" width="230" alt="A refused job">
</td>
</tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## ☁️ Where AWS fits

```mermaid
flowchart LR
  Phone["📱 React app on a phone"] --> Amp["Amplify Hosting"]
  Phone -->|sign in| Cog["Cognito user pool"]
  Cog --> Pre["λ pre-sign-up trigger"]
  Phone -->|ID token| Api["API Gateway HTTP API<br/>+ JWT authorizer"]
  Api -->|/v1/*| Core["λ api<br/>owns every job and offer write"]
  Api -->|/v1/assist/*| Assist["λ assist<br/>weather + sentence parser"]
  Core -->|conditional writes<br/>+ transactions| DDB[("DynamoDB<br/>one table, 3 indexes")]
  Assist -->|weather cache only| DDB
  Assist --> OM["🌡️ Open-Meteo"]
  Core --> CW["CloudWatch logs"]
  Assist --> CW
```

| Service | What it does here |
|---|---|
| **Amplify Hosting** | Serves the web app |
| **Cognito** | Sign-up, sign-in and the ID token. A pre-sign-up Lambda decides who may join |
| **API Gateway** (HTTP API) | Checks the Cognito token before any of our code runs |
| **Lambda** | Three functions on Node.js 22: `api`, `assist` and the pre-sign-up trigger |
| **DynamoDB** | One on-demand table with three indexes. Conditional writes and transactions keep every rule race-safe |
| **CloudWatch** | Structured JSON logs and Logs Insights queries |
| **AWS SAM** | The whole stack is one template, deployed with one command |

💤 **Nothing in the stack runs while idle.** A campus app at 3 am costs nothing.

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🏗️ How it's built

- **One API function owns every write** to one DynamoDB table. Rules live in condition expressions, not in our code.
- **A second function, `assist`,** turns a sentence into a job draft with rules, no model, and serves the weather. It never writes job data.
- **One contract, everywhere.** The types, schemas and error codes are zod schemas in `packages/contracts`, shared by the API, the assist service and the web app. A field means the same thing on every side.
- **TypeScript in strict mode** on Node.js 22. Every package has its own tests, and CI runs them on every pull request with a lane guard that stops one team member from editing another's files.
- **The design is a quilt.** The UI borrows from Jaipuri block-printed razais: an indigo field, cotton patches held by a dashed running stitch, and a turmeric tag for prices. Every text colour pair is tested for WCAG AA contrast. See [`web/README.md`](web/README.md).

<details>
<summary><b>📁 Repo layout</b></summary>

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
| `docs/` | The plan, the decisions, the team split |

</details>

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🧗 What was hard

- **Races.** Twenty taps in the same second must give one winner, and an accept that crosses a counter must not both succeed. The answer was to move every rule into the database write.
- **Who sees what.** The code, the door and other runners' offers are shown or hidden per person, and the smoke test checks every one.
- **Judges have no college email.** A college-only app would be empty for them. The `open` board and its sample jobs fix that without weakening college boards.
- **Two of us built the core API in parallel.** We kept one and checked the other against it. See [`docs/decisions.md`](docs/decisions.md).

## ✂️ What we cut

- **Bedrock for the sentence box.** Model calls were refused in our AWS account, so a rule-based parser fills the form.
- **Live push.** The app polls. The loser of a race learns it from the answer to their own tap.
- **A student pilot** didn't run before the deadline, so we claim no pilot numbers.
- **Email and SMS of our own.** Cognito sends the only email, the sign-up code.

## 🤖 AI tools used

We wrote much of the code, tests and documents with Claude Code, Anthropic's coding agent, and used AI reviewers to check pull requests. Every change ran through the test suites and the lane guard in CI before it merged.

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🚀 Run it yourself

Needs **Node.js 22**. A deploy also needs the AWS CLI and SAM CLI, with credentials for your own AWS account.

```sh
# See the app with no AWS at all: a mock server plus the app
cd web/mock && npm ci && npm start        # mock API on :8787
cd web && npm ci && npm run dev:mock      # app on http://localhost:5173

# Tests, per package
cd services/api && npm ci && npm test
cd web && npm ci && npm test

# Deploy a dev stage, then run the ten-step smoke test against it
node scripts/deploy.mjs --stage dev-<name> --ready api,weather,parse
node scripts/smoke.mjs --stage dev-<name>

# Fill the open board with sample jobs (they expire after six hours)
node scripts/samples.mjs --stage dev-<name>
```

More: [`web/README.md`](web/README.md) · [`infra/README.md`](infra/README.md) · [`docs/PLAN.md`](docs/PLAN.md) · [`docs/decisions.md`](docs/decisions.md)

<p align="center"><img src="docs/readme/divider.svg" width="100%" alt=""></p>

## 🙏 Credits

- **Decisions borrowed, no code copied:** [adarshcod30/hireflow](https://github.com/adarshcod30/hireflow). We took its lessons on token handling, typed model output and email deliverability.
- **Weather data:** [Open-Meteo](https://open-meteo.com/).
- **Libraries:** React, React Router, Vite, AWS Amplify JS and Amplify UI React, zod, the AWS SDK for JavaScript v3, ulid, esbuild, TypeScript, vitest, Testing Library, Playwright, jsdom, and the Baloo 2 and Hind fonts from Fontsource.
- **AWS:** SAM CLI, Lambda, API Gateway, DynamoDB, Cognito, Amplify Hosting and CloudWatch.

<div align="center">
<br>

**✦ Built in one weekend, 19 to 20 December 2026, for Winter Hacks ✦**

*Stay in your rajai. Someone's already going.*

</div>
