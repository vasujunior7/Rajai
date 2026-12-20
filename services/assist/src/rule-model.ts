// The rule model of POST /v1/assist/parse: one sentence in, a job draft out. It follows the ten rules
// of section D3b in docs/P1-PLAN.md, and the rule numbers below are those. A field that the rules
// cannot find stays absent, because a wrong guess costs the poster more than an empty field.
import type { JobDraft } from '@oddjobs/contracts';

/** What turns a sentence into a draft. `adapter` is the name that `assist.model_call` logs. */
export interface ModelPort {
  readonly adapter: string;
  draft(text: string, now: Date): Promise<JobDraft>;
}

/** Rule 1. A word as typed, and its match form: lower case, without `,`, `.`, `;`, `!` or `?` at its end. */
type Word = { typed: string; form: string };

/** Rule 4. A time of day as written after `by` or `before`. A bare `9` or `21:30` has no `half`. */
type Time = { hour: number; minute: number; half?: 'am' | 'pm'; day?: 'today' | 'tomorrow' };
/** Rule 4. When a deadline falls due: so many minutes from now, or at a time of day. */
type Due = { inMinutes: number } | { at: Time };

/**
 * Rule 2. A run of words in the form of rule 3, 4, 5 or 6. `end` is the index after its last word.
 * A marker keeps its place when its value is dropped. A price may be over the limit, and a deadline
 * has no `due` when an unread word follows its time.
 */
type Marker =
  | { kind: 'price'; end: number; tier: 'explicit' | 'plain'; value: number }
  | { kind: 'deadline'; end: number; due?: Due }
  | { kind: 'pickup'; end: number; words: Word[] }
  | { kind: 'dropArea'; end: number; value: string };
/** The marker that starts at each word, if one does. */
type MarkerStarts = ReadonlyArray<Marker | undefined>;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
// India keeps one offset all year, so a time in Asia/Kolkata needs no time zone data.
const IST_OFFSET_MS = 5.5 * HOUR_MS;

const MAX_PRICE = 500;
const MAX_TITLE = 80;
const WHOLE_NUMBER = /^\d+$/;
const END_PUNCTUATION = /[,.;!?]+$/;
// Words are joined by one space, so a word of punctuation alone leaves a space at the end too.
const END_PUNCTUATION_AND_SPACE = /[\s,.;!?]+$/;
const UNIT_MINUTES = new Map([
  ['min', 1],
  ['mins', 1],
  ['minutes', 1],
  ['hr', 60],
  ['hrs', 60],
  ['hour', 60],
  ['hours', 60],
]);
const PLACE = /^[a-z]{1,4}-?\d{1,3}[a-z]?$/;
const BORROW_WORDS = new Set(['borrow', 'lend', 'udhaar']);
const TITLE_TAIL = new Set(['to', 'in', 'at', 'my', 'near']);
// Rule 10 reads a word without the punctuation in it or around it, so `Room: (214)`, `room.214` and
// `rm-12` are `room 214`, `room214` and `rm12`. The plan's rule names `room 214` and `rm-12` only.
// The punctuation, and `no`, `num` or `number` before the number, are added here, because that is
// how a room is written on a campus in India. A sign such as `₹` is no punctuation, so `room ₹20` holds a price.
const PUNCTUATION = /\p{P}/gu;
const ROOM_WORD = /^(?:room|rm)$/;
const NUMBER_WORD = /^(?:no|num|number)$/;
const ROOM_NUMBER = /^(?:no|num|number)?\p{Nd}/u;
const ROOM_IN_ONE_WORD = /^(?:room|rm)(?:no|num|number)?\p{Nd}/u;

/** Rule 1. */
function toWords(text: string): Word[] {
  return text
    .split(/\s+/)
    .filter((typed) => typed !== '')
    .map((typed) => ({ typed, form: typed.toLowerCase().replace(END_PUNCTUATION, '') }));
}

