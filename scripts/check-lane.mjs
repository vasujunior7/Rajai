import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Copy of section 6 of docs/PLAN.md. A directory entry ends with "/". A file
// entry is an exact path from the repo root.
export const LANES = {
  'lane-a': [
    '.github/',
    '.gitignore',
    '.nvmrc',
    'amplify.yml',
    'infra/',
    'scripts/',
    'services/auth-trigger/',
  ],
  'lane-b': ['packages/contracts/', 'services/api/'],
  'lane-c': ['web/'],
  'lane-d': [
    'packages/policy/',
    'services/assist/',
    'demo/',
    'docs/',
    'README.md',
    'LICENSE',
  ],
};

function laneOfBranch(branch) {
  const slash = branch.indexOf('/');
  if (slash < 1 || slash === branch.length - 1) return null;
  const prefix = branch.slice(0, slash);
  return Object.hasOwn(LANES, prefix) ? prefix : null;
}

function ownerOf(path) {
  for (const [lane, entries] of Object.entries(LANES)) {
    for (const entry of entries) {
      if (entry.endsWith('/') ? path.startsWith(entry) : path === entry) return lane;
    }
  }
  return null;
}

export function checkLane(branch, paths) {
  const lane = laneOfBranch(branch);
  const problems = [];

  for (const path of paths) {
    if (lane === null) {
      problems.push({
        path,
        reason: `branch prefix is unknown, "${branch}" starts with none of ${Object.keys(LANES).map((l) => `${l}/`).join(', ')}`,
      });
      continue;
    }
    const owner = ownerOf(path);
    if (owner === null) {
      problems.push({ path, reason: 'no lane owns the path' });
    } else if (owner !== lane) {
      problems.push({ path, reason: `belongs to ${owner}` });
    }
  }

  return { ok: lane !== null && problems.length === 0, lane, problems };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if ((name !== '--branch' && name !== '--base') || value === undefined || value === '') {
      return null;
    }
    args[name.slice(2)] = value;
  }
  return args.branch && args.base ? args : null;
}

// Every flag is spelled out, so a git config on the machine cannot change the
// list. -z keeps a path with a space or a non-ASCII letter in one piece.
// --no-renames lists both paths of a moved file.
function changedPaths(base) {
  const out = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '--no-relative', '-z', `${base}...HEAD`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
  );
  return out.split('\0').filter((p) => p !== '');
}

function main(argv) {
  const args = parseArgs(argv);
  if (args === null) {
    console.error('LANE GUARD ERROR usage: node scripts/check-lane.mjs --branch <name> --base <ref>');
    return 2;
  }

  let paths;
  try {
    paths = changedPaths(args.base);
  } catch (err) {
    const detail = String(err.stderr || err.message).trim().split('\n')[0];
    console.error(`LANE GUARD ERROR git diff against ${args.base} failed: ${detail}`);
    return 2;
  }

  const result = checkLane(args.branch, paths);
  for (const problem of result.problems) {
    console.log(`LANE GUARD FAIL ${problem.path}: ${problem.reason}`);
  }
  if (result.lane === null && result.problems.length === 0) {
    console.log(`LANE GUARD FAIL branch ${args.branch}: branch prefix is unknown`);
  }
  console.log(
    `LANE GUARD SUMMARY result=${result.ok ? 'ok' : 'fail'} branch=${args.branch} lane=${result.lane ?? 'none'} base=${args.base} files=${paths.length} problems=${result.problems.length}`,
  );
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
