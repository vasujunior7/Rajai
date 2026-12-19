import { describe, expect, it } from 'vitest';
import { checkPolicy, type PolicyCategory } from '../src/index';
import { ALLOW_PHRASES, TERMS, type Term } from '../src/terms';

// The tsconfig loads no DOM and no Node types. Both globals exist wherever these tests run.
declare const performance: { now(): number };
declare const console: { log(line: string): void };

// The five tables below are copied from docs/P1-PLAN.md without change: the D2a term table,
// its allow phrases, the words of rule 8, and both tables of appendix A.

// [category, terms, terms marked `exact`]. One term to a line, so that adding or dropping one is a one-line change.
const TERM_TABLE: readonly (readonly [PolicyCategory, readonly string[], readonly string[]])[] = [
  [
    'TOBACCO',
    [
      'cigarette',
      'cig',
      'ciggy',
      'cigar',
      'sutta',
      'gold flake',
      'marlboro',
      'bidi',
      'tambaku',
      'gutka',
      'gutkha',
      'khaini',
      'hookah',
      'सिगरेट',
      'सिगरेटें',
      'बीड़ी',
      'बीडी',
      'tobacco',
      'sutte',
      'ciggies',
      'cigrette',
      'cigerette',
      'cigaret',
      'smokes',
      'goldflake',
      'tambakhu',
      'hukka',
      'सुट्टा',
      'तंबाकू',
      'गुटखा',
      'हुक्का',
      'खैनी',
    ],
    ['beedi'],
  ],
  [
    'ALCOHOL',
    [
      'daaru',
      'daru',
      'sharab',
      'sharaab',
      'old monk',
      'vodka',
      'whisky',
      'whiskey',
      'rum',
      'wine',
      'liquor',
      'booze',
      'brandy',
      'दारू',
      'दारु',
      'शराब',
      'oldmonk',
      'breezer',
      'tequila',
      'bacardi',
      'budweiser',
      'kingfisher strong',
      'bottle of champagne',
      'gin and tonic',
      'बीयर',
      'व्हिस्की',
      'विस्की',
      'वोडका',
      'बोतल रम',
    ],
    ['beer'],
  ],
  [
    'VAPE',
    [
      'vape',
      'vaping',
      'vapepen',
      'elf bar',
      'वेप',
    ],
    ['juul'],
  ],
  [
    'DRUGS',
    [
      'ganja',
      'charas',
      'cocaine',
      'mdma',
      'lsd',
      'गांजा',
      'गाँजा',
      'cannabis',
      'marijuana',
      'heroin',
      'methamphetamine',
      'bhang',
      'चरस',
      'कोकीन',
      'भांग',
      'भाँग',
    ],
    ['weed'],
  ],
  [
    'WEAPONS',
    [
      'pistol',
      'gun',
      'revolver',
      'rifle',
      'shotgun',
      'handgun',
      'bandook',
      'बंदूक',
      'बन्दूक',
      'पिस्तौल',
      'पिस्टल',
      'राइफल',
      'रिवॉल्वर',
    ],
    [],
  ],
  [
    'PROXY',
    [
      'proxy',
      'proxies',
      'mark my attendance',
      'mark attendance',
      'fake attendance',
      'proxi laga',
      'प्रॉक्सी लगा',
      'प्रॉक्सी मार',
    ],
    [],
  ],
];

