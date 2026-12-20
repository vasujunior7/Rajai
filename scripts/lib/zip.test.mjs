import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { unzipSync } from 'fflate';

import { referencedAssets, zipDir } from './zip.mjs';

const PLACEHOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'placeholder');

function tempSite(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rajai-zip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><p>page</p>\r\n');
  writeFileSync(path.join(dir, 'assets', 'app.js'), Uint8Array.from({ length: 256 }, (_, i) => i));
  return dir;
}

// -------------------------------------------------------------------- zipDir

test('zipDir names each entry by its path from the folder, with forward slashes, and adds the extra entry', (t) => {
  const zip = zipDir(tempSite(t), { 'release-abc.txt': Buffer.from('abc') });
  assert.deepEqual(Object.keys(unzipSync(zip)).sort(), ['assets/app.js', 'index.html', 'release-abc.txt']);
});

test('zipDir keeps every byte of a file and of an extra entry', (t) => {
  const dir = tempSite(t);
  const files = unzipSync(zipDir(dir, { 'release-abc.txt': Buffer.from('abc') }));
  assert.deepEqual(Buffer.from(files['index.html']), readFileSync(path.join(dir, 'index.html')));
  assert.deepEqual(Buffer.from(files['assets/app.js']), readFileSync(path.join(dir, 'assets', 'app.js')));
  assert.equal(Buffer.from(files['release-abc.txt']).toString(), 'abc');
});

test('zipDir zips a folder with no extra entry', (t) => {
  assert.deepEqual(Object.keys(unzipSync(zipDir(tempSite(t)))).sort(), ['assets/app.js', 'index.html']);
});

test('zipDir refuses an extra entry whose name the folder already holds', (t) => {
  const dir = tempSite(t);
  assert.throws(() => zipDir(dir, { 'index.html': Buffer.from('other') }), /index\.html/);
  assert.throws(() => zipDir(dir, { 'assets/app.js': Buffer.from('other') }), /assets\/app\.js/);
});

// ---------------------------------------------------------- referencedAssets

test('referencedAssets returns the src of each script and the href of each stylesheet, in page order', () => {
  const html = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" crossorigin href="/assets/index-a1.css">
    <script type="module" crossorigin src="/assets/index-b2.js"></script>
  </head>
  <body><script src='late.js'></script><link href=print.css rel=stylesheet></body>
</html>`;
  assert.deepEqual(referencedAssets(html), ['/assets/index-a1.css', '/assets/index-b2.js', 'late.js', 'print.css']);
});

test('referencedAssets leaves out a URL on another host', () => {
  const html = `
    <script src="https://cdn.example/lib.js"></script>
    <script src="//cdn.example/lib.js"></script>
    <script src="HTTP://cdn.example/lib.js"></script>
    <link rel="stylesheet" href="https://fonts.example/css">
    <script src="/own.js"></script>`;
  assert.deepEqual(referencedAssets(html), ['/own.js']);
});

test('referencedAssets leaves out a link that is no stylesheet, a script with no src and a tag inside a comment', () => {
  const html = `
    <link rel="icon" href="/favicon.ico">
    <link rel="modulepreload" href="/assets/chunk.js">
    <script>window.ready = true;</script>
    <!-- <script src="/old.js"></script> -->
    <script data-src="/lazy.js"></script>
    <link rel="alternate stylesheet" href="/dark.css">`;
  assert.deepEqual(referencedAssets(html), ['/dark.css']);
});

test('referencedAssets gives nothing for a page with no script and no stylesheet', () => {
  assert.deepEqual(referencedAssets('<!doctype html><p>plain</p>'), []);
});

// ------------------------------------------------------------ the placeholder

test('the placeholder page names its own script and stylesheet, and both files exist', () => {
  const html = readFileSync(path.join(PLACEHOLDER, 'index.html'), 'utf8');
  assert.deepEqual(referencedAssets(html), ['/app.css', '/app.js']);
  assert.ok(existsSync(path.join(PLACEHOLDER, 'app.css')));
  assert.ok(existsSync(path.join(PLACEHOLDER, 'app.js')));
});

// A scheme, or two slashes at the start of a quoted value or of a CSS url().
// Two slashes anywhere else are a comment in app.js.
test('no file of the placeholder names a URL of another host', () => {
  for (const name of ['index.html', 'app.js', 'app.css']) {
    assert.doesNotMatch(readFileSync(path.join(PLACEHOLDER, name), 'utf8'), /https?:|["'(=]\s*\/\//i, name);
  }
});
