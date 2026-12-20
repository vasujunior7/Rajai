// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = mkdtempSync(path.join(tmpdir(), 'rajai-web-build-'));

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

/** The built files that hold the text, by name. A failure then names files and prints no bundle. */
const filesWith = (text: string) =>
  filesIn(out)
    .filter((file) => readFileSync(file, 'latin1').includes(text))
    .map((file) => path.relative(out, file));

describe('a production build', () => {
  beforeAll(() => {
    // The build runs as the release runs it: `vite build` in a process of its
    // own. Vitest sets NODE_ENV to `test`, and Vite would take that for a
    // development build, so the child does not inherit it. Mock mode is asked
    // for, which is the worst case for the development sign-in.
    const { NODE_ENV: _dropped, ...env } = process.env;
    execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], {
      cwd: root,
      stdio: 'pipe',
      env: {
        ...env,
        VITE_AUTH_MODE: 'mock',
        VITE_API_URL: 'https://api.example.test',
        VITE_USER_POOL_ID: 'ap-south-1_EXAMPLE00',
        VITE_USER_POOL_CLIENT_ID: 'exampleclientid0000000000',
        VITE_REGION: 'ap-south-1',
      },
    });
  }, 180_000);

  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('holds index.html, which the release uploads, and the code of the app', () => {
    const built = filesIn(out).map((file) => path.relative(out, file));
    expect(built).toContain('index.html');
    expect(filesWith('api.example.test')).not.toEqual([]);
  });

  it('holds no development sign-in: no file has the text __mock', () => {
    expect(filesWith('__mock')).toEqual([]);
  });

  it('holds no kit page, no development screen and no development build of React', () => {
    expect(filesWith('The kit')).toEqual([]);
    expect(filesWith('Development tool')).toEqual([]);
    expect(filesWith('jsxDEV')).toEqual([]);
  });

  it('loads the code of each route, and the sign-in screens, in a file of its own', () => {
    const scripts = filesIn(out).map((file) => path.basename(file));
    for (const chunk of ['Feed', 'Post', 'Job', 'Mine', 'AmplifySignIn']) {
      expect(scripts.some((name) => name.startsWith(`${chunk}-`) && name.endsWith('.js'))).toBe(true);
    }
  });
});