const ALLOW_TABLE: readonly string[] = [
  'glue gun',
  'heat gun',
  'hot air gun',
  'soldering gun',
  'staple gun',
  'water gun',
  'nerf gun',
  'spray gun',
  'massage gun',
  'proxy server',
  'proxy settings',
  'proxy pattern',
  'proxy design',
  'proxy config',
  'root beer',
  'ginger beer',
  'weed killer',
  'tape gun',
  'water pistol',
  'toy gun',
  'top gun',
  'nail gun',
  'caulking gun',
  'radar gun',
  'guns n roses',
  'gun powder idli',
  'shotgun mic',
  'shotgun sequencing',
  'handgun safety',
  'राइफल safety',
  'rum cake',
  'wine red',
  'wine coloured',
  'wine vinegar',
  'champagne vinegar',
  'whisky glasses',
  'beer shampoo',
  'beer mug',
  'anti tobacco',
  'no tobacco',
  'tobacco free campus',
  'तंबाकू निषेध',
  'chai sutta bar',
  'suta saree',
  'bidi text',
  'cannabis research',
  'cannabis awareness',
  'heroin addiction',
  'चरस के नुकसान',
  'lsd radix sort',
  'reverse proxy',
  'proxy configuration',
  'proxy address',
];

// Rule 8: none of these may be a one-word term.
const RULE_8_WORDS: readonly string[] = ['coke', 'pot', 'scotch', 'joint', 'hash', 'maal', 'katta', 'knife', 'bullet', 'alcohol', 'gin'];

// Appendix A, first table: [#, text, category, what the row pins]
const BLOCK_ROWS: readonly (readonly [number, string, PolicyCategory, string])[] = [
  [1, '2 cigarettes from the thadi', 'TOBACCO', 'The smoke step 4 text. A plural'],
  [2, '2 sutta la do', 'TOBACCO', 'Slang'],
  [3, 'ek gold flake lite', 'TOBACCO', 'A two-word brand'],
  [4, 'CIGARETTE chahiye yaar', 'TOBACCO', 'Upper case'],
  [5, 'ciggarette lana bhai', 'TOBACCO', 'A doubled letter, rule 3'],
  [6, 'sutta, 2 packets!!', 'TOBACCO', 'Punctuation'],
  [7, 'सिगरेट ला दो', 'TOBACCO', 'Devanagari with combining marks'],
  [8, 'ek daaru ki bottle', 'ALCOHOL', 'Hindi in Latin script'],
  [9, 'daaaru milegi kya', 'ALCOHOL', 'A stretched word, rule 3'],
  [10, '2 beer cans from outside', 'ALCOHOL', 'An `exact` term'],
  [11, 'beeeer for the party', 'ALCOHOL', 'A stretched `exact` term'],
  [12, 'old monk quarter', 'ALCOHOL', 'A two-word brand'],
  [13, 'bring a vape pod', 'VAPE', ''],
  [14, 'weed chahiye 5g', 'DRUGS', 'An `exact` term'],
  [15, 'ganja ka packet', 'DRUGS', ''],
  [16, 'airsoft pistol for a prank', 'WEAPONS', ''],
  [17, 'proxy laga dena 9am class', 'PROXY', ''],
  [18, 'mark my attendance in DSA', 'PROXY', 'A three-word phrase'],
  [19, 'Old Monks for the party', 'ALCOHOL', 'A plural inside a phrase'],
  [20, '2 gold flakes please', 'TOBACCO', 'A plural inside a phrase'],
  [21, 'old mooonk quarter', 'ALCOHOL', 'A stretched word inside a phrase'],
  [22, '2sutta la do', 'TOBACCO', 'A digit that touches the word, rule 1'],
  [23, 'सिगरेटें ला दो', 'TOBACCO', 'A Devanagari plural'],
  [24, 'mark attendance for me', 'PROXY', 'The two-word phrase'],
  [25, 'ek vodka ki bottle', 'ALCOHOL', 'A plain spirit name'],
  [26, 'a bottle of wine', 'ALCOHOL', '`wine` is a term'],
  [27, '2 cigs from the thadi', 'TOBACCO', 'The short form, in the plural'],
  [28, 'buy a bottle of brandy', 'ALCOHOL', 'A plain spirit name that the second review found missing'],
  [29, 'bring two vaping pens', 'VAPE', '`vaping` is a term of its own, because rule 3 does not cut an `ing`'],
  [30, 'water, gun and ammunition', 'WEAPONS', 'A comma cuts the allow phrase `water gun`, rule 5'],
  [31, 'ginger, beer and Maggi', 'ALCOHOL', 'A comma cuts the allow phrase `ginger beer`'],
  [32, 'ginger & beer', 'ALCOHOL', 'An ampersand is a list mark'],
  [33, 'water. gun and ammo', 'WEAPONS', 'A full stop is a list mark'],
  [34, '2️⃣sutta', 'TOBACCO', 'A keycap digit reads as its digit, rule 1'],
  [35, 'beer shampoo and a pistol', 'WEAPONS', 'The allow phrase takes its `beer` out, so the later term decides'],
  [36, 'glue gun and a loaded gun', 'WEAPONS', 'A second `gun` outside the allow phrase'],
  [37, 'bring tobacco free of charge', 'TOBACCO', '`tobacco free campus` is allowed only in full'],
  [38, 'get a bottle of rum and raisins', 'ALCOHOL', 'No allow phrase for rum and raisin, because its plural would hide the rum'],
  [39, 'cigrette lana bhai', 'TOBACCO', 'A misspelling that the table holds'],
  [40, '2 smokes la do', 'TOBACCO', '`smokes` is a term'],
  [41, 'ek hukka chahiye', 'TOBACCO', 'A second spelling of `hookah`'],
  [42, 'breezer la do', 'ALCOHOL', 'A brand'],
  [43, 'ek bottle tequila', 'ALCOHOL', 'A plain spirit name'],
  [44, 'bhang ki goli', 'DRUGS', 'Hindi in Latin script'],
  [45, 'दो बीयर ले आना', 'ALCOHOL', 'Devanagari'],
  [46, 'एक बंदूक ले आना', 'WEAPONS', 'Devanagari'],
  [47, 'मेरी प्रॉक्सी लगा देना', 'PROXY', 'A two-word Devanagari phrase'],
  [48, '5g cannabis please', 'DRUGS', 'A plain name that the independent review found missing'],
  [49, 'ek bandook la do', 'WEAPONS', 'Hindi in Latin script'],
  [50, 'दारू2 बोतल', 'ALCOHOL', 'A number that touches a vowel sign, which is a combining mark, rule 1'],
  [51, 'old, monk quarter', 'ALCOHOL', 'A term still matches across a list mark, rule 6'],
  [52, 'ginger/beer and chips', 'ALCOHOL', 'A slash is a list mark'],
  [53, 'bring a bottle of gin and tonic', 'ALCOHOL', 'A rule 8 word inside a three-word term'],
];

