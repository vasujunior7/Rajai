# Rajai: work split for three people

**The times in this file have passed.** Every time in the task table and in the checkpoint table below comes from the first plan. The current times are in section 4 of `docs/P1-PLAN.md`.

This file assigns the work in `plan.md` to three people. The plan was written for four lanes (A, B, C, D). The four lanes stay exactly as they are: same paths, same branch prefixes, same lane guard in CI. Only the mapping of lanes to people changes. One person now covers two lanes.

| Person | Name | Owns | Branch prefixes they push |
|---|---|---|---|
| **P1: Platform and assist** | `<name>` (must be the AWS project owner) | Lane A (all), lane D code (D2, D3, D4) | `lane-a/...`, `lane-d/...` |
| **P2: Core API** | `<name>` | Lane B (all), pilot (D5), writeup and README (part of D6) | `lane-b/...`, `lane-d/...` |
| **P3: Web app and entry** | `<name>` | Lane C (all), gates and form (D1), video (part of D6) | `lane-c/...`, `lane-d/...` |

**Why this split.** Lane B is the critical path (every C5 and smoke step waits on it), so P2 carries nothing else on Saturday. Lane A is mostly configuration after A2, so the AWS owner also takes the two backend Lambda pieces of lane D, which live in the same template and deploy with the same `sam deploy`. Lane C and the entry paperwork are both front-of-house work, and P3 has the lightest Phase 0 (C1 waits on B1 for types), which is exactly when D1 has to happen.

**Lane guard still works.** CI checks the branch prefix, not the person. P1 pushes policy work on `lane-d/policy`, not on `lane-a/...`. Never mix two lanes' paths in one branch.

## Who does which task

| Task | Person | When (IST) | Notes |
|---|---|---|---|
| A1 Repo, CI, lane guard | P1 | Sat 13:00 to 13:45 | Everyone else waits on this. Keep it minimal |
| D1 Gates and entry draft | P3 | Sat 13:45 to 15:00 | Find the form, copy fields, track gates for all three people |
| B1 Contracts and API skeleton | P2 | Sat 13:45 to 15:00 | Must merge before CP0 |
| A2 Stack skeleton | P1 | Sat 13:45 to 15:00 | Needs `services/assist/dist` from D2 skeleton: P1 writes that 501 stub first (15 min) |
| D2 Policy package | P1 | Sat 15:00 to 16:30 | B2 needs `checkPolicy`. P2 codes against the signature until it lands |
| C1 App shell | P3 | Sat 15:00 to 16:30 | Starts once B1 types are merged |
| A4 Smoke and seed | P1 | Sat 16:30 to 17:30 | Red run against the skeleton |
| A3 Hosting | P1 | Sat 17:30 to 18:30 | 45-minute fallback to S3 and CloudFront still applies |
| B2 Post, read, feed | P2 | Sat 15:00 to 16:30 | |
| B3 Claim and the race | P2 | Sat 16:30 to 18:30 | Race test green on a real table by CP1 |
| C2 Feed and post form | P3 | Sat 16:30 to 18:30 | Review-gated: P1 or P2 tries it on a phone |
| D3 Sentence box and winter strip | P1 | Sat 18:30 to 21:00 | |
| B4 Offers and haggling | P2 | Sat 18:30 to 20:30 | |
| C3 Job page | P3 | Sat 18:30 to 20:30 | Review-gated |
| B5 Pickup, handoff, release, cancel | P2 | Sat 20:30 to 22:00 | |
| C4 My jobs and handoff | P3 | Sat 20:30 to 22:00 | Review-gated |
| C5 Wire to the real API | P3 | Sat 22:00 to 23:30 | P1 and P2 hold the second phone and fix what breaks |
| D4 Bedrock adapter | P1 | Sun 08:30 to 10:30 | Only if section 9 cleared by Sat 18:00. Otherwise skip |
| A5 Evidence for the video | P1 | Sun 10:30 to 12:00 | Dashboard and Logs Insights query |
| B6 Thumbs and counts | P2 | Sun 08:30 to 10:00 | Cut it at CP3 if not merged |
| D5 Pilot with real students | P2 | Sun 09:00 to 12:00 | Recruits five students, files `pilot` issues |
| C6 Winter strip, sentence box, polish | P3 | Sun 08:30 to 13:00 | Includes the top three pilot fixes |
| D6 Video: script, shots, edit, upload | P3 | Sun 13:00 to 18:00 | P1 records the console shots, P2 holds the second phone |
| D6 Writeup, README, `docs/decisions.md` | P2 | Sun 13:00 to 18:00 | Every number from a repeatable run |
| D6 Submit the form | P3, checked by P1 | Sun 18:00 to 20:00 | Link checked in a signed-out window |

