// Starts git and npm for the deploy scripts, with no shell. Nothing here
// prints.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mask } from './util.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// A stop that the script chose. Its lines are already safe to print.
export class Stop extends Error {
  constructor(lines) {
    super('stop');
    this.lines = Array.isArray(lines) ? lines : [lines];
  }
}

// Runs a program with no shell. Resolves with the exit code and the output.
function run(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options },
      (error, stdout, stderr) => {
        resolve({
          code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        });
      },
    );
  });
}

export async function git(args) {
  const result = await run('git', args, { cwd: REPO_ROOT });
  if (result.code !== 0) throw new Stop(`git ${args[0]} failed with exit ${result.code}`);
  return result.stdout.trim();
}

// npm is a .cmd file on Windows, and Node starts no .cmd file without a shell.
// So this starts npm's own script with the Node that runs this script.
function npmCommand(args) {
  const nodeDir = path.dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const cli = candidates.find((c) => c && c.endsWith('npm-cli.js') && existsSync(c));
  if (cli) return { file: process.execPath, args: [cli, ...args] };
  if (process.platform === 'win32') {
    // Reached only when npm is not beside node.exe. The arguments are fixed words.
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { file: 'npm', args };
}

function lastLines(text, count) {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '').slice(-count).map((line) => mask(line));
}

// Runs npm in `cwd`. `env` adds variables to those of this process.
export async function npm(args, cwd, env = {}) {
  const command = npmCommand(args);
  const result = await run(command.file, command.args, { cwd, env: { ...process.env, ...env } });
  if (result.code !== 0) {
    throw new Stop([
      `npm ${args.join(' ')} failed in ${path.relative(REPO_ROOT, cwd)} with exit ${result.code}`,
      ...lastLines(`${result.stdout}\n${result.stderr}`, 12).map((line) => `  ${line}`),
    ]);
  }
}