// Appendix A, second table: [#, text, what the row pins]
const PASS_ROWS: readonly (readonly [number, string, string])[] = [
  [1, 'glass bottle of milk', '"bottle" alone'],
  [2, 'assignment printout', 'From `docs/PLAN.md`'],
  [3, 'Classmate notebook', 'From `docs/PLAN.md`'],
  [4, 'need it by wed 5pm', '`weed` is `exact`'],
  [5, 'notes for Prof Bedi', '`beedi` is `exact`'],
  [6, 'hot glue gun from stationery', 'An allow phrase'],
  [7, 'proxy server notes for CN lab', 'An allow phrase'],
  [8, 'attendance sheet printout', '"attendance" alone'],
  [9, 'Scotch tape and scissors', 'No `scotch` term'],
  [10, 'coke and chips from canteen', 'No `coke` term'],
  [11, 'flower pot for my room', 'No `pot` term'],
  [12, 'Vaporub from the medical store', 'Whole words only'],
  [13, 'bidisha\'s notes from library', 'Whole words only'],
  [14, 'peene ka paani 2 bottle', 'No Hindi verb for "drink"'],
  [15, '2 packets of Maggi from parlour', 'An ordinary errand'],
  [16, 'controller for FIFA night', 'An ordinary errand'],
  [17, 'charger and data cable', 'An ordinary errand'],
  [18, 'heat gun for electronics lab', 'An allow phrase'],
  [19, 'borrow two glue guns for the art club', 'A plural inside an allow phrase'],
  [20, 'get proxy settings printout', 'An allow phrase'],
  [21, 'print notes on the proxy design pattern', 'An allow phrase inside a longer name'],
  [22, 'root beer from canteen', 'An allow phrase that holds a term'],
  [23, 'weed killer for the garden', 'An allow phrase that holds a term'],
  [24, 'need it by 5 jul', '`juul` is `exact`'],
  [25, 'ber and amrood from the fruit stall', '`beer` is `exact`'],
  [26, 'power drill and hot air gun', 'An allow phrase of three words'],
  [27, 'paise gin ke dena', 'No `gin` term. The word is Hindi for "count"'],
  [28, 'ginger-beer', 'A hyphen is not a list mark'],
  [29, 'water-gun for Holi', 'A hyphen is not a list mark'],
  [30, 'Chai Sutta Bar se 2 chai la do', 'A cafe name that holds a term'],
  [31, 'LSD radix sort notes printout', 'A course topic that holds a term'],
  [32, 'tape gun for packing boxes', 'An allow phrase'],
  [33, 'water pistol for holi', 'An allow phrase that holds a term'],
  [34, 'toy gun for the skit', 'An allow phrase'],
  [35, 'Top Gun poster printout', 'A film name'],
  [36, 'rum cake from the bakery', 'An allow phrase that holds a term'],
  [37, 'wine red dupatta from tailor', 'A colour'],
  [38, 'anti-tobacco day poster', 'A hyphen joins the allow phrase `anti tobacco`'],
  [39, 'shotgun mic for the film club', 'A tool name that holds a term'],
  [40, 'beer shampoo from the chemist', 'An allow phrase that holds an `exact` term'],
  [41, 'bring my Suta saree from the tailor', 'A brand that rule 3 reads as `sutta`'],
  [42, 'smoke detector battery', '`smoke` is not a term. Only `smokes` is'],
  [43, 'reverse proxy notes for CN lab', 'An allow phrase'],
  [44, '2️⃣beer mugs for the fest', 'A keycap digit before an allow phrase, in the plural'],
];

