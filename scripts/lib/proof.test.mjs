import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { proveAsset, proveIndex, proveMarker } from './proof.mjs';

const ID = '0123456789ab-k3x9qz';
const INDEX = '<!doctype html><link rel="stylesheet" href="/assets/app.css"><p>new build</p>\n';
const CSS = 'p { color: #123456; }\n';
// A proof that must fail takes its whole wait, so that wait is short. A proof
// that must pass returns at the first good answer, so its wait can be long.
const FAST = { waitMs: 300, pollMs: 30 };
const PATIENT = { waitMs: 10_000, pollMs: 30 };

// The folder that a deploy published.
function localSite(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rajai-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), INDEX);
  writeFileSync(path.join(dir, 'assets', 'app.css'), CSS);
  return dir;
}

// A web origin that answers from `pages`, a map of path to body. A body may be
// a function of the number of calls to that path so far, for an origin that
// changes while a proof polls it. A path outside the map answers 404.
async function origin(t, pages) {
  const calls = {};
  const server = createServer((req, res) => {
    const page = pages[req.url];
    if (page === undefined) {
      res.writeHead(404).end('not found');
      return;
    }
    calls[req.url] = (calls[req.url] ?? 0) + 1;
    res.writeHead(200).end(typeof page === 'function' ? page(calls[req.url]) : page);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}`, calls };
}

// --------------------------------------------------------------- proveMarker

test('proveMarker passes when the origin serves the marker file of this release', async (t) => {
  const web = await origin(t, { [`/release-${ID}.txt`]: ID });
  await proveMarker(web.url, ID, PATIENT);
});

test('proveMarker fails when the origin has no marker file for this release', async (t) => {
  const web = await origin(t, { '/release-0123456789ab-aaaaaa.txt': '0123456789ab-aaaaaa' });
  await assert.rejects(proveMarker(web.url, ID, FAST), /release-0123456789ab-k3x9qz\.txt.*status=404/);
});

test('proveMarker fails when the marker path answers 200 with another body, as a rewrite to the page would', async (t) => {
  const web = await origin(t, { [`/release-${ID}.txt`]: INDEX });
  await assert.rejects(proveMarker(web.url, ID, FAST), /status=200/);
});

test('proveMarker waits for an origin that serves the marker only after a few calls', async (t) => {
  const web = await origin(t, { [`/release-${ID}.txt`]: (call) => (call < 3 ? 'old' : ID) });
  await proveMarker(web.url, ID, PATIENT);
  assert.equal(web.calls[`/release-${ID}.txt`], 3);
});

// ---------------------------------------------------------------- proveIndex

test('proveIndex passes when the origin serves the local index.html byte for byte', async (t) => {
  const web = await origin(t, { '/': INDEX });
  await proveIndex(web.url, localSite(t), PATIENT);
});

test('proveIndex fails when the page differs in one byte', async (t) => {
  const web = await origin(t, { '/': INDEX.replace('new', 'old') });
  await assert.rejects(proveIndex(web.url, localSite(t), FAST), /index\.html.*status=200/);
});

test('proveIndex waits while the origin still serves the page of the build before', async (t) => {
  const web = await origin(t, { '/': (call) => (call < 4 ? '<p>old build</p>' : INDEX) });
  await proveIndex(web.url, localSite(t), PATIENT);
  assert.equal(web.calls['/'], 4);
});

// ---------------------------------------------------------------- proveAsset

test('proveAsset passes when the origin serves the local file, and returns its SHA-256', async (t) => {
  const web = await origin(t, { '/assets/app.css': CSS });
  const sha256 = await proveAsset(web.url, localSite(t), '/assets/app.css', PATIENT);
  assert.match(sha256, /^[0-9a-f]{64}$/);
});

test('proveAsset fails for a file of the same length with other bytes', async (t) => {
  const other = CSS.replace('#123456', '#654321');
  assert.equal(other.length, CSS.length);
  const web = await origin(t, { '/assets/app.css': other });
  await assert.rejects(proveAsset(web.url, localSite(t), '/assets/app.css', FAST), /assets\/app\.css.*status=200/);
});

test('proveAsset fails when the origin does not have the file', async (t) => {
  const web = await origin(t, {});
  await assert.rejects(proveAsset(web.url, localSite(t), '/assets/app.css', FAST), /status=404/);
});

test('proveAsset fetches a reference with its query string and reads the local file without it', async (t) => {
  const web = await origin(t, { '/assets/app.css?v=2': CSS });
  await proveAsset(web.url, localSite(t), '/assets/app.css?v=2', PATIENT);
  assert.equal(web.calls['/assets/app.css?v=2'], 1);
});

test('a proof fails with the name of the error when nothing answers at the origin', async (t) => {
  const web = await origin(t, {});
  const dead = web.url.replace(/:\d+$/, ':1');
  await assert.rejects(proveMarker(dead, ID, { waitMs: 150, pollMs: 40 }), /no answer/);
});
