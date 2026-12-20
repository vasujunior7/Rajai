#!/usr/bin/env node
// Prints the four values that the web app needs, for web/.env.local.
//
//   node scripts/stack-env.mjs --stage <stage>
//
// None of the four is a secret.

import { resolveProfile } from './lib/aws.mjs';
import { parseStage } from './lib/guards.mjs';
import { stack } from './lib/stack.mjs';
import { mask } from './lib/util.mjs';

const print = (line) => process.stdout.write(`${line}\n`);

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length !== 2 || argv[0] !== '--stage') throw new Error('usage: node scripts/stack-env.mjs --stage <stage>');
  const { stage } = parseStage(argv[1]);

  const { region } = await resolveProfile();
  const deployed = await stack(stage);
  if (deployed === undefined) throw new Error(`the stack of stage ${stage} does not exist`);

  const { ApiUrl, UserPoolId, UserPoolClientId } = deployed.outputs;
  if (!ApiUrl || !UserPoolId || !UserPoolClientId) throw new Error('the stack lacks one of ApiUrl, UserPoolId and UserPoolClientId');

  print(`VITE_API_URL=${ApiUrl}`);
  print(`VITE_USER_POOL_ID=${UserPoolId}`);
  print(`VITE_USER_POOL_CLIENT_ID=${UserPoolClientId}`);
  print(`VITE_REGION=${region}`);
}

main().catch((error) => {
  process.stderr.write(`stack-env failed: ${mask(error?.name ?? 'Error')}: ${mask(error?.message ?? '')}\n`);
  process.exit(1);
});
