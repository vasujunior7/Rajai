// Packs a folder for Amplify and reads which files a page loads. This module
// imports fflate, so scripts/deploy-web.mjs loads it only after its npm ci.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { zipSync } from 'fflate';

// The files of `dir` as one zip in memory, with the entries of `extra` beside
// them. An entry name is the path from `dir` with forward slashes, which the
// zip format asks for and which path.join does not give on Windows.
export function zipDir(dir, extra = {}) {
  const files = {};
  const walk = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const name = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(path.join(folder, entry.name), `${name}/`);
      else if (entry.isFile()) files[name] = readFileSync(path.join(folder, entry.name));
    }
  };
  walk(dir, '');
  for (const [name, bytes] of Object.entries(extra)) {
    if (Object.hasOwn(files, name)) throw new Error(`zipDir: the folder already holds ${name}`);
    files[name] = bytes;
  }
  return zipSync(files);
}

const COMMENT = /<!--[\s\S]*?-->/g;
const TAG = /<(script|link)\b([^>]*)>/gi;
// A scheme or two slashes. Each one names a host, and the web deploy can
// compare only the files that it published.
const OTHER_HOST = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function attribute(attributes, name) {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attributes);
  return found ? (found[1] ?? found[2] ?? found[3]) : undefined;
}

// The `src` of each script and the `href` of each stylesheet of a page, in
// page order, without the URLs on another host. It reads the tags that a
// build tool writes. It is no HTML parser, so a tag inside a script's own text
// would count.
export function referencedAssets(html) {
  const found = [];
  for (const [, tag, attributes] of html.replace(COMMENT, '').matchAll(TAG)) {
    const isScript = tag.toLowerCase() === 'script';
    if (!isScript && !/\bstylesheet\b/i.test(attribute(attributes, 'rel') ?? '')) continue;
    const url = attribute(attributes, isScript ? 'src' : 'href');
    if (url && !OTHER_HOST.test(url)) found.push(url);
  }
  return found;
}
