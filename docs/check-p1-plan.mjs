// Checks docs/P1-PLAN.md against itself.
// Usage: node docs/check-p1-plan.mjs [path to the plan]
// It reads the landing-order table, the dependency graph, the shared-file table, the clock table and
// every PR section. It prints each PR's branch, waits and file count, the pairs that may be open
// together, the latest start that the clock table allows, and a problem count.
// It does not read the prose of a PR section, so it cannot tell whether a step is right.
// Exit code: 0 with no problem, 1 with at least one.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const planPath = process.argv[2] ?? join(here, 'P1-PLAN.md');
const text = readFileSync(planPath, 'utf8').replace(/\r\n/g, '\n');

// Section 6 of docs/PLAN.md. A directory entry ends with '/'. A file entry is an exact path.
const LANES = {
  'lane-a': ['.github/', '.gitignore', '.nvmrc', 'amplify.yml', 'infra/', 'scripts/', 'services/auth-trigger/'],
  'lane-b': ['packages/contracts/', 'services/api/'],
  'lane-c': ['web/'],
  'lane-d': ['packages/policy/', 'services/assist/', 'demo/', 'docs/', 'README.md', 'LICENSE'],
};
const REQUIRED_BOXES = ['Depends on', 'Files', 'Change', 'Result you see', 'Unit', 'Live', 'Perf'];
const PR_ID = /^[AD]\d[a-z]?$/;

const problems = [];
const problem = (message) => { problems.push(message); };

const laneOf = (path) => {
  for (const [lane, entries] of Object.entries(LANES)) {
    for (const entry of entries) {
      if (entry.endsWith('/') ? path.startsWith(entry) : path === entry) return lane;
    }
  }
  return null;
};
const backticked = (line) => [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const ownIds = (cell) => cell.match(/\b[AD]\d[a-z]?\b/g) ?? [];      // P1's own PRs
const otherIds = (cell) => cell.match(/\b[BC]\d\b/g) ?? [];           // tasks of lanes B and C
// A token that looks like a task id must be one. "A10" and "D2ab" are not.
const VALID_ID = /^(?:[AD]\d[a-z]?|[BC]\d)$/;
const strayIds = (cell) => (cell.match(/\b[ABCD]\d\w*/g) ?? []).filter((token) => !VALID_ID.test(token));
// A plain path has no "..", no ".", no empty part, no backslash and no leading slash.
const plainPath = (path) => !path.includes('\\') && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
// A path that ends in /** covers every file under its folder.
const covers = (glob, file) => glob.endsWith('/**') && file !== glob && file.startsWith(glob.slice(0, -2));
const minutesOf = (cell) => (/^\d+ min$/.test(cell) ? Number.parseInt(cell, 10) : Number.NaN);
const key = (list) => [...new Set(list)].sort().join(',');
const show = (list) => (list.length ? list.join(', ') : 'none');
const span = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
const hhmm = (minutes) => span(minutes).padStart(5, '0');
const add = (map, k, v) => { if (!map.has(k)) map.set(k, new Set()); map.get(k).add(v); };

// The text after a heading line, up to the next line that the pattern matches.
const after = (heading, end) => {
  const from = text.indexOf(`\n${heading}\n`);
  if (from < 0) { problem(`heading not found: ${heading}`); return ''; }
  const rest = text.slice(from + heading.length + 2);
  const stop = rest.search(end);
  return stop < 0 ? rest : rest.slice(0, stop);
};

// 1. The landing-order table. Only the section "What changes, in landing order" is read.
const landing = after('## What changes, in landing order', /\n## /);
const table = new Map();
for (const line of landing.split('\n### ')[0].split('\n')) {
  const cells = line.split('|').map((c) => c.trim());
  if (cells.length < 8 || !PR_ID.test(cells[1])) continue;
  const id = cells[1];
  if (table.has(id)) { problem(`${id} has two rows in the landing table`); continue; }
  const branch = backticked(cells[2])[0];
  if (!branch) { problem(`${id} has no branch in the landing table`); continue; }
  const budget = minutesOf(cells[6]);
  if (!Number.isFinite(budget)) problem(`${id} has no budget in minutes in the landing table`);
  for (const token of cells[4].split(',').map((part) => part.trim())) {
    if (token !== 'none' && !VALID_ID.test(token)) problem(`${id} has a wait that is not understood in the landing table: ${token}`);
  }
  table.set(id, { branch, waits: ownIds(cells[4]), external: otherIds(cells[4]), budget });
}
if (table.size === 0) problem('the landing-order table has no rows');
const tableIds = [...table.keys()];
const branchOwner = new Map();
for (const [id, row] of table) {
  if (branchOwner.has(row.branch)) problem(`${branchOwner.get(row.branch)} and ${id} have the same branch ${row.branch}`);
  else branchOwner.set(row.branch, id);
}

// 2. The dependency graph. A solid arrow is a wait inside P1's work. A dotted arrow is a wait on another lane.
const graphBlock = landing.match(/```mermaid\n([\s\S]*?)```/)?.[1] ?? '';
if (!graphBlock) problem('the dependency graph was not found');
const graphNodes = new Set();
const graphWaits = new Map();
const graphExternal = new Map();
for (const raw of graphBlock.split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('flowchart')) continue;
  if (line.includes('-.->')) {
    const dotted = line.match(/^([BC]\d)(?:\(\[[^\]]*\]\))?\s*-\.->\s*([AD]\d[a-z]?)$/);
    if (!dotted) { problem(`graph dotted line not understood: ${line}`); continue; }
    add(graphExternal, dotted[2], dotted[1]);
    continue;
  }
  const chain = line.split('-->').map((part) => part.trim());
  if (!chain.every((part) => PR_ID.test(part))) { problem(`graph line not understood: ${line}`); continue; }
  chain.forEach((node) => graphNodes.add(node));
  for (let i = 1; i < chain.length; i += 1) add(graphWaits, chain[i], chain[i - 1]);
}

