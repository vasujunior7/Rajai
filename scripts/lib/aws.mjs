// Runs the AWS CLI and the SAM CLI with an argument array and no shell. A shell
// splits a value such as Name=email,Value=... at the comma.
//
// Nothing here prints. An error never holds the argument list, because the
// list can hold a password or a token.

import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import { mask } from './util.mjs';

const DEFAULT_PROFILE = 'winterhacks';
const WINDOWS_SAM_BIN = 'C:\\Program Files\\Amazon\\AWSSAMCLI\\bin';
const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;

function named(name, message) {
  const error = new Error(message);
  error.name = name;
  return error;
}

// Both tools take their credentials from the one profile. A key in the
// environment could belong to another project, so the children never see one.
function childEnv(extra = {}) {
  const env = { ...process.env, PYTHONUTF8: '1', AWS_PAGER: '', ...extra };
  for (const key of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_PROFILE']) {
    delete env[key];
  }
  return env;
}

// Resolves with the exit code and both streams. It never rejects, and the
// caller never sees Node's own error, whose text repeats the arguments.
function run(file, args, env) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { env, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const started = !(error && typeof error.code === 'string');
        resolve({
          started,
          spawnCode: started ? undefined : error.code,
          code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        });
      },
    );
  });
}

function cliError(result) {
  if (!result.started) return named('AwsCliMissing', `the AWS CLI did not start (${result.spawnCode})`);
  const text = result.stderr.trim();
  const api = text.match(/An error occurred \(([A-Za-z0-9_.]+)\) when calling the \w+ operation(?: \([^)]*\))?: ([\s\S]*)$/);
  if (api) return named(api[1], mask(api[2].trim()));
  const last = text.split(/\r?\n/).filter((line) => line.trim() !== '').pop() ?? `exit ${result.code}`;
  if (/expired|reauthenticate|aws login|aws sso login|Unable to locate credentials|could not be found/i.test(text)) {
    return named('NoSession', mask(last.trim()));
  }
  return named('AwsCliError', mask(last.trim()));
}

let resolved;

// AWS_PROFILE or winterhacks, and that profile's Region. Runs once per script.
export function resolveProfile() {
  resolved ??= (async () => {
    const profile = process.env.AWS_PROFILE || DEFAULT_PROFILE;
    const result = await run('aws', ['configure', 'get', 'region', '--profile', profile], childEnv());
    if (!result.started) throw named('AwsCliMissing', `the AWS CLI did not start (${result.spawnCode})`);
    const region = result.stdout.trim();
    if (region === '') {
      throw named('NoRegion', `profile ${profile} has no Region. Run: aws configure set region <region> --profile ${profile}`);
    }
    if (!REGION.test(region)) throw named('NoRegion', `profile ${profile} has a Region that does not look like one`);
    return { profile, region };
  })();
  return resolved;
}

// Returns the parsed JSON, or null when the command printed nothing, as
// execute-change-set, delete-change-set, set-stack-policy and
// admin-set-user-password do. Throws an Error whose name is the CLI's error
// code and whose message went through mask.
export async function aws(args) {
  const { profile, region } = await resolveProfile();
  const result = await run('aws', [...args, '--output', 'json', '--profile', profile, '--region', region], childEnv());
  if (result.code !== 0) throw cliError(result);
  const text = result.stdout.trim();
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    throw named('AwsCliOutput', 'the AWS CLI printed something that is not JSON');
  }
}

// The last four digits of the account that the profile reaches. The full id
// never leaves this function, so no caller can print it.
export async function accountLastFour() {
  const identity = await aws(['sts', 'get-caller-identity']);
  const account = String(identity?.Account ?? '');
  if (!/^\d{12}$/.test(account)) throw named('NoAccount', 'the caller identity holds no account');
  return account.slice(-4);
}

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

// On Windows, sam.cmd only starts <install>\runtime\python.exe -m samcli, and
// Node refuses to start a .cmd file without a shell. So this starts that
// python.exe itself.
async function samLauncher() {
  const configured = process.env.SAM_CLI_PATH;
  if (process.platform !== 'win32') return { file: configured || 'sam', prefix: [] };

  const folders = [];
  if (configured) folders.push(existsSync(configured) && !isFile(configured) ? configured : path.dirname(configured));
  const where = await run('where.exe', ['sam'], childEnv());
  for (const line of where.stdout.split(/\r?\n/)) {
    if (line.trim().toLowerCase().endsWith('sam.cmd')) folders.push(path.dirname(line.trim()));
  }
  folders.push(WINDOWS_SAM_BIN);

  for (const folder of folders) {
    const python = path.join(folder, '..', 'runtime', 'python.exe');
    if (isFile(python)) return { file: python, prefix: ['-m', 'samcli'] };
  }
  throw named('SamCliMissing', 'no SAM CLI install was found. Set SAM_CLI_PATH to the folder that holds sam.cmd');
}

let launcher;

// Runs the SAM CLI with the same profile and Region as aws(). `lines` holds
// what SAM wrote to stdout and then what it wrote to stderr.
export async function sam(args) {
  const { profile, region } = await resolveProfile();
  launcher ??= samLauncher();
  const { file, prefix } = await launcher;
  const result = await run(
    file,
    [...prefix, ...args, '--profile', profile, '--region', region],
    childEnv({ SAM_CLI_TELEMETRY: '0' }),
  );
  if (!result.started) throw named('SamCliMissing', `the SAM CLI did not start (${result.spawnCode})`);
  return { code: result.code, lines: `${result.stdout}\n${result.stderr}`.split(/\r?\n/) };
}
