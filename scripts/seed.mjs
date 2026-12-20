#!/usr/bin/env node
// Makes the eleven smoke users of a stage: a poster and ten runners at the
// smoke domain, which keeps a board of its own. It creates only the users that
// are missing, so a second run changes nothing. It sets no password. Each
// smoke run sets its own.
//
//   node scripts/seed.mjs --stage <stage>
//
// It prints counts, and never an address.

import { pathToFileURL } from 'node:url';

import { ensureUser } from './lib/cognito.mjs';
import { parseStage, SMOKE_DOMAIN } from './lib/guards.mjs';
import { stack } from './lib/stack.mjs';
import { mask } from './lib/util.mjs';

const RUNNERS = 10;

// The poster first, then runner 1 to runner 10.
export const SMOKE_USERS = [
  { email: `smoke-poster@${SMOKE_DOMAIN}`, name: 'Smoke Poster' },
  ...Array.from({ length: RUNNERS }, (_, i) => {
    const number = String(i + 1).padStart(2, '0');
    return { email: `smoke-runner-${number}@${SMOKE_DOMAIN}`, name: `Smoke Runner ${number}` };
  }),
];

// Returns the users and how many of them this call created.
export async function ensureUsers(stage) {
  const deployed = await stack(stage);
  if (deployed === undefined) throw new Error(`the stack of stage ${stage} does not exist`);
  const poolId = deployed.outputs.UserPoolId;
  if (!poolId) throw new Error(`the stack of stage ${stage} has no UserPoolId output`);
  const created = await Promise.all(SMOKE_USERS.map((user) => ensureUser(poolId, user.email, user.name)));
  return { users: SMOKE_USERS, created: created.filter(Boolean).length };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length !== 2 || argv[0] !== '--stage') throw new Error('usage: node scripts/seed.mjs --stage <stage>');
  const { stage } = parseStage(argv[1]);
  const { users, created } = await ensureUsers(stage);
  process.stdout.write(`seed stage=${stage} users=${users.length} created=${created} existing=${users.length - created}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`seed failed: ${mask(error?.name ?? 'Error')}: ${mask(error?.message ?? '')}\n`);
    process.exit(1);
  });
}