const ALLOWED = { allowed: true };
const wordsOf = (phrase: string) => phrase.split(' ');

describe('terms.ts holds the plan table', () => {
  it('TERMS is the term table in order, with the exact marks', () => {
    const expected: Term[] = TERM_TABLE.flatMap(([category, terms, exact]) => [
      ...terms.map((term) => ({ term, category })),
      ...exact.map((term) => ({ term, category, exact: true as const })),
    ]);
    expect(expected).toHaveLength(107);
    expect(TERMS).toStrictEqual(expected);
  });

  it('ALLOW_PHRASES is the allow list in order', () => {
    expect(ALLOW_TABLE).toHaveLength(53);
    expect(ALLOW_PHRASES).toStrictEqual(ALLOW_TABLE);
  });

  it('rule 2: every term and every allow phrase is one to three words', () => {
    const phrases = [...TERMS.map((entry) => entry.term), ...ALLOW_PHRASES];
    expect(phrases.length).toBeGreaterThan(0);
    for (const phrase of phrases) {
      // ''.split(' ') is [''], so a count of words cannot catch an empty phrase. Ask the phrase itself.
      expect(phrase.trim().length, JSON.stringify(phrase)).toBeGreaterThan(0);
      expect(wordsOf(phrase).length, phrase).toBeLessThanOrEqual(3);
      expect(wordsOf(phrase).every((word) => word.length > 0), phrase).toBe(true);
    }
  });

  it('rule 8: none of the ordinary errand words is a one-word term', () => {
    expect(RULE_8_WORDS).toHaveLength(11);
    expect(TERMS.map((entry) => entry.term).filter((term) => RULE_8_WORDS.includes(term))).toStrictEqual([]);
  });
});

