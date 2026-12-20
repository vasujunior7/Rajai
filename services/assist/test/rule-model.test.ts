import { JobDraft } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { RuleModel } from '../src/rule-model';

/** The `now` of appendix B, which is 20:30 in Asia/Kolkata on 19 December. */
const NOW = new Date('2026-12-19T15:00:00.000Z');
/** A wall-clock time in India, as the ISO string a draft carries. */
const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

const model = new RuleModel();
const draft = (text: string, now: Date = NOW) => model.draft(text, now);

type Row = [num: number, text: string, expected: JobDraft, blocked: string];
type Case = [text: string, expected: JobDraft];

/** One test for each case: the text gives exactly the draft, with no other key. */
function cases(list: Case[], now: Date = NOW) {
  for (const [text, expected] of list) {
    it(`reads ${JSON.stringify(text)} as ${JSON.stringify(expected)}`, async () => {
      expect(await draft(text, now)).toStrictEqual(expected);
    });
  }
}

// Appendix B of docs/P1-PLAN.md, row for row. One row a line, written as the plan writes it, so that
// a script can compare the two tables as text.
// prettier-ignore
const APPENDIX_B: Row[] = [
  [1, 'milk from the parlour to BH-3 by 9 for 20', { kind: 'FETCH', title: 'Milk', pickup: 'Parlour', dropArea: 'BH-3', listedPrice: 20, deadline: '2026-12-19T15:30:00.000Z' }, 'no'],
  [2, '2 packets of maggi from canteen to GH-1 for 30 by 10pm', { kind: 'FETCH', title: '2 packets of maggi', pickup: 'Canteen', dropArea: 'GH-1', listedPrice: 30, deadline: '2026-12-19T16:30:00.000Z' }, 'no'],
  [3, 'printout of lab report from xerox shop to BH-2 in 45 min ₹15', { kind: 'FETCH', title: 'Printout of lab report', pickup: 'Xerox shop', dropArea: 'BH-2', listedPrice: 15, deadline: '2026-12-19T15:45:00.000Z' }, 'no'],
  [4, 'borrow a game controller to BH-3 by 21:30', { kind: 'BORROW', title: 'Borrow a game controller', dropArea: 'BH-3', deadline: '2026-12-19T16:00:00.000Z' }, 'no'],
  [5, 'tea for 2 people from canteen to BH-1', { kind: 'FETCH', title: 'Tea for 2 people', pickup: 'Canteen', dropArea: 'BH-1' }, 'no'],
  [6, 'charger', { title: 'Charger' }, 'no'],
  [7, 'need someone to print 10 pages by 9', { title: 'Need someone to print 10 pages', deadline: '2026-12-19T15:30:00.000Z' }, 'no'],
  [8, 'milk for 600', { title: 'Milk' }, 'no'],
  [9, 'samosa from mess by 8:35pm for 20', { kind: 'FETCH', title: 'Samosa', pickup: 'Mess', listedPrice: 20 }, 'no'],
  [10, 'MILK   from  THE PARLOUR  for rs 20', { kind: 'FETCH', title: 'MILK', pickup: 'PARLOUR', listedPrice: 20 }, 'no'],
  [11, 'parlour se doodh la do BH-3 mein 20 rupees', { title: 'Parlour se doodh la do BH-3 mein', listedPrice: 20 }, 'no'],
  [12, '2 ganja from thadi to BH-3 for 20', { kind: 'FETCH', title: '2 ganja', pickup: 'Thadi', dropArea: 'BH-3', listedPrice: 20 }, 'DRUGS: ganja'],
  [13, 'tea for 2 from canteen to BH-1', { kind: 'FETCH', title: 'Tea for 2', pickup: 'Canteen', dropArea: 'BH-1' }, 'no'],
  [14, 'notes to bh-3 before 9:30', { title: 'Notes', dropArea: 'BH-3', deadline: '2026-12-19T16:00:00.000Z' }, 'no'],
  [15, 'charger from BH-1 in 2 hours', { kind: 'FETCH', title: 'Charger', pickup: 'BH-1', deadline: '2026-12-19T17:00:00.000Z' }, 'no'],
  [16, 'milk by 8am', { title: 'Milk', deadline: '2026-12-20T02:30:00.000Z' }, 'no'],
  [17, 'tea for 6 from canteen to BH-1 for 40', { kind: 'FETCH', title: 'Tea', pickup: 'Canteen', dropArea: 'BH-1' }, 'no'],
  [18, 'milk by 9 am tomorrow', { title: 'Milk', deadline: '2026-12-20T03:30:00.000Z' }, 'no'],
  [19, 'milk for 20 by 8pm today', { title: 'Milk', listedPrice: 20 }, 'no'],
  [20, 'get milk from booth ₹60 plus ₹20 for delivery', { kind: 'FETCH', title: 'Get milk', pickup: 'Booth' }, 'no'],
  [21, 'milk from canteen to room 214 for 20', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen', listedPrice: 20 }, 'no'],
  [22, 'milk from mess to BH-3, by 9 for 20', { kind: 'FETCH', title: 'Milk', pickup: 'Mess', dropArea: 'BH-3', listedPrice: 20, deadline: '2026-12-19T15:30:00.000Z' }, 'no'],
  [23, 'tea for 6 from canteen ₹40', { kind: 'FETCH', title: 'Tea', pickup: 'Canteen', listedPrice: 40 }, 'no'],
  [24, 'milk by 9 tomorrow', { title: 'Milk' }, 'no'],
  [25, 'notes from library by 9 by 10pm', { kind: 'FETCH', title: 'Notes', pickup: 'Library' }, 'no'],
  [26, 'milk by 9 in the morning', { title: 'Milk' }, 'no'],
  [27, 'milk for 20 by 9 please', { title: 'Milk', listedPrice: 20 }, 'no'],
  [28, 'maggi from canteen Rs.30', { kind: 'FETCH', title: 'Maggi', pickup: 'Canteen', listedPrice: 30 }, 'no'],
  [29, 'milk from canteen to room214 for 20', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen', listedPrice: 20 }, 'no'],
  [30, 'milk to room 214 for 20', { title: 'Milk', listedPrice: 20 }, 'no'],
  [31, 'milk from room 214 to BH-3', { title: 'Milk', dropArea: 'BH-3' }, 'no'],
  [32, 'bring charger to my rm-12 by 9', { title: 'Bring charger', deadline: '2026-12-19T15:30:00.000Z' }, 'no'],
  [33, 'milk from the, canteen', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen' }, 'no'],
];

describe('RuleModel, appendix B', () => {
  it('holds the 33 rows of the plan, numbered from 1', () => {
    expect(APPENDIX_B.map(([num]) => num)).toStrictEqual(Array.from({ length: 33 }, (_, i) => i + 1));
  });

  for (const [num, text, expected] of APPENDIX_B) {
    it(`row ${num}: ${JSON.stringify(text)}`, async () => {
      expect(await draft(text)).toStrictEqual(expected);
    });

    it(`row ${num}: the expected draft passes the contract's JobDraft schema`, () => {
      // The schema drops a key it does not know, so an equal result also shows that no key is unknown.
      expect(JobDraft.parse(expected)).toStrictEqual(expected);
    });
  }
});

describe('rule 1, words', () => {
  cases([
    // The match form finds `from` and `to`. The output keeps the letters as typed.
    ['Milk, FROM Canteen! TO bh-3?', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen', dropArea: 'BH-3' }],
    ['milk\tfrom\n  canteen', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen' }],
    // Only punctuation at the end of a word is cut.
    ['milk from c.c.d, to BH-3', { kind: 'FETCH', title: 'Milk', pickup: 'C.c.d', dropArea: 'BH-3' }],
    // A word of punctuation alone leaves nothing at the end of a title or a pickup, not even a space.
    ['milk? !! from canteen ,', { kind: 'FETCH', title: 'Milk', pickup: 'Canteen' }],
  ]);
});

describe('rule 2, markers', () => {
  cases([
    // The reading goes on after the last word of `rs 20`, so `20 rs` is not read as a second price.
    ['milk rs 20 rs', { title: 'Milk', listedPrice: 20 }],
    // A price above 500 and a time 5 minutes ahead lose their value and stay markers.
    ['milk for 600 from mess', { kind: 'FETCH', title: 'Milk', pickup: 'Mess' }],
    ['milk by 8:35pm from mess', { kind: 'FETCH', title: 'Milk', pickup: 'Mess' }],
  ]);
});

describe('rule 3, price', () => {
  const forms = ['rs20', 'rs.20', '₹20', '20rs', '20₹', 'rs 20', '₹ 20', '20 rs', '20 rupees'];
  cases(forms.map((form): Case => [`milk ${form}`, { title: 'Milk', listedPrice: 20 }]));
  cases(forms.map((form): Case => [`milk for ${form}`, { title: 'Milk', listedPrice: 20 }]));

  cases([
    ['milk Rs. 20.', { title: 'Milk', listedPrice: 20 }],
    // A plain price needs 5 or more.
    ['milk for 5', { title: 'Milk', listedPrice: 5 }],
    ['milk for 4', { title: 'Milk for 4' }],
    // A plain price needs the end of the text or a marker after it.
    ['milk for 20 please', { title: 'Milk for 20 please' }],
    ['milk for 20.5', { title: 'Milk for 20.5' }],
    // The limit of 500.
    ['milk ₹500', { title: 'Milk', listedPrice: 500 }],
    ['milk ₹501', { title: 'Milk' }],
    // The one explicit price is the price, also when it is over the limit. The plain one does not step in.
    ['milk ₹600 for 20', { title: 'Milk' }],
    ['milk for 20 for 30', { title: 'Milk' }],
  ]);
});

describe('rule 4, deadline', () => {
  const in30min = ist('2026-12-19', '21:00');
  const in2hours = ist('2026-12-19', '22:30');
  cases(['min', 'mins', 'minutes'].map((unit): Case => [`milk in 30 ${unit}`, { title: 'Milk', deadline: in30min }]));
  cases(['hr', 'hrs', 'hour', 'hours'].map((unit): Case => [`milk in 2 ${unit}`, { title: 'Milk', deadline: in2hours }]));

  cases([
    // The floor of 10 minutes and the limit of 24 hours.
    ['milk in 10 min', { title: 'Milk', deadline: ist('2026-12-19', '20:40') }],
    ['milk in 9 min', { title: 'Milk' }],
    ['milk by 8:40pm', { title: 'Milk', deadline: ist('2026-12-19', '20:40') }],
    ['milk by 8:39pm', { title: 'Milk' }],
    ['milk in 24 hours', { title: 'Milk', deadline: ist('2026-12-20', '20:30') }],
    ['milk in 25 hours', { title: 'Milk' }],
    // A time of two moments a day: the next one.
    ['milk by 8', { title: 'Milk', deadline: ist('2026-12-20', '08:00') }],
    ['milk by 12', { title: 'Milk', deadline: ist('2026-12-20', '00:00') }],
    // A time of one moment a day: `am` or `pm`, an hour of 0, an hour of 13 to 23.
    ['milk by 12am', { title: 'Milk', deadline: ist('2026-12-20', '00:00') }],
    ['milk by 12pm', { title: 'Milk', deadline: ist('2026-12-20', '12:00') }],
    ['milk by 0:15', { title: 'Milk', deadline: ist('2026-12-20', '00:15') }],
    ['milk by 13:00', { title: 'Milk', deadline: ist('2026-12-20', '13:00') }],
    // `today` drops a deadline whose next moment is on another date.
    ['milk by 9 today', { title: 'Milk', deadline: ist('2026-12-19', '21:00') }],
    ['milk by 11pm today', { title: 'Milk', deadline: ist('2026-12-19', '23:00') }],
    ['milk by 8 today', { title: 'Milk' }],
    // `tomorrow` takes a time of one moment on the next calendar day.
    ['milk by 9am tomorrow', { title: 'Milk', deadline: ist('2026-12-20', '09:00') }],
    ['milk by 8:30pm tomorrow', { title: 'Milk', deadline: ist('2026-12-20', '20:30') }],
    ['milk by 9pm tomorrow', { title: 'Milk' }],
    // A time counts only when nothing unread follows it. The words stay a marker.
    ['milk by 9pm sharp', { title: 'Milk' }],
    ['milk by 9 pm today please', { title: 'Milk' }],
    // Not a time, so not a marker.
    ['milk by 25', { title: 'Milk by 25' }],
    ['milk by 9:75', { title: 'Milk by 9:75' }],
    ['milk by 13pm', { title: 'Milk by 13pm' }],
    ['milk in 2 days', { title: 'Milk in 2 days' }],
  ]);

  describe('at 00:30 in India, when the date in UTC is still the day before', () => {
    cases(
      [
        ['milk by 9am today', { title: 'Milk', deadline: ist('2026-12-20', '09:00') }],
        ['milk by 9am tomorrow', { title: 'Milk' }],
      ],
      new Date(ist('2026-12-20', '00:30')),
    );
  });

  describe('at 23:59 in India', () => {
    cases(
      [
        ['milk by 0:30', { title: 'Milk', deadline: ist('2026-12-20', '00:30') }],
        ['milk by 0:30 today', { title: 'Milk' }],
      ],
      new Date(ist('2026-12-19', '23:59')),
    );
  });
});

describe('rule 5, pickup', () => {
  cases([
    // `from` needs a word after it.
    ['milk from', { title: 'Milk from' }],
    // The lengths of 2 and 60.
    ['milk from a', { title: 'Milk' }],
    ['milk from ab', { kind: 'FETCH', title: 'Milk', pickup: 'Ab' }],
    [`milk from ${'x'.repeat(60)}`, { kind: 'FETCH', title: 'Milk', pickup: `X${'x'.repeat(59)}` }],
    [`milk from ${'x'.repeat(61)}`, { title: 'Milk' }],
    // A `to` that is no drop area still ends the pickup.
    ['milk from the xerox shop near gate 2 to my friend', { kind: 'FETCH', title: 'Milk', pickup: 'Xerox shop near gate 2' }],
    ['milk from the', { title: 'Milk' }],
  ]);
});

describe('rule 6, drop area', () => {
  cases([
    ['milk to bh3', { title: 'Milk', dropArea: 'BH3' }],
    ['milk to g-12b', { title: 'Milk', dropArea: 'G-12B' }],
    ['milk to abcd-123x', { title: 'Milk', dropArea: 'ABCD-123X' }],
    // Five letters, four digits and plain words are ordinary text.
    ['milk to abcde-1', { title: 'Milk to abcde-1' }],
    ['milk to BH-1234', { title: 'Milk to BH-1234' }],
    ['milk to my friend', { title: 'Milk to my friend' }],
    ['give it to', { title: 'Give it to' }],
    // `rs50` has the shape of a hostel code. After `to` it is still a price.
    ['milk up to rs50', { title: 'Milk up to', listedPrice: 50 }],
    ['milk to BH-3 up to rs50', { title: 'Milk', dropArea: 'BH-3', listedPrice: 50 }],
  ]);
});

describe('rule 7, one marker per field', () => {
  cases([
    ['milk from mess from canteen', { title: 'Milk' }],
    ['milk to BH-1 to BH-2', { title: 'Milk' }],
    ['milk in 2 hours by 10pm', { title: 'Milk' }],
    // A marker that lost its value still counts as one of the two.
    ['milk by 8:35pm by 10pm', { title: 'Milk' }],
  ]);
});

describe('rule 8, title', () => {
  cases([
    ['get   milk!!', { title: 'Get milk' }],
    // The length of 3.
    ['ab from mess', { kind: 'FETCH', pickup: 'Mess' }],
    ['abc from mess', { kind: 'FETCH', title: 'Abc', pickup: 'Mess' }],
    ['from mess', { kind: 'FETCH', pickup: 'Mess' }],
    // The first 80 characters. A space at the cut is not kept.
    ['a'.repeat(100), { title: `A${'a'.repeat(79)}` }],
    [`${'a'.repeat(79)} bcd`, { title: `A${'a'.repeat(78)}` }],
  ]);
});

describe('rule 9, kind', () => {
  cases([
    ['lend me a charger', { kind: 'BORROW', title: 'Lend me a charger' }],
    ['calculator udhaar chahiye', { kind: 'BORROW', title: 'Calculator udhaar chahiye' }],
    // BORROW comes before FETCH.
    ['Borrow, a charger from BH-1', { kind: 'BORROW', title: 'Borrow, a charger', pickup: 'BH-1' }],
    // The whole word, not a part of one.
    ['borrowed charger from mess', { kind: 'FETCH', title: 'Borrowed charger', pickup: 'Mess' }],
  ]);
});

describe('rule 10, rooms', () => {
  // Each text holds one room number, and the number is in no other word.
  const rooms: Array<[text: string, room: string, expected: JobDraft]> = [
    // `room` or `rm`, then a word that starts with a digit.
    ['milk to room 214', '214', { title: 'Milk' }],
    ['milk to rm 47b', '47', { title: 'Milk' }],
    ['milk to Room 214.', '214', { title: 'Milk' }],
    // One word.
    ['milk to room214', '214', { title: 'Milk' }],
    ['milk to rm-47', '47', { title: 'Milk' }],
    ['milk to ROOM-214!', '214', { title: 'Milk' }],
    // The title loses `to`, `in`, `at`, `my` and `near` from its end, one at a time.
    ['bring charger near my room 47', '47', { title: 'Bring charger' }],
    ['charger in room 47 by 9', '47', { title: 'Charger', deadline: ist('2026-12-19', '21:00') }],
    ['milk at room 214', '214', { title: 'Milk' }],
    // No other word leaves the title.
    ['milk for room 214', '214', { title: 'Milk for' }],
    ['room 214 needs milk for 20', '214', { listedPrice: 20 }],
    // A pickup that holds a room is dropped whole, and `kind` goes with it.
    ['milk from canteen near room 214', '214', { title: 'Milk' }],
    ['milk from room214 to BH-3', '214', { title: 'Milk', dropArea: 'BH-3' }],
    ['milk from the room 318 for 20', '318', { title: 'Milk', listedPrice: 20 }],
    // Not in the plan's rule 10: a room as people write it here, with `no`, `number` or a mark.
    ['milk to room no 214', '214', { title: 'Milk' }],
    ['milk to room no. 214', '214', { title: 'Milk' }],
    ['milk to room no.214', '214', { title: 'Milk' }],
    ['milk to Room No-214', '214', { title: 'Milk' }],
    ['milk to room number 214', '214', { title: 'Milk' }],
    ['milk to rm num 47', '47', { title: 'Milk' }],
    ['milk to room #214', '214', { title: 'Milk' }],
    ['milk from room no 214 for 20', '214', { title: 'Milk', listedPrice: 20 }],
    ['milk to room: 214', '214', { title: 'Milk' }],
    ['milk to my room (214)', '214', { title: 'Milk' }],
    ['milk to room.214', '214', { title: 'Milk' }],
    ['milk to Room No.-214', '214', { title: 'Milk' }],
    ['milk to room-no-214', '214', { title: 'Milk' }],
    ['milk from mess (room 214) for 20', '214', { title: 'Milk', listedPrice: 20 }],
    // Not in the plan: the number of a room starts no price, so the price is the 20 and never the room.
    ['milk to room 214 rs 20', '214', { title: 'Milk', listedPrice: 20 }],
    ['milk to room no 214 rupees 20', '214', { title: 'Milk' }],
    ['milk to rm 214rs', '214', { title: 'Milk' }],
  ];

  for (const [text, room, expected] of rooms) {
    it(`keeps ${room} out of every field of ${JSON.stringify(text)}`, async () => {
      const got = await draft(text);
      expect(got).toStrictEqual(expected);
      for (const value of Object.values(got)) expect(String(value)).not.toContain(room);
    });
  }

  cases([
    // `room` with no number after it is an ordinary word.
    ['book a room for meeting', { title: 'Book a room for meeting' }],
    ['milk from common room', { kind: 'FETCH', title: 'Milk', pickup: 'Common room' }],
    ['roommate needed', { title: 'Roommate needed' }],
    ['roommate for 2 months', { title: 'Roommate for 2 months' }],
    // A price after `room` is a price, not the number of the room.
    ['tea to common room ₹20', { title: 'Tea to common room', listedPrice: 20 }],
    ['tea to common room for rs 20', { title: 'Tea to common room', listedPrice: 20 }],
    // A marker ended this title, not a room, so `in` stays.
    ['come in by 9', { title: 'Come in', deadline: ist('2026-12-19', '21:00') }],
  ]);
});