// 3. The PR sections. A box counts whether it is ticked or not.
const sections = new Map();
for (const part of text.split(/\n### /).slice(1)) {
  const heading = part.split('\n', 1)[0];
  const id = heading.match(/^([AD]\d[a-z]?)\. /)?.[1];
  if (!id) continue;
  if (sections.has(id)) { problem(`${id} has two sections`); continue; }
  const body = part.split(/\n## /)[0];
  // A box is a line "- [ ] **Label:** text". The colon is part of the form.
  const boxes = (label) => [...body.matchAll(new RegExp(`^- \\[[ xX]\\] \\*\\*${label}:\\*\\*(.*)$`, 'gm'))].map((m) => m[1]);
  const box = (label) => boxes(label)[0] ?? null;
  const branch = backticked(body.match(/\*\*Branch:\*\*.*/)?.[0] ?? '')[0];
  const labels = [...body.matchAll(/^- \[[ xX]\] \*\*([^*]+?):\*\*/gm)].map((m) => m[1]);
  const depends = box('Depends on');
  const filesCell = box('Files') ?? '';
  sections.set(id, {
    branch,
    labels,
    boxCount: new Map(REQUIRED_BOXES.map((label) => [label, boxes(label).length])),
    files: backticked(filesCell),
    filesStray: filesCell.replace(/`[^`]*`/g, '').replace(/[\s,.]/g, ''),
    hasDepends: depends !== null,
    dependsOwn: ownIds(depends ?? ''),
    dependsOther: otherIds(depends ?? ''),
    dependsStray: strayIds(depends ?? ''),
  });
}
if (sections.size === 0) problem('no PR section was found');

// 4. The three lists must name the same PRs.
for (const id of tableIds) {
  if (!sections.has(id)) problem(`${id} is in the table and has no section`);
  if (!graphNodes.has(id)) problem(`${id} is in the table and not in the graph`);
}
for (const id of sections.keys()) if (!table.has(id)) problem(`${id} has a section and is not in the table`);
for (const id of graphNodes) if (!table.has(id)) problem(`${id} is in the graph and not in the table`);
for (const id of graphExternal.keys()) if (!table.has(id)) problem(`${id} is the target of a dotted arrow and not in the table`);

// 5. A PR's waits must agree in three places: the table, the graph and the PR's "Depends on" box.
for (const [id, row] of table) {
  const graphOwn = [...(graphWaits.get(id) ?? [])];
  const graphOther = [...(graphExternal.get(id) ?? [])];
  if (key(row.waits) !== key(graphOwn)) problem(`${id} waits differ: table [${key(row.waits)}] graph [${key(graphOwn)}]`);
  if (key(row.external) !== key(graphOther)) problem(`${id} waits on other lanes differ: table [${key(row.external)}] graph [${key(graphOther)}]`);
  const section = sections.get(id);
  if (section?.hasDepends) {
    if (key(row.waits) !== key(section.dependsOwn)) problem(`${id} waits differ: table [${key(row.waits)}] "Depends on" box [${key(section.dependsOwn)}]`);
    if (key(row.external) !== key(section.dependsOther)) problem(`${id} waits on other lanes differ: table [${key(row.external)}] "Depends on" box [${key(section.dependsOther)}]`);
  }
  for (const wait of row.waits) if (!table.has(wait)) problem(`${id} waits for ${wait}, which is not in the table`);
}

// 6. The waits must not form a cycle.
const visit = new Map();
const cycleFrom = (id, path) => {
  if (visit.get(id) === 'done') return null;
  if (visit.get(id) === 'open') return [...path.slice(path.indexOf(id)), id];
  visit.set(id, 'open');
  for (const next of table.get(id)?.waits ?? []) {
    const found = cycleFrom(next, [...path, id]);
    if (found) return found;
  }
  visit.set(id, 'done');
  return null;
};
for (const id of tableIds) {
  const cycle = cycleFrom(id, []);
  if (cycle) { problem(`the waits form a cycle: ${cycle.join(' waits for ')}`); break; }
}

// 7. Each PR stays inside the lane of its branch, and its section has every box.
for (const [id, section] of sections) {
  const row = table.get(id);
  if (!row) continue;
  if (section.branch !== row.branch) problem(`${id} branch differs: table ${row.branch} section ${section.branch}`);
  const lane = row.branch.split('/')[0];
  if (!LANES[lane]) problem(`${id} branch prefix ${lane} is not a lane`);
  if (section.files.length === 0) problem(`${id} lists no files`);
  if (section.filesStray !== '') problem(`${id} has text outside code spans in its "Files" box`);
  for (const file of section.files) {
    if (!plainPath(file)) { problem(`${id} lists ${file}, which is not a plain path`); continue; }
    const owner = laneOf(file);
    if (owner !== lane) problem(`${id} on ${lane} lists ${file}, which belongs to ${owner ?? 'no lane'}`);
  }
  for (const token of section.dependsStray) problem(`${id} "Depends on" box holds ${token}, which is not a task id`);
  // One box may stand for several, as in "Change, result, unit, live and perf". It covers the boxes that it names.
  const combined = section.labels.find((label) => label.startsWith('Change, result'));
  const covered = (box) => combined !== undefined && new RegExp(`\\b${box.split(' ')[0]}\\b`, 'i').test(combined);
  for (const box of REQUIRED_BOXES) {
    const count = section.boxCount.get(box);
    if (count > 1) problem(`${id} has two "${box}" boxes`);
    if (count === 0 && !covered(box)) problem(`${id} has no "${box}" box`);
  }
}

// 8. Reachability over waits.
const reaches = (from, to, seen = new Set()) => {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (table.get(from)?.waits ?? []).some((next) => reaches(next, to, seen));
};
const ordered = (a, b) => reaches(a, b) || reaches(b, a);

// 9. Shared files. Every pair that shares a file must be ordered by a wait.
const writers = new Map();
for (const id of tableIds) {
  for (const file of sections.get(id)?.files ?? []) {
    if (!writers.has(file)) writers.set(file, []);
    writers.get(file).push(id);
  }
}
const shared = [...writers].filter(([, list]) => list.length > 1);
let unordered = 0;
for (const [file, list] of shared) {
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (ordered(list[i], list[j])) continue;
      unordered += 1;
      problem(`${file} is edited by ${list[i]} and ${list[j]}, and neither waits for the other`);
    }
  }
}
for (const a of tableIds) {
  for (const b of tableIds) {
    if (a === b || ordered(a, b)) continue;
    for (const glob of sections.get(a)?.files ?? []) {
      for (const file of sections.get(b)?.files ?? []) {
        if (!covers(glob, file)) continue;
        unordered += 1;
        problem(`${glob} of ${a} covers ${file} of ${b}, and neither waits for the other`);
      }
    }
  }
}

// 10. The shared-file table in the plan must equal the computed one.
const declared = new Map();
const sharedBlock = landing.match(/\| File \| PRs, in order \|\n\|[-| ]+\|\n([\s\S]*?)(?:\n\n|$)/)?.[1] ?? '';
if (!sharedBlock) problem('the shared-file table was not found');
for (const line of sharedBlock.split('\n')) {
  const cells = line.split('|').map((c) => c.trim());
  if (cells.length < 4) continue;
  for (const file of backticked(cells[1])) {
    if (declared.has(file)) problem(`shared-file table lists ${file} twice`);
    declared.set(file, ownIds(cells[2]).join(','));
  }
}
for (const [file, list] of shared) {
  if (declared.get(file) !== list.join(',')) problem(`shared-file table: ${file} should read ${list.join(', ')}, and reads ${declared.get(file) ?? 'nothing'}`);
}
for (const file of declared.keys()) if (!shared.some(([f]) => f === file)) problem(`shared-file table lists ${file}, which only one PR edits`);

// 11. Pairs that share no file and have no wait between them.
const free = [];
for (let i = 0; i < tableIds.length; i += 1) {
  for (let j = i + 1; j < tableIds.length; j += 1) {
    const [a, b] = [tableIds[i], tableIds[j]];
    if (ordered(a, b)) continue;
    const overlap = (sections.get(a)?.files ?? []).some((f) => (sections.get(b)?.files ?? []).includes(f));
    if (!overlap) free.push(`${a}+${b}`);
  }
}

// 12. The two tracks share no file.
const lanePrs = (lane) => tableIds.filter((id) => table.get(id).branch.startsWith(`${lane}/`));
let crossTrack = 0;
for (const a of lanePrs('lane-a')) {
  for (const b of lanePrs('lane-d')) {
    if ((sections.get(a)?.files ?? []).some((f) => (sections.get(b)?.files ?? []).includes(f))) {
      crossTrack += 1;
      problem(`${a} and ${b} are on different tracks and share a file`);
    }
  }
}

// 13. The clock table of section 4.1. An agent works through its track in order, and a PR merges
// only after the PRs it waits for. So a PR is done at the later of two times: the end of its own
// budget after the PR before it on the track, and the last "done" among its waits.
const clockRows = new Map();
for (const line of after('### 4.1 Pull requests', /\n### |\n## /).split('\n')) {
  const cells = line.split('|').map((c) => c.trim());
  if (cells.length < 7 || !PR_ID.test(cells[1])) continue;
  const id = cells[1];
  if (clockRows.has(id)) { problem(`${id} has two rows in the clock table`); continue; }
  const done = cells[3].match(/\+ (\d+):(\d\d)/);
  const latest = cells[4].match(/(\d\d):(\d\d)/);
  if (done && Number(done[2]) > 59) problem(`${id} "Done at" is not a time: ${done[0]}`);
  if (latest && (Number(latest[1]) > 23 || Number(latest[2]) > 59)) problem(`${id} latest finish is not a time: ${latest[0]}`);
  if (!Number.isFinite(minutesOf(cells[2]))) problem(`${id} has no budget in minutes in the clock table`);
  clockRows.set(id, {
    budget: minutesOf(cells[2]),
    cut: /^Cut\b/.test(cells[3]),
    done: done ? Number(done[1]) * 60 + Number(done[2]) : null,
    latest: latest ? Number(latest[1]) * 60 + Number(latest[2]) : null,
  });
}
const tracks = ['A', 'D'].map((name) => {
  const list = landing.match(new RegExp(`Track ${name} is \`([^\`]+)\``))?.[1];
  if (!list) problem(`the list of track ${name} was not found`);
  return { name, ids: (list ?? '').split(',').map((part) => part.trim()).filter(Boolean) };
});
const tracked = new Set(tracks.flatMap((track) => track.ids));
for (const id of tracked) if (!table.has(id)) problem(`a track lists ${id}, which is not in the table`);

const schedule = (trackList) => {
  const done = new Map();
  for (let pass = 0; pass < tableIds.length; pass += 1) {
    for (const track of trackList) {
      let previous = 0;
      for (const id of track.ids) {
        const row = table.get(id);
        if (!row) continue;
        const waitsDone = Math.max(0, ...row.waits.map((wait) => done.get(wait) ?? 0));
        previous = Math.max(previous + row.budget, waitsDone);
        done.set(id, previous);
      }
    }
  }
  return done;
};
const doneAt = schedule(tracks);
for (const id of tableIds) {
  const row = clockRows.get(id);
  if (!row) { problem(`${id} has no row in the clock table`); continue; }
  if (row.budget !== table.get(id).budget) problem(`${id} budget differs: landing table ${table.get(id).budget} min, clock table ${row.budget} min`);
  if (!tracked.has(id)) {
    if (!row.cut) problem(`${id} is on no track and is not marked Cut in the clock table`);
    continue;
  }
  if (row.done === null) problem(`${id} has no "Done at" time in the clock table`);
  else if (row.done !== doneAt.get(id)) problem(`${id} "Done at" reads T0 + ${span(row.done)}, and the budgets give T0 + ${span(doneAt.get(id))}`);
  if (row.latest === null) problem(`${id} has no latest finish in the clock table`);
}
for (const id of clockRows.keys()) if (!table.has(id)) problem(`${id} is in the clock table and not in the landing table`);

const latestOf = (done) => {
  let best = null;
  for (const id of tracked) {
    const row = clockRows.get(id);
    if (!row || row.latest === null || !done.has(id)) continue;
    const start = row.latest - done.get(id);
    if (best === null || start < best.at) best = { at: start, id };
  }
  return best;
};
const latestStart = latestOf(doneAt);
const claimed = text.match(/So `T0` is Sunday (\d\d):(\d\d) at the latest/);
if (!claimed) problem('the sentence that gives the latest T0 was not found');
else if (latestStart && Number(claimed[1]) * 60 + Number(claimed[2]) !== latestStart.at) {
  problem(`the latest T0 reads ${claimed[1]}:${claimed[2]}, and the clock table gives ${hhmm(latestStart.at)}`);
}

// 14. The second claim of section 4.1: another order of two PRs, their new "done" times, and the T0 it allows.
let reorderedLine = 'not read';
const reorder = text.match(/build ([AD]\d[a-z]?) before ([AD]\d[a-z]?)\. \1 is then done at `T0` \+ (\d+):(\d\d) and \2 at `T0` \+ (\d+):(\d\d), and the sums allow a `T0` of (\d\d):(\d\d)/);
if (!reorder) problem('the sentence that gives the reordered T0 was not found');
else {
  const [, first, second] = reorder;
  const swapped = tracks.map((track) => {
    const ids = [...track.ids];
    const i = ids.indexOf(first);
    const j = ids.indexOf(second);
    if (i < 0 || j < 0) return track;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return { ...track, ids };
  });
  if (swapped.every((track, k) => track === tracks[k])) problem(`${first} and ${second} are not on one track, so the reordered T0 cannot be checked`);
  const done = schedule(swapped);
  const says = new Map([[first, Number(reorder[3]) * 60 + Number(reorder[4])], [second, Number(reorder[5]) * 60 + Number(reorder[6])]]);
  for (const [id, minutes] of says) {
    if (done.get(id) !== minutes) problem(`with ${first} before ${second}, ${id} reads T0 + ${span(minutes)}, and the budgets give T0 + ${span(done.get(id) ?? 0)}`);
  }
  const start = latestOf(done);
  if (start && Number(reorder[7]) * 60 + Number(reorder[8]) !== start.at) {
    problem(`the reordered T0 reads ${reorder[7]}:${reorder[8]}, and the clock table gives ${hhmm(start.at)}`);
  }
  reorderedLine = start ? `${hhmm(start.at)}, with ${first} before ${second}` : 'not computed';
}

console.log(`PRs in the table: ${table.size}, in sections: ${sections.size}, in the graph: ${graphNodes.size}`);
for (const id of tableIds) {
  const row = table.get(id);
  console.log(`${id.padEnd(4)} ${row.branch.padEnd(24)} waits: ${show(row.waits).padEnd(14)} other lanes: ${show(row.external).padEnd(5)} files: ${sections.get(id)?.files.length ?? 0}`);
}
console.log(`files that more than one PR edits: ${shared.length}, pairs of their writers with no wait between them: ${unordered}`);
console.log(`track A and track D share ${crossTrack} files`);
for (const track of tracks) {
  const total = track.ids.reduce((sum, id) => sum + (table.get(id)?.budget ?? 0), 0);
  console.log(`track ${track.name}: ${track.ids.join(', ')}, budgets add to ${span(total)}`);
}
console.log(`latest T0 that the clock table allows: ${latestStart ? `${hhmm(latestStart.at)}, set by ${latestStart.id}` : 'not computed'}`);
console.log(`latest T0 in the other order: ${reorderedLine}`);
console.log(`pairs with no shared file and no wait between them: ${free.length}`);
for (let i = 0; i < free.length; i += 8) console.log(`  ${free.slice(i, i + 8).join('  ')}`);
for (const message of problems) console.log(`PROBLEM ${message}`);
console.log(`problems: ${problems.length}`);
process.exit(problems.length ? 1 : 0);