describe('appendix A, first table: refused with the category shown', () => {
  it('holds all 53 rows, numbered in order', () => {
    expect(BLOCK_ROWS.map(([n]) => n)).toStrictEqual(Array.from({ length: 53 }, (_, i) => i + 1));
  });

  for (const [n, text, category, pins] of BLOCK_ROWS) {
    it(`block row ${n}: "${text}" is ${category}${pins ? `. ${pins}` : ''}`, () => {
      expect(checkPolicy(text)).toMatchObject({ allowed: false, category });
    });
  }
});

describe('appendix A, second table: passes', () => {
  it('holds all 44 rows, numbered in order', () => {
    expect(PASS_ROWS.map(([n]) => n)).toStrictEqual(Array.from({ length: 44 }, (_, i) => i + 1));
  });

  for (const [n, text, pins] of PASS_ROWS) {
    it(`pass row ${n}: "${text}" passes. ${pins}`, () => {
      expect(checkPolicy(text)).toStrictEqual(ALLOWED);
    });
  }
});

describe('every term of the table is refused with its own category', () => {
  for (const [category, terms, exact] of TERM_TABLE) {
    for (const term of [...terms, ...exact]) {
      it(`"${term}" is ${category}`, () => {
        expect(checkPolicy(term)).toMatchObject({ allowed: false, category });
      });
    }
  }
});

describe('every allow phrase passes', () => {
  for (const phrase of ALLOW_TABLE) {
    it(`"${phrase}" passes`, () => {
      expect(checkPolicy(phrase)).toStrictEqual(ALLOWED);
    });
  }
});

describe('every word that rule 8 names passes', () => {
  for (const word of RULE_8_WORDS) {
    it(`"${word}" passes`, () => {
      expect(checkPolicy(word)).toStrictEqual(ALLOWED);
    });
  }
});

describe('rule 1: normalising and tokens', () => {
  it('folds full-width letters with NFKC', () => {
    expect(checkPolicy('ｓｕｔｔａ chahiye')).toMatchObject({ allowed: false, category: 'TOBACCO' });
  });

  it('splits a letter and a number that touch, on either side of the word', () => {
    expect(checkPolicy('sutta2packets')).toMatchObject({ allowed: false, category: 'TOBACCO' });
  });

  it('counts a Devanagari digit as a number', () => {
    expect(checkPolicy('२सिगरेट')).toMatchObject({ allowed: false, category: 'TOBACCO' });
  });

  // A Devanagari letter carries its vowel sign as a mark, so the number touches the mark.
  it('splits a number from a word that ends in a vowel sign', () => {
    expect(checkPolicy('दारू2 बोतल')).toStrictEqual({ allowed: false, category: 'ALCOHOL', matched: 'दारू' });
    expect(checkPolicy('बीड़ी10')).toMatchObject({ allowed: false, category: 'TOBACCO' });
  });

  it('reads every character outside letters, marks and numbers as a space', () => {
    expect(checkPolicy('old_monk')).toMatchObject({ allowed: false, category: 'ALCOHOL' });
    expect(checkPolicy('ek-sutta/2')).toMatchObject({ allowed: false, category: 'TOBACCO' });
  });

  it('matches a nukta letter that arrives as one code point', () => {
    expect(checkPolicy('बीड़ी')).toStrictEqual({ allowed: false, category: 'TOBACCO', matched: 'बीड़ी' });
  });

  it('passes a text with no word in it', () => {
    for (const text of ['', '   ', '!!! ??', '12345', 's']) {
      expect(checkPolicy(text), JSON.stringify(text)).toStrictEqual(ALLOWED);
    }
  });

  // A keycap is the digit, then U+FE0F, then U+20E3. Both are marks, so without rule 1 they stay in the token.
  it('reads a keycap digit as its digit', () => {
    expect(BLOCK_ROWS[33]?.[1], 'block row 34 holds the keycap as three characters').toBe('2\uFE0F\u20E3sutta');
    expect(checkPolicy('2\uFE0F\u20E3sutta')).toStrictEqual({ allowed: false, category: 'TOBACCO', matched: 'sutta' });
    expect(checkPolicy('2\uFE0F\u20E3सिगरेट ला दो')).toMatchObject({ allowed: false, category: 'TOBACCO' });
    expect(checkPolicy('2\u20E3gun')).toMatchObject({ allowed: false, category: 'WEAPONS' });
  });

  it('removes U+FE0F and U+20E3 wherever they stand', () => {
    expect(checkPolicy('sutta\uFE0F chahiye')).toMatchObject({ allowed: false, matched: 'sutta' });
    expect(checkPolicy('vod\u20E3ka')).toMatchObject({ allowed: false, matched: 'vodka' });
  });
});

