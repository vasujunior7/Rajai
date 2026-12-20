// The decisions of scripts/deploy-web.mjs, as pure functions. None of them
// reads a file, the clock or AWS. The prod rules are prodGuard in guards.mjs.

import { parseStage } from './guards.mjs';

// The BranchName of WebBranch in infra/template.yaml. WebUrl starts with it.
export const BRANCH = 'main';

const COMMIT = /^[0-9a-f]{40}$/;
const ID_CHARACTERS = '0123456789abcdefghijklmnopqrstuvwxyz';

const VALUE_FLAGS = { '--stage': 'stage', '--dir': 'dir' };

// The arguments of scripts/deploy-web.mjs. Throws on an argument that it does
// not know, so a mistyped --confirm-prod never passes in silence.
export function parseWebArgs(argv) {
  const options = { stage: undefined, dir: undefined, confirmProd: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--confirm-prod') {
      options.confirmProd = true;
      continue;
    }
    if (!Object.hasOwn(VALUE_FLAGS, arg)) throw new Error('an argument is not one that deploy-web.mjs knows');
    i += 1;
    const value = argv[i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
    if (options[VALUE_FLAGS[arg]] !== undefined) throw new Error(`${arg} is given more than once`);
    options[VALUE_FLAGS[arg]] = value;
  }
  if (options.stage === undefined) throw new Error('--stage is missing');
  parseStage(options.stage);
  return options;
}

// The commit says what was built. The six characters tell two releases of one
// commit apart, so the marker file of each has a path that no cache has seen.
export function releaseId(commit, random) {
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error('releaseId: the commit is not forty hex characters');
  if (random?.length !== 6) throw new Error('releaseId: the random part takes six bytes');
  const tail = Array.from(random, (byte) => ID_CHARACTERS[byte % ID_CHARACTERS.length]).join('');
  return `${commit.slice(0, 12)}-${tail}`;
}

const RUNNING = ['CREATED', 'PENDING', 'PROVISIONING', 'RUNNING', 'CANCELLING'];

// What the status of an Amplify job means for the wait: done, wait or failed.
// A status outside the list of `aws amplify get-job` is failed, because the
// wait cannot tell whether such a job will ever end.
export function jobVerdict(status) {
  if (status === 'SUCCEED') return 'done';
  return RUNNING.includes(status) ? 'wait' : 'failed';
}

// The path of a script or stylesheet reference from the site root, as the file
// sits in the published folder. A browser resolves the reference against the
// page at the root, and so does this.
export function assetPath(reference) {
  return decodeURIComponent(new URL(reference, 'https://site.invalid/').pathname.slice(1));
}
