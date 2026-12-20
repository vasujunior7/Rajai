// Proves that a web origin serves one release. Each proof polls until the
// origin gives the expected bytes, and throws when the wait is over. Nothing
// here prints.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { assetPath } from './release.mjs';

const WAIT = { waitMs: 60_000, pollMs: 2_000 };
const REQUEST_MS = 10_000;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Fetches `url` until `accepts` takes the body of a 200 answer. `what` names
// the file in the error, which holds the last thing that the origin did.
async function served(url, what, accepts, { waitMs, pollMs }) {
  const started = Date.now();
  let last = 'no answer';
  for (;;) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_MS) });
      const body = Buffer.from(await res.arrayBuffer());
      if (res.status === 200 && accepts(body)) return;
      last = `status=${res.status} bytes=${body.length}`;
    } catch (error) {
      last = `no answer (${error?.name ?? 'Error'})`;
    }
    if (Date.now() - started >= waitMs) {
      const error = new Error(`the origin does not serve ${what} of this release after ${Math.round(waitMs / 1000)} s: ${last}`);
      error.name = 'NotServed';
      throw error;
    }
    await sleep(pollMs);
  }
}

// The marker file is in this zip alone, at a path that no cache has seen. So
// it shows which zip the origin holds.
export function proveMarker(webUrl, id, wait = WAIT) {
  const name = `release-${id}.txt`;
  return served(`${webUrl}/${name}`, name, (body) => body.equals(Buffer.from(id)), wait);
}

// The page must equal the local index.html byte for byte.
export function proveIndex(webUrl, dir, wait = WAIT) {
  const local = readFileSync(path.join(dir, 'index.html'));
  return served(`${webUrl}/`, 'index.html', (body) => body.equals(local), wait);
}

// A script or stylesheet that the page names must have the SHA-256 of the
// local file. Two files of one length can differ, so a length proves nothing.
// Returns the hash.
export async function proveAsset(webUrl, dir, reference, wait = WAIT) {
  const file = assetPath(reference);
  const expected = sha256(readFileSync(path.join(dir, file)));
  await served(new URL(reference, `${webUrl}/`), file, (body) => sha256(body) === expected, wait);
  return expected;
}