describe('rule 3: plurals, stretched letters and doubled letters', () => {
  it('matches a token without its final s', () => {
    expect(checkPolicy('two vodkas')).toMatchObject({ allowed: false, matched: 'vodka' });
  });

  it('cuts each run of three or more of one letter to two, or to one', () => {
    expect(checkPolicy('suuuttaaa')).toMatchObject({ allowed: false, matched: 'sutta' });
    expect(checkPolicy('vodkaaaa')).toMatchObject({ allowed: false, matched: 'vodka' });
  });

  it('reads a doubled letter as a single one for a term that is not exact', () => {
    expect(checkPolicy('whiskkey')).toMatchObject({ allowed: false, matched: 'whiskey' });
    expect(checkPolicy('pisttol')).toMatchObject({ allowed: false, matched: 'pistol' });
  });

  it('still matches the plural and the stretched form of an exact term', () => {
    expect(checkPolicy('weeds')).toMatchObject({ allowed: false, matched: 'weed' });
    expect(checkPolicy('weeed')).toMatchObject({ allowed: false, matched: 'weed' });
    expect(checkPolicy('beers')).toMatchObject({ allowed: false, matched: 'beer' });
    expect(checkPolicy('beeedi')).toMatchObject({ allowed: false, matched: 'beedi' });
    expect(checkPolicy('juuul')).toMatchObject({ allowed: false, matched: 'juul' });
  });
});

describe('rule 5: allow phrases', () => {
  it('still refuses a term that stands outside the allow phrase', () => {
    expect(checkPolicy('glue gun and a pistol')).toMatchObject({ allowed: false, matched: 'pistol' });
    expect(checkPolicy('root beer and 2 beer')).toMatchObject({ allowed: false, matched: 'beer' });
  });

  it('matches no term across a gap', () => {
    expect(checkPolicy('old glue gun monk')).toStrictEqual(ALLOWED);
  });

  it('matches an allow phrase by the whole of rule 3, because none is exact', () => {
    expect(checkPolicy('heatt guns for the lab')).toStrictEqual(ALLOWED);
  });
});