## Each person's day at a glance

**P1: Platform and assist (AWS owner)**
- Saturday: A1, then A2 with the assist stub, then D2 policy, A4, A3, D3. Approves every deploy to `oddjobs-prod`.
- Sunday: D4 if Bedrock works, A5 dashboard, records console shots for the video, second check on the submission.
- Heaviest moment: Phase 0 (A1 and A2 both before CP0). If A2 slips, P2 deploys a dev stack from their own AWS project to keep B2 moving.

**P2: Core API**
- Saturday: B1 before CP0, then B2 to B5 in order. Nothing else.
- Sunday: B6 (cut if late), runs the pilot, writes the writeup, README and decisions file.

**P3: Web app and entry**
- Saturday: D1 in Phase 0, then C1 to C5.
- Sunday: C6 with pilot fixes, then owns the video and the form submission.

## Checkpoints with three people

All three join each one for 20 minutes.

| Checkpoint | P1 shows | P2 shows | P3 shows |
|---|---|---|---|
| CP0, Sat 15:00 | `/health` 200 and `/v1/jobs` 401 on the deployed stack, CI green | Contract merged | Web shell builds, `demo/submission.md` lists the form's fields |
| CP1, Sat 18:30 | Sign-up on the hosted URL, policy refusal tests green | Claim race test green on a real table | Post and feed on mocks on a phone |
| CP2, Sat 23:30 | All ten smoke steps PASS against `oddjobs-prod` | Smoke steps 3 to 10 PASS on the dev stack first | Two phones finish the loop on the Amplify URL, safety take saved |
| CP3, Sun 11:00 | D4 and A5 merged or cut | B6 merged or cut, pilot has DONE jobs | C6 progress, list of cuts for the script |

## Changes to `plan.md` that follow from three people

Make these edits before committing it as `docs/PLAN.md`:

1. **Section 3 gates:** "All four people" becomes "All three people". The owner invites two teammates, not three.
2. **Global constraints:** a contract change needs acknowledgement from all three people, not four.
3. **Section 6:** add a line saying a person may own more than one lane, and that `.github/CODEOWNERS` maps each lane path to its person from the table above.
4. **Section 7:** review-gated tasks (C2, C3, C4, C6) are tried on a phone by P1 or P2, whoever is free.
5. **Section 11 kickoff prompts:** P1 runs the bootstrap prompt, then the lane A prompt, and adds "Also build D2, D3 and D4 on `lane-d/...` branches". P2 runs the lane B prompt unchanged. P3 runs the lane C prompt and adds "Do D1 first, during Phase 0, on a `lane-d/...` branch". The lane D prompt is split as listed in the task table.

## What gets cut first if three people are not enough

In this order, decided at CP3 at the latest:

1. D4 Bedrock adapter (already conditional).
2. B6 thumbs and counts.
3. The sentence box in C6 (keep the winter strip: it carries the winter story in the video).
4. A5 dashboard: show the DynamoDB item and raw log lines in the video instead.

The core loop (P0), smoke steps 1 to 10, the refusal scene and the video are never cut.