const formAt = (words: readonly Word[], i: number) => words[i]?.form ?? '';
/** The words as typed, joined by one space, with the first letter in upper case. */
function phrase(words: readonly Word[]): string {
  const joined = words.map((word) => word.typed).join(' ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** Rules 3 and 4. True when the text ends at word `i`, or the word there starts a marker. */
const nothingUnreadAt = (words: readonly Word[], starts: MarkerStarts, i: number) => i >= words.length || starts[i] !== undefined;

/** Rule 3. An explicit price at word `i`, without the optional `for`: `rs20`, `rs.20`, `₹20`, `20rs`, `20₹`, `rs 20`, `₹ 20`, `20 rs`, `20 rupees`. */
function explicitPriceAt(words: readonly Word[], i: number): { value: number; end: number } | undefined {
  const here = formAt(words, i);
  const next = formAt(words, i + 1);
  const oneWord = /^(?:rs\.?|₹)(\d+)$/.exec(here) ?? /^(\d+)(?:rs|₹)$/.exec(here);
  if (oneWord) return { value: Number(oneWord[1]), end: i + 1 };
  if ((here === 'rs' || here === '₹') && WHOLE_NUMBER.test(next)) return { value: Number(next), end: i + 2 };
  if (WHOLE_NUMBER.test(here) && (next === 'rs' || next === 'rupees')) return { value: Number(here), end: i + 2 };
  return undefined;
}

/** Rule 3. A plain price is `for <n>` with 5 or more, and it counts only when nothing unread follows it. */
function priceAt(words: readonly Word[], i: number, starts: MarkerStarts): Marker | undefined {
  const afterFor = formAt(words, i) === 'for' ? i + 1 : i;
  const explicit = explicitPriceAt(words, afterFor);
  if (explicit) return { kind: 'price', tier: 'explicit', ...explicit };

  const n = formAt(words, i + 1);
  const plain = afterFor > i && WHOLE_NUMBER.test(n) && Number(n) >= 5 && nothingUnreadAt(words, starts, i + 2);
  return plain ? { kind: 'price', tier: 'plain', value: Number(n), end: i + 2 } : undefined;
}

const halfOf = (form: string | undefined) => (form === 'am' || form === 'pm' ? form : undefined);
const dayOf = (form: string | undefined) => (form === 'today' || form === 'tomorrow' ? form : undefined);

/** Rule 4. A time at word `i`: `9`, `9:30`, `9pm` or `21:30`, then `am` or `pm` as its own word, then `today` or `tomorrow`. */
function timeAt(words: readonly Word[], i: number): { time: Time; end: number } | undefined {
  const written = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(formAt(words, i));
  if (!written) return undefined;
  const hour = Number(written[1]);
  const minute = Number(written[2] ?? 0);
  let end = i + 1;
  let half = halfOf(written[3]);
  if (!half) {
    half = halfOf(words[end]?.form);
    if (half) end += 1;
  }
  if (hour > 23 || minute > 59 || (half && (hour < 1 || hour > 12))) return undefined;
  const day = dayOf(words[end]?.form);
  if (day) end += 1;
  return { time: { hour, minute, half, day }, end };
}

/** Rule 4. `in <n>` with a unit, or `by` or `before` with a time. A time counts only when nothing unread follows it. */
function deadlineAt(words: readonly Word[], i: number, starts: MarkerStarts): Marker | undefined {
  const form = formAt(words, i);
  if (form === 'in') {
    const n = formAt(words, i + 1);
    const unit = UNIT_MINUTES.get(formAt(words, i + 2));
    return WHOLE_NUMBER.test(n) && unit ? { kind: 'deadline', end: i + 3, due: { inMinutes: Number(n) * unit } } : undefined;
  }
  if (form !== 'by' && form !== 'before') return undefined;
  const found = timeAt(words, i + 1);
  if (!found) return undefined;
  return { kind: 'deadline', end: found.end, due: nothingUnreadAt(words, starts, found.end) ? { at: found.time } : undefined };
}

/** Rule 5. `from` with a word after it. Its words run up to the next marker, the next `to`, or the end of the text. */
function pickupAt(words: readonly Word[], i: number, starts: MarkerStarts): Marker | undefined {
  if (formAt(words, i) !== 'from' || i + 1 >= words.length) return undefined;
  let end = i + 1;
  while (end < words.length && formAt(words, end) !== 'to' && !starts[end]) end += 1;
  return { kind: 'pickup', end, words: words.slice(i + 1, end) };
}

/**
 * Rule 6. `to <place>`, where the place is a hostel code such as `BH-3` and never a room.
 * Not in the plan: `rs50` has the shape of a hostel code and is a price, so `up to rs50` names no place.
 */
function dropAreaAt(words: readonly Word[], i: number): Marker | undefined {
  const place = formAt(words, i + 1);
  if (formAt(words, i) !== 'to' || !PLACE.test(place) || /^(?:room|rm)/.test(place)) return undefined;
  if (explicitPriceAt(words, i + 1)) return undefined;
  return { kind: 'dropArea', end: i + 2, value: place.toUpperCase() };
}

/**
 * Rule 10. How many words the room that starts at word `i` takes, or 0 when none starts there:
 * `room` or `rm` and then its number, or one word such as `room214` or `rm-12`.
 * A room number is private, so it never reaches the title or the pickup.
 */
function roomAt(words: readonly Word[], i: number): 0 | 1 | 2 | 3 {
  const bare = (k: number) => formAt(words, k).replace(PUNCTUATION, '');
  if (ROOM_IN_ONE_WORD.test(bare(i))) return 1;
  if (!ROOM_WORD.test(bare(i))) return 0;
  if (ROOM_NUMBER.test(bare(i + 1))) return 2;
  return NUMBER_WORD.test(bare(i + 1)) && ROOM_NUMBER.test(bare(i + 2)) ? 3 : 0;
}

/** True when word `i` belongs to a room that started at a word before it. */
const insideRoom = (words: readonly Word[], i: number) => roomAt(words, i - 1) >= 2 || roomAt(words, i - 2) === 3;

/**
 * Rule 2. The markers of the text, and the index of the first one's first word.
 * The marker that starts at a word is found from the last word to the first, because a plain price,
 * a time and a pickup each look at the marker after them. The words are then read from left to
 * right: take the marker that starts at a word, and go on after its last word.
 *
 * Not in the plan: no marker starts at the number of a room, so `room 214 rs 20` costs 20 and not 214.
 */
function readMarkers(words: readonly Word[]): { markers: Marker[]; first: number } {
  const starts: Array<Marker | undefined> = [];
  for (let i = words.length - 1; i >= 0; i -= 1) {
    if (insideRoom(words, i)) continue;
    starts[i] = priceAt(words, i, starts) ?? deadlineAt(words, i, starts) ?? pickupAt(words, i, starts) ?? dropAreaAt(words, i);
  }

  const markers: Marker[] = [];
  let first = words.length;
  let i = 0;
  while (i < words.length) {
    const marker = starts[i];
    if (!marker) {
      i += 1;
      continue;
    }
    if (markers.length === 0) first = i;
    markers.push(marker);
    i = marker.end;
  }
  return { markers, first };
}

/** Rule 7. The one marker of a kind. Two or more leave the field out. */
function only<K extends Marker['kind']>(markers: readonly Marker[], kind: K): Extract<Marker, { kind: K }> | undefined {
  const found = markers.filter((marker): marker is Extract<Marker, { kind: K }> => marker.kind === kind);
  return found.length === 1 ? found[0] : undefined;
}

/** Rule 3. One explicit price is the price. With none, one plain price is. A price above 500 is dropped. */
function priceOf(markers: readonly Marker[]): number | undefined {
  const prices = markers.filter((marker) => marker.kind === 'price');
  const explicit = prices.filter((price) => price.tier === 'explicit');
  const deciding = explicit.length > 0 ? explicit : prices;
  const price = deciding.length === 1 ? deciding[0] : undefined;
  return price && price.value <= MAX_PRICE ? price.value : undefined;
}

/** The start of the day in Asia/Kolkata that holds a moment. */
const istMidnight = (ms: number) => Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

/** Rule 4. The hours of the day that a time names: one for `9pm`, `0:15` or `21:30`, two for `9` or `9:30`. */
function hoursOf({ hour, half }: Time): [number] | [number, number] {
  if (half) return [(hour % 12) + (half === 'pm' ? 12 : 0)];
  if (hour === 0 || hour >= 13) return [hour];
  return [hour % 12, (hour % 12) + 12];
}

/** Rule 4. The moment that a time names, read in Asia/Kolkata. Nothing when the day word drops it. */
function momentOf(time: Time, now: number): number | undefined {
  const today = istMidnight(now);
  const hours = hoursOf(time);
  const onToday = (hour: number) => today + hour * HOUR_MS + time.minute * MINUTE_MS;
  if (time.day === 'tomorrow') return hours.length === 1 ? onToday(hours[0]) + DAY_MS : undefined;

  const next = Math.min(...hours.map(onToday).map((at) => (at > now ? at : at + DAY_MS)));
  return time.day === 'today' && istMidnight(next) !== today ? undefined : next;
}

/** Rule 4. The deadline of the marker. One less than 10 minutes or more than 24 hours ahead is dropped. */
function deadlineOf(due: Due | undefined, now: Date): string | undefined {
  if (!due) return undefined;
  const at = 'inMinutes' in due ? now.getTime() + due.inMinutes * MINUTE_MS : momentOf(due.at, now.getTime());
  if (at === undefined) return undefined;
  const ahead = at - now.getTime();
  return ahead >= 10 * MINUTE_MS && ahead <= DAY_MS ? new Date(at).toISOString() : undefined;
}

/** Rules 5 and 10. The pickup of a `from` run, without a leading `the`. A run that holds a room is dropped whole. */
function pickupOf(run: readonly Word[]): string | undefined {
  if (run.some((_, i) => roomAt(run, i) > 0)) return undefined;
  const pickup = phrase(formAt(run, 0) === 'the' ? run.slice(1) : run).replace(END_PUNCTUATION_AND_SPACE, '');
  return pickup.length >= 2 && pickup.length <= 60 ? pickup : undefined;
}

/**
 * Rules 8 and 10. The words before the first marker, cut to 80 characters. A room ends the title
 * earlier, and the title then loses `to`, `in`, `at`, `my` and `near` from its end, one at a time.
 */
function titleOf(words: readonly Word[], firstMarker: number): string | undefined {
  const room = words.findIndex((_, i) => i < firstMarker && roomAt(words, i) > 0);
  let end = firstMarker;
  if (room !== -1) {
    end = room;
    while (end > 0 && TITLE_TAIL.has(formAt(words, end - 1))) end -= 1;
  }
  const title = phrase(words.slice(0, end)).slice(0, MAX_TITLE).replace(END_PUNCTUATION_AND_SPACE, '');
  return title.length >= 3 ? title : undefined;
}

/** Rule 9. */
function kindOf(words: readonly Word[], pickup: string | undefined): JobDraft['kind'] {
  if (words.some((word) => BORROW_WORDS.has(word.form))) return 'BORROW';
  return pickup === undefined ? undefined : 'FETCH';
}

function draftOf(text: string, now: Date): JobDraft {
  const words = toWords(text);
  const { markers, first } = readMarkers(words);

  const title = titleOf(words, first);
  const pickup = pickupOf(only(markers, 'pickup')?.words ?? []);
  const dropArea = only(markers, 'dropArea')?.value;
  const listedPrice = priceOf(markers);
  const deadline = deadlineOf(only(markers, 'deadline')?.due, now);
  const kind = kindOf(words, pickup);

  // A field that was not found has no key.
  const draft: JobDraft = {};
  if (kind) draft.kind = kind;
  if (title) draft.title = title;
  if (pickup) draft.pickup = pickup;
  if (dropArea) draft.dropArea = dropArea;
  if (listedPrice !== undefined) draft.listedPrice = listedPrice;
  if (deadline) draft.deadline = deadline;
  return draft;
}

/** The model that needs no network: the ten rules. The same text and clock always give the same draft. */
export class RuleModel implements ModelPort {
  readonly adapter = 'rule';

  async draft(text: string, now: Date): Promise<JobDraft> {
    return draftOf(text, now);
  }
}