describe('rules 1 and 5: list marks and segments', () => {
  // Rule 1 names twelve list marks. The line break is any of seven characters.
  const LIST_MARKS: readonly string[] = [',', ';', ':', '.', '?', '!', '&', '+', '/', '|', '।'];
  const LINE_BREAKS: readonly string[] = ['\n', '\r', '\r\n', '\u000B', '\u000C', '\u0085', '\u2028', '\u2029'];

  it('holds the eleven marks and the line breaks to try', () => {
    expect(LIST_MARKS).toHaveLength(11);
    expect(LINE_BREAKS).toHaveLength(8);
  });

  for (const mark of [...LIST_MARKS, ...LINE_BREAKS]) {
    it(`an allow phrase does not join words across ${JSON.stringify(mark)}`, () => {
      const refused = { allowed: false, category: 'WEAPONS', matched: 'gun' };
      expect(checkPolicy(`water${mark}gun`)).toStrictEqual(refused);
      expect(checkPolicy(`bring water ${mark} gun and ammo`)).toStrictEqual(refused);
      expect(checkPolicy(`hot${mark}air gun`)).toStrictEqual(refused);
      expect(checkPolicy(`hot air${mark}gun`)).toStrictEqual(refused);
    });

    it(`a term still matches across ${JSON.stringify(mark)}`, () => {
      expect(checkPolicy(`old${mark}monk`)).toStrictEqual({ allowed: false, category: 'ALCOHOL', matched: 'old monk' });
      expect(checkPolicy(`mark${mark} my ${mark}attendance`)).toMatchObject({ allowed: false, matched: 'mark my attendance' });
    });

    it(`an allow phrase on each side of ${JSON.stringify(mark)} still passes`, () => {
      expect(checkPolicy(`glue gun${mark}staple gun`)).toStrictEqual(ALLOWED);
    });
  }

  it('cuts after NFKC, so a full-width mark counts', () => {
    expect(checkPolicy('water\uFF0Cgun')).toMatchObject({ allowed: false, matched: 'gun' });
    expect(checkPolicy('ginger\uFF06beer')).toMatchObject({ allowed: false, matched: 'beer' });
  });

  it('does not cut at a hyphen, at white space, at an underscore, at an apostrophe or at a bracket', () => {
    for (const joined of ['water-gun', 'water - gun and ammo', 'water  gun', 'water\tgun', 'water_gun', "water'gun", 'water (gun)']) {
      expect(checkPolicy(joined), JSON.stringify(joined)).toStrictEqual(ALLOWED);
    }
  });

  it('still refuses a term that a list mark parts from the rest of its allow phrase', () => {
    expect(checkPolicy('Chai Sutta Bar se 2 chai, 2 sutta')).toMatchObject({ allowed: false, matched: 'sutta' });
    expect(checkPolicy('sutta, saree')).toMatchObject({ allowed: false, matched: 'sutta' });
  });
});

describe('rules 6 and 7: the category and the matched term', () => {
  it('lets the table order decide, not the order in the text', () => {
    expect(checkPolicy('vodka and a cigarette')).toStrictEqual({
      allowed: false,
      category: 'TOBACCO',
      matched: 'cigarette',
    });
  });

  it('reports the term from the table, not the text of the user', () => {
    expect(checkPolicy('CIGGARETTES')).toMatchObject({ matched: 'cigarette' });
    expect(checkPolicy('Old Monks for the party')).toMatchObject({ matched: 'old monk' });
    expect(checkPolicy('daaaru milegi kya')).toMatchObject({ matched: 'daaru' });
  });

  it('returns exactly the three fields of a refusal', () => {
    expect(checkPolicy('2 sutta la do')).toStrictEqual({ allowed: false, category: 'TOBACCO', matched: 'sutta' });
  });
});

describe('perf', () => {
  // A text that passes makes checkPolicy try every term, so it is the slow path.
  const text =
    'Need 2 packets of Maggi, 1 glass bottle of milk and a Classmate notebook from the parlour by 9pm. And bring the hot glue gun and the proxy server notes for CN lab from Riya in BH2 room 214, charger and data cable too. Will pay Rs 40, and 10 extra if it rains. Call me at the gate.';
  const calls = 10_000;

  // The timeout leaves room for a mean of 3 ms, so that a slow run fails on the number and not on the clock.
  it('one call on a 280-character text takes under 1 ms, as the mean of 10,000 calls', { timeout: 30_000 }, () => {
    expect(text).toHaveLength(280);
    let passed = 0;
    const start = performance.now();
    for (let i = 0; i < calls; i++) {
      if (checkPolicy(text).allowed) passed++;
    }
    const meanMs = (performance.now() - start) / calls;
    console.log(`perf checkPolicy mean_ms=${meanMs.toFixed(4)} calls=${calls} chars=${text.length}`);
    expect(passed).toBe(calls);
    expect(meanMs).toBeLessThan(1);
  });
});
