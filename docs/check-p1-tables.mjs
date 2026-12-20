// A reference reading of the D2a and D3b rules in P1-PLAN.md.
// It reads the term table, the allow phrases and the three appendix tables from the plan,
// runs a short reading of the rules over every row, and checks each expected draft
// against the JobDraft limits in section 5.1 of docs/PLAN.md.
// It is not the implementation: it has no logging contract and no package layout.
// Usage: node docs/check-p1-tables.mjs [path to P1-PLAN.md] [--verbose]
// Prints one JSON line per failed check (every check with --verbose), then a summary.
// The exit code is the number of problems.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const planPath = args.find((a) => !a.startsWith('--')) ?? join(dirname(fileURLToPath(import.meta.url)), 'P1-PLAN.md');
const plan = readFileSync(planPath, 'utf8').replace(/\r\n/g, '\n');

let problems = 0;
const check = (event, ok, fields) => {
  if (!ok) problems += 1;
  if (!ok || verbose) console.log(JSON.stringify({ event, ok, ...fields }));
};

// ---------- reading the plan ----------
function between(start, endRe) {
  const a = plan.indexOf(start);
  if (a < 0) throw new Error(`section not found: ${start.trim()}`);
  const rest = plan.slice(a + start.length);
  const m = endRe.exec(rest);
  return rest.slice(0, m ? m.index : rest.length);
}
const backticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const tableRows = (text) => text.split('\n')
  .filter((l) => /^\|\s*\d+\s*\|/.test(l))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const unquote = (cell) => {
  const m = /^`(.*)`$/s.exec(cell);
  if (!m) throw new Error(`cell is not in backticks: ${cell}`);
  return m[1];
};
// Row numbers must run 1, 2, 3 with no gap and no repeat, and each row has the cells of its header.
function numbered(name, rows, minimum, cells) {
  rows.forEach((row, i) => check('table.row_number', Number(row[0]) === i + 1, { table: name, expect: i + 1, got: row[0] }));
  rows.forEach((row) => check('table.cell_count', row.length === cells, { table: name, row: row[0], expect: cells, got: row.length }));
  check('table.minimum_rows', rows.length >= minimum, { table: name, rows: rows.length, minimum });
}
// A table line that is not a header, not a rule and not a numbered row is a row that nothing reads.
function unreadRows(name, text) {
  for (const line of text.split('\n')) {
    if (!line.startsWith('|') || /^\|\s*#\s*\|/.test(line) || /^\|[-| ]+\|$/.test(line) || /^\|\s*\d+\s*\|/.test(line)) continue;
    check('table.row_unreadable', false, { table: name, line: line.slice(0, 60) });
  }
}
const outsideCode = (cell) => cell.replace(/`[^`]*`/g, '');

const d2a = between('\n### D2a. ', /\n### /);
const appendixA = between('\n## Appendix A. ', /\n## /);
const appendixB = between('\n## Appendix B. ', /\n## /);

// ---------- the term table of D2a ----------
const CATEGORIES = ['DRUGS', 'WEAPONS', 'PROXY'];
const TERMS = [];
const TERM_TABLE_PROBLEMS = [];      // reported in the run part below
for (const line of d2a.split('\n')) {
  const cells = line.split('|').map((c) => c.trim());
  if (cells.length !== 5 || cells[1] === 'Category' || /^-+$/.test(cells[1])) continue;
  // Every other three-column row of the section must be a term row that this script reads in full.
  if (!CATEGORIES.includes(cells[1])) { TERM_TABLE_PROBLEMS.push(['terms.category', { got: cells[1] }]); continue; }
  for (const cell of [cells[2], cells[3]]) {
    if (outsideCode(cell).replace(/[\s,]/g, '') !== '') TERM_TABLE_PROBLEMS.push(['terms.cell_text', { category: cells[1], cell: cell.slice(0, 60) }]);
  }
  for (const term of backticked(cells[2])) TERMS.push({ term, category: cells[1], exact: false });
  for (const term of backticked(cells[3])) TERMS.push({ term, category: cells[1], exact: true });
}
const ALLOW_PHRASES = backticked(/^Allow phrases: (.+)$/m.exec(d2a)?.[1] ?? '');
// The never-add list is the text between "Do not add" and "as a one-word term". Every entry is a code span.
const NEVER_LIST = /Do not add (.+?) as a one-word term/.exec(d2a)?.[1] ?? '';
const NEVER_ADD = backticked(NEVER_LIST);

// ---------- policy, rules 1 to 7 of D2a ----------
const GAP = '\u0000';
// Rule 1. The code points are the ones the rule names, in the order of its sentence.
const KEYCAP_CODES = [0xfe0f, 0x20e3];
// comma, semicolon, colon, full stop, question mark, exclamation mark, ampersand, plus sign, slash, vertical bar, danda,
// bullet, triangular bullet, ideographic comma
const LIST_MARK_CODES = [0x2c, 0x3b, 0x3a, 0x2e, 0x3f, 0x21, 0x26, 0x2b, 0x2f, 0x7c, 0x964, 0x2022, 0x2023, 0x3001];
const LINE_BREAK_CODES = [0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029];
// The text is walked one character at a time. The result is one list of tokens for each segment.
function segmentsOf(text) {
  const segments = [''];
  for (const ch of text.normalize('NFKC').toLowerCase()) {
    const code = ch.codePointAt(0);
    if (KEYCAP_CODES.includes(code)) continue;
    if (LIST_MARK_CODES.includes(code) || LINE_BREAK_CODES.includes(code)) segments.push('');
    else segments[segments.length - 1] += ch;
  }
  return segments.map((segment) => segment
    .replace(/(\p{N})(?=\p{L})/gu, '$1 ')
    .replace(/([\p{L}\p{M}])(?=\p{N})/gu, '$1 ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim().split(/\s+/u).filter(Boolean));
}
const tokenise = (text) => segmentsOf(text).flat();
const cutRuns = (s, min, to) => s.replace(/(\p{L})\1+/gu, (run, ch) => (run.length >= min ? ch.repeat(to) : run));
// Rule 3.
function wordMatches(token, word, exact) {
  if (token === GAP) return false;
  const candidates = token.endsWith('s') ? [token, token.slice(0, -1)] : [token];
  return candidates.some((c) => c !== '' && (
    c === word
    || cutRuns(c, 3, 2) === word
    || cutRuns(c, 3, 1) === word
    || (!exact && cutRuns(c, 2, 1) === cutRuns(word, 2, 1))));
}
// Rule 2.
const phraseAt = (tokens, i, words, exact) => i + words.length <= tokens.length
  && words.every((w, k) => wordMatches(tokens[i + k], w, exact));
const allowWords = ALLOW_PHRASES.map((p) => tokenise(p));
const termWords = TERMS.map((t) => ({ ...t, words: tokenise(t.term) }));

function checkPolicy(text) {
  // Rule 1: every token carries the number of its segment. The numbers never fall along the list.
  const tokens = [];
  const segmentOf = [];
  segmentsOf(text).forEach((segment, number) => {
    for (const token of segment) { tokens.push(token); segmentOf.push(number); }
  });
  // Rule 5: an allow phrase becomes a gap that no term matches across.
  // Its first and its last word must carry one segment number, so it does not join words across a list mark.
  for (const words of allowWords) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (segmentOf[i] === segmentOf[i + words.length - 1] && phraseAt(tokens, i, words, false)) {
        tokens.splice(i, words.length, GAP);
        segmentOf.splice(i, words.length, segmentOf[i]);
      }
    }
  }
  // Rule 6: the first term in table order decides. A term does not ask for the segment numbers.
  for (const t of termWords) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (phraseAt(tokens, i, t.words, t.exact)) return { allowed: false, category: t.category, matched: t.term };
    }
  }
  return { allowed: true };
}

// ---------- parse, rules 1 to 10 of D3b ----------
const IST_MS = 5.5 * 3600 * 1000;
const DAY_MS = 86400000;
const UNIT_MIN = new Map([['min', 1], ['mins', 1], ['minutes', 1], ['hr', 60], ['hrs', 60], ['hour', 60], ['hours', 60]]);
const PLACE = /^[a-z]{1,4}-?\d{1,3}[a-z]?$/;
const END_PUNCT = /[,.;!?]+$/;
const isNum = (w) => /^\d+$/.test(w ?? '');
const matchForm = (w) => w.toLowerCase().replace(END_PUNCT, '');
// Rule 10: "room 214" and "rm 12b" as two words, "room214" and "rm-12" as one.
const roomAt = (forms, k) => /^(?:room|rm)-?\d/.test(forms[k] ?? '')
  || ((forms[k] === 'room' || forms[k] === 'rm') && /^\d/.test(forms[k + 1] ?? ''));
const TITLE_TAIL = ['to', 'in', 'at', 'my', 'near'];

function draft(text, now) {
  // Rule 1.
  const words = text.trim().split(/\s+/).filter(Boolean);
  const form = words.map(matchForm);
  const n = words.length;
  const nowMs = now.getTime();
  const istMidnight = Math.floor((nowMs + IST_MS) / DAY_MS) * DAY_MS;
  const atToday = (h, min) => istMidnight + (h * 60 + min) * 60000 - IST_MS;
  const nextAt = (h, min) => (atToday(h, min) > nowMs ? atToday(h, min) : atToday(h, min) + DAY_MS);
  const istDay = (ms) => Math.floor((ms + IST_MS) / DAY_MS);

  // Rule 3: the nine explicit price forms, without the optional "for".
  function explicitAt(i) {
    const w = form[i];
    if (w === undefined) return null;
    let m;
    if ((m = /^(?:rs\.?|₹)(\d+)$/.exec(w))) return { len: 1, value: Number(m[1]) };
    if ((m = /^(\d+)(?:rs|₹)$/.exec(w))) return { len: 1, value: Number(m[1]) };
    if ((w === 'rs' || w === '₹') && isNum(form[i + 1])) return { len: 2, value: Number(form[i + 1]) };
    if (isNum(w) && (form[i + 1] === 'rs' || form[i + 1] === 'rupees')) return { len: 2, value: Number(w) };
    return null;
  }
  // Rule 4: a time, then am or pm as its own word, then today or tomorrow.
  function timeAt(i) {
    const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(form[i] ?? '');
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    let ap = m[3];
    let len = 1;
    if (!ap && (form[i + 1] === 'am' || form[i + 1] === 'pm')) { ap = form[i + 1]; len = 2; }
    if (h > 23 || min > 59) return null;
    if (ap && (h < 1 || h > 12)) return null;
    let day = null;
    if (form[i + len] === 'today' || form[i + len] === 'tomorrow') { day = form[i + len]; len += 1; }
    return { len, h, min, ap, day };
  }
  // Rule 2: the marker that starts at word i, or null.
  function markerAt(i) {
    if (i >= n) return null;
    const w = form[i];
    if (w === 'for') {
      const e = explicitAt(i + 1);
      if (e) return { kind: 'price', tier: 'explicit', end: i + 1 + e.len, value: e.value };
      if (isNum(form[i + 1])) {
        const value = Number(form[i + 1]);
        if (value >= 5 && (i + 2 >= n || markerAt(i + 2))) return { kind: 'price', tier: 'plain', end: i + 2, value };
      }
      return null;
    }
    const e = explicitAt(i);
    if (e) return { kind: 'price', tier: 'explicit', end: i + e.len, value: e.value };
    if (w === 'by' || w === 'before') {
      const t = timeAt(i + 1);
      return t ? { kind: 'deadline', end: i + 1 + t.len, time: t } : null;
    }
    if (w === 'in' && isNum(form[i + 1]) && UNIT_MIN.has(form[i + 2])) {
      return { kind: 'deadline', end: i + 3, minutes: Number(form[i + 1]) * UNIT_MIN.get(form[i + 2]) };
    }
    if (w === 'from' && i + 1 < n) return { kind: 'pickup', end: null };
    // Rule 6.
    const place = form[i + 1] ?? '';
    if (w === 'to' && PLACE.test(place) && !/^(room|rm)/.test(place)) return { kind: 'drop', end: i + 2, value: place.toUpperCase() };
    return null;
  }
  function deadlineValue(hit) {
    if (hit.minutes !== undefined) return nowMs + hit.minutes * 60000;
    if (!(hit.end >= n || markerAt(hit.end))) return null;       // an unread word follows the time
    const { h, min, ap, day } = hit.time;
    const one = ap !== undefined || h === 0 || h >= 13;
    const h24 = ap ? (h % 12) + (ap === 'pm' ? 12 : 0) : h;
    if (day === 'tomorrow') return one ? atToday(h24, min) + DAY_MS : null;
    const at = one ? nextAt(h24, min) : Math.min(nextAt(h % 12, min), nextAt((h % 12) + 12, min));
    if (day === 'today' && istDay(at) !== istDay(nowMs)) return null;
    return at;
  }

  const found = { price: [], deadline: [], pickup: [], drop: [] };
  let firstMarker = n;
  let i = 0;
  while (i < n) {
    const hit = markerAt(i);
    if (!hit) { i += 1; continue; }
    firstMarker = Math.min(firstMarker, i);
    if (hit.kind === 'pickup') {
      // Rule 5: the words run up to the next marker, the next "to", or the end.
      let j = i + 1;
      while (j < n && form[j] !== 'to' && !markerAt(j)) j += 1;
      found.pickup.push(words.slice(i + 1, j));
      i = j;
      continue;
    }
    found[hit.kind].push(hit);
    i = hit.end;
  }

  const out = {};
  // Rule 3: one explicit price wins. With none, one plain price wins.
  const explicit = found.price.filter((p) => p.tier === 'explicit');
  const plain = found.price.filter((p) => p.tier === 'plain');
  const price = explicit.length === 1 ? explicit[0] : (explicit.length === 0 && plain.length === 1 ? plain[0] : null);
  if (price && price.value <= 500) out.listedPrice = price.value;
  // Rule 7: a field with two or more markers stays absent.
  if (found.deadline.length === 1) {
    const at = deadlineValue(found.deadline[0]);
    if (at !== null && at - nowMs >= 10 * 60000 && at - nowMs <= 24 * 3600000) out.deadline = new Date(at).toISOString();
  }
  if (found.pickup.length === 1) {
    let run = found.pickup[0];
    const runForm = run.map(matchForm);
    const holdsRoom = runForm.some((_, k) => roomAt(runForm, k));          // rule 10
    if (runForm[0] === 'the') run = run.slice(1);
    let pickup = run.join(' ').replace(END_PUNCT, '');
    pickup = pickup.charAt(0).toUpperCase() + pickup.slice(1);
    if (!holdsRoom && pickup.length >= 2 && pickup.length <= 60) out.pickup = pickup;
  }
  if (found.drop.length === 1) out.dropArea = found.drop[0].value;
  // Rules 8 and 10: the title stops before its first room, and then loses the small words at its end.
  let titleEnd = firstMarker;
  for (let k = 0; k < firstMarker; k += 1) if (roomAt(form, k)) { titleEnd = k; break; }
  if (titleEnd < firstMarker) while (titleEnd > 0 && TITLE_TAIL.includes(form[titleEnd - 1])) titleEnd -= 1;
  let title = words.slice(0, titleEnd).join(' ').replace(END_PUNCT, '');
  title = (title.charAt(0).toUpperCase() + title.slice(1)).slice(0, 80).trimEnd();
  if (title.length >= 3) out.title = title;
  // Rule 9.
  if (form.some((w) => w === 'borrow' || w === 'lend' || w === 'udhaar')) out.kind = 'BORROW';
  else if (out.pickup !== undefined) out.kind = 'FETCH';
  return out;
}

// The limits of JobDraft, from section 5.1 of docs/PLAN.md.
function draftProblems(d, now) {
  const out = [];
  const known = ['kind', 'title', 'pickup', 'dropArea', 'listedPrice', 'deadline'];
  for (const k of Object.keys(d)) if (!known.includes(k)) out.push(`unknown key ${k}`);
  if ('kind' in d && !['FETCH', 'BORROW', 'OTHER'].includes(d.kind)) out.push('kind');
  const len = (k, lo, hi) => {
    if (k in d && (typeof d[k] !== 'string' || d[k].length < lo || d[k].length > hi)) out.push(`${k} length`);
  };
  len('title', 3, 80); len('pickup', 2, 60); len('dropArea', 2, 40);
  if ('listedPrice' in d && !(Number.isInteger(d.listedPrice) && d.listedPrice >= 0 && d.listedPrice <= 500)) out.push('listedPrice');
  if ('deadline' in d) {
    const t = Date.parse(d.deadline);
    const ahead = t - now.getTime();
    if (Number.isNaN(t) || new Date(t).toISOString() !== d.deadline || ahead < 10 * 60000 || ahead > 24 * 3600000) out.push('deadline');
  }
  return out;
}

// ---------- run ----------
// The term table checks itself.
check('terms.found', TERMS.length > 0 && ALLOW_PHRASES.length > 0 && NEVER_ADD.length > 0,
  { terms: TERMS.length, allow: ALLOW_PHRASES.length, never: NEVER_ADD.length });
check('terms.unique', new Set(TERMS.map((t) => t.term)).size === TERMS.length, {});
for (const [event, fields] of TERM_TABLE_PROBLEMS) check(event, false, fields);
for (const t of termWords) {
  check('terms.word_count', t.words.length >= 1 && t.words.length <= 3, { term: t.term, words: t.words.length });
  const got = checkPolicy(t.term);
  check('terms.self', got.allowed === false && got.category === t.category,
    { term: t.term, expect: t.category, got: got.allowed ? 'allowed' : `${got.category}:${got.matched}` });
}
ALLOW_PHRASES.forEach((phrase, k) => {
  check('allow.word_count', allowWords[k].length >= 1 && allowWords[k].length <= 3, { phrase, words: allowWords[k].length });
  const got = checkPolicy(phrase);
  check('allow.self', got.allowed === true, { phrase, got: got.allowed ? 'allowed' : `${got.category}:${got.matched}` });
});
check('never_add.list_text', outsideCode(NEVER_LIST).replace(/\bor\b/g, '').replace(/[\s,]/g, '') === '', { text: NEVER_LIST.slice(0, 80) });
for (const word of NEVER_ADD) {
  const got = checkPolicy(word);
  check('never_add.self', got.allowed === true, { word, got: got.allowed ? 'allowed' : `${got.category}:${got.matched}` });
}

// Appendix A.
const appendixAParts = appendixA.split('| # | Text | What the row pins |');
const [blockPart, passPart] = appendixAParts;
if (passPart === undefined) throw new Error('appendix A: the pass table header was not found');
check('table.header_count', appendixAParts.length === 2, { table: 'pass', headers: appendixAParts.length - 1 });
const blockRows = tableRows(blockPart);
const passRows = tableRows(passPart);
unreadRows('block', blockPart);
unreadRows('pass', appendixAParts.slice(1).join('\n'));
numbered('block', blockRows, 15, 4);
numbered('pass', passRows, 15, 3);
for (const [num, textCell, category] of blockRows) {
  const got = checkPolicy(unquote(textCell));
  check('policy.block_row', got.allowed === false && got.category === category,
    { row: Number(num), expect: category, got: got.allowed ? 'allowed' : `${got.category}:${got.matched}` });
}
for (const [num, textCell] of passRows) {
  const got = checkPolicy(unquote(textCell));
  check('policy.pass_row', got.allowed === true, { row: Number(num), got: got.allowed ? 'allowed' : `${got.category}:${got.matched}` });
}

// Appendix B.
const nowMatch = /`now` is `([^`]+)`/.exec(appendixB);
if (!nowMatch) throw new Error('appendix B: now was not found');
const now = new Date(nowMatch[1]);
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const parseRows = tableRows(appendixB);
unreadRows('parse', appendixB);
numbered('parse', parseRows, 12, 4);
for (const [num, textCell, expectCell, blockedCell] of parseRows) {
  const text = unquote(textCell);
  // The expected cell is an object literal. Turn it into JSON without running it as code.
  const asJson = unquote(expectCell).replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":').replace(/'/g, '"');
  // JSON.parse keeps the last of two equal keys and says nothing, so count the keys first.
  const keys = [...asJson.matchAll(/[{,]\s*"([A-Za-z_]\w*)":/g)].map((m) => m[1]);
  check('parse.expected_keys', new Set(keys).size === keys.length, { row: Number(num), keys });
  const expected = JSON.parse(asJson);
  const got = draft(text, now);
  const ok = same(got, expected);
  check('parse.row', ok, ok ? { row: Number(num) } : { row: Number(num), expected, got });
  const limits = draftProblems(expected, now);
  check('parse.contract', limits.length === 0, { row: Number(num), limits });
  const policy = checkPolicy(text);
  const blocked = policy.allowed ? 'no' : `${policy.category}: ${policy.matched}`;
  check('parse.blocked', blocked === blockedCell, { row: Number(num), expect: blockedCell, got: blocked });
}

console.log(`terms read: ${TERMS.length} (exact ${TERMS.filter((t) => t.exact).length}), allow phrases: ${ALLOW_PHRASES.length}, never-add words: ${NEVER_ADD.length}`);
console.log(`rows read: block=${blockRows.length} pass=${passRows.length} parse=${parseRows.length}`);
console.log(`problems: ${problems}`);
process.exit(problems);
