// checkPolicy follows the eight rules of section D2a in docs/P1-PLAN.md. The rule numbers below are those.
// The function is pure and logs nothing. The caller logs `policy.blocked` with the category.
import { ALLOW_PHRASES, TERMS, type PolicyCategory } from './terms';

export type { PolicyCategory } from './terms';

// A word of a term or of an allow phrase. `single` is the word with every doubled letter cut to one.
type Word = { text: string; single: string };
type Phrase = { words: readonly Word[]; exact: boolean };

// A token of the text, as the forms that rule 3 lets it take, with and without a final s.
type Token = { forms: readonly string[]; singles: readonly string[] };

// A Devanagari letter ends in its vowel sign, which is a mark. So a mark before a number counts as the letter.
// No lookbehind: the web app imports this file as source, and Safari before 16.4 cannot parse one.
const NUMBER_THEN_LETTER = /(\p{N})(?=\p{L})/gu;
const LETTER_THEN_NUMBER = /([\p{L}\p{M}])(?=\p{N})/gu;
const NOT_LETTER_MARK_NUMBER = /[^\p{L}\p{M}\p{N}]+/gu;
const THREE_OR_MORE_OF_ONE_LETTER = /(\p{L})\1{2,}/gu;
const TWO_OR_MORE_OF_ONE_LETTER = /(\p{L})\1+/gu;
// A keycap digit is the digit, then U+FE0F, then U+20E3. Both are marks, so they would stay inside the token.
const KEYCAP_CHARACTERS = /[\uFE0F\u20E3]/gu;
// The list marks of rule 1: , ; : . ? ! & + / | the danda, the bullets U+2022 and U+2023, the ideographic comma U+3001,
// and the line breaks U+000A to U+000D, U+0085, U+2028, U+2029.
const LIST_MARK = /[,;:.?!&+\/|\u0964\u2022\u2023\u3001\u000A-\u000D\u0085\u2028\u2029]/u;

// Rule 1. One list of tokens for each segment of the text.
function tokenize(text: string): string[][] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(KEYCAP_CHARACTERS, '')
    .split(LIST_MARK)
    .map((segment) =>
      segment
        .replace(NUMBER_THEN_LETTER, '$1 ')
        .replace(LETTER_THEN_NUMBER, '$1 ')
        .replace(NOT_LETTER_MARK_NUMBER, ' ')
        .split(' ')
        .filter((token) => token !== ''),
    );
}

const cutToSingle = (word: string) => word.replace(TWO_OR_MORE_OF_ONE_LETTER, '$1');

function toToken(token: string): Token {
  const candidates = token.length > 1 && token.endsWith('s') ? [token, token.slice(0, -1)] : [token];
  return {
    forms: candidates.flatMap((candidate) => [
      candidate,
      candidate.replace(THREE_OR_MORE_OF_ONE_LETTER, '$1$1'),
      candidate.replace(THREE_OR_MORE_OF_ONE_LETTER, '$1'),
    ]),
    singles: candidates.map(cutToSingle),
  };
}

// A term goes through the same tokenizer as the text, so both sides are normalised alike.
function toPhrase(phrase: string, exact: boolean): Phrase {
  return { words: tokenize(phrase).flat().map((text) => ({ text, single: cutToSingle(text) })), exact };
}

const ALLOW: readonly Phrase[] = ALLOW_PHRASES.map((phrase) => toPhrase(phrase, false));
const REFUSED = TERMS.map((entry) => ({ entry, phrase: toPhrase(entry.term, entry.exact === true) }));

// Rule 3. `undefined` is a gap or a place past the end of the text, and matches no word.
function wordMatches(token: Token | undefined, word: Word, exact: boolean): boolean {
  if (token === undefined) return false;
  return token.forms.includes(word.text) || (!exact && token.singles.includes(word.single));
}

// Rule 2.
function matchesAt(tokens: readonly (Token | undefined)[], start: number, phrase: Phrase): boolean {
  return phrase.words.every((word, offset) => wordMatches(tokens[start + offset], word, phrase.exact));
}

export function checkPolicy(
  text: string,
): { allowed: true } | { allowed: false; category: PolicyCategory; matched: string } {
  // Rule 5. Each match of an allow phrase becomes a gap, in the order of the allow list.
  // An allow phrase is tried inside one segment at a time, so it never joins words across a list mark.
  const tokens = tokenize(text).flatMap((segment) => {
    const inSegment: (Token | undefined)[] = segment.map(toToken);
    for (const phrase of ALLOW) {
      for (let start = 0; start < inSegment.length; start++) {
        if (matchesAt(inSegment, start, phrase)) inSegment.fill(undefined, start, start + phrase.words.length);
      }
    }
    return inSegment;
  });

  // Rules 6 and 7. A term is tried over the tokens of every segment in one run, so a list mark does not stop it.
  for (const { entry, phrase } of REFUSED) {
    for (let start = 0; start < tokens.length; start++) {
      if (matchesAt(tokens, start, phrase)) {
        return { allowed: false, category: entry.category, matched: entry.term };
      }
    }
  }
  return { allowed: true };
}
