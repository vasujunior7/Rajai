import { ParseResponse, type JobDraft } from '@oddjobs/contracts';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler, HttpError } from '../src/http';
import { buildRoutes, handler } from '../src/index';
import { parseRoute } from '../src/parse';
import { RuleModel, type ModelPort } from '../src/rule-model';
import type { WeatherDeps } from '../src/weather';

const EMAIL = 'asha@example.org';
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.test-payload.test-signature';
const ID_CLAIMS = { sub: 'user-1', email: EMAIL, name: 'Asha', token_use: 'id' };
/** The `now` of appendix B, which is 20:30 in Asia/Kolkata on 19 December. */
const NOW = new Date('2026-12-19T15:00:00.000Z');
const HOUR = 60 * 60_000;

type Row = [num: number, text: string, expected: JobDraft, blocked: string];

// Appendix B of docs/P1-PLAN.md, row for row. One row a line, written as the plan writes it, so that
// a script can compare the two tables as text. test/rule-model.test.ts holds the same rows.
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

/** A row of appendix B by its number. */
function row(num: number): { text: string; expected: JobDraft } {
  const found = APPENDIX_B.find(([n]) => n === num);
  if (!found) throw new Error(`test setup: appendix B has no row ${num}`);
  return { text: found[1], expected: found[2] };
}

/** The parse request as API Gateway sends it after the JWT authorizer passes. `body` is the raw body. */
function apiEvent(body: string | undefined, claims: Record<string, string> = ID_CLAIMS, isBase64Encoded = false) {
  return {
    version: '2.0',
    routeKey: 'POST /v1/assist/{proxy+}',
    rawPath: '/v1/assist/parse',
    rawQueryString: '',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    // API Gateway leaves the key out when the request has no body.
    ...(body === undefined ? {} : { body }),
    isBase64Encoded,
    requestContext: {
      requestId: 'req-123',
      http: { method: 'POST', path: '/v1/assist/parse' },
      authorizer: { jwt: { claims, scopes: [] } },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

type Answer = {
  draft?: JobDraft;
  blocked?: { category: string; matched: string };
  error?: { code: string; message: string; requestId: string; fields?: Record<string, string> };
};
type Handle = (event: APIGatewayProxyEventV2WithJWTAuthorizer) => ReturnType<typeof handler>;

/** Sends a raw body to the parse route of the deployed handler, or of a handler the test built. */
async function post(body: string | undefined, handle: Handle = handler) {
  const res = await handle(apiEvent(body));
  return { status: res.statusCode, body: JSON.parse(res.body ?? 'null') as Answer };
}
const postText = (text: string) => post(JSON.stringify({ text }));

/** The route table with a model of the test's own. The parse route calls no weather port. */
function handlerWith(model: ModelPort): Handle {
  const weather: WeatherDeps = {
    weather: { current: async () => Promise.reject(new Error('test setup: the weather port is not used')) },
    cache: { get: async () => undefined, put: async () => {} },
    cacheTimeoutMs: 1000,
  };
  return createHandler(buildRoutes({ ...weather, model }));
}

let written: string[];

beforeEach(() => {
  written = [];
  vi.stubEnv('STAGE', 'test');
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void written.push(String(line)));
  // The route reads the clock itself, so the clock stands at the appendix's `now`.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /v1/assist/parse, the request cases', () => {
  it('answers 400 VALIDATION_FAILED with fields.text to an empty text', async () => {
    const res = await post('{ "text": "" }');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', requestId: 'req-123', fields: { text: 'Required' } });
  });

  it('answers 400 with fields.text to a text of 281 characters, and 200 to one of 280', async () => {
    const tooLong = await postText('a'.repeat(281));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { text: 'Must be 280 characters or fewer' } });

    const longest = await postText('a'.repeat(280));
    expect(longest.status).toBe(200);
  });

  const noText: Array<[name: string, body: string]> = [
    ['a body with no text key', '{}'],
    ['a body with another key', '{ "note": "milk" }'],
    ['a text of spaces', '{ "text": "   " }'],
    ['a text that is a number', '{ "text": 20 }'],
    ['a JSON string', '"milk for 20"'],
    ['a JSON null', 'null'],
    ['a JSON list', '["milk"]'],
  ];
  for (const [name, body] of noText) {
    it(`answers 400 VALIDATION_FAILED with fields.text to ${name}`, async () => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', fields: { text: 'Required' } });
    });
  }

  const notJson: Array<[name: string, body: string | undefined]> = [
    ['a sentence', 'milk from the parlour for 20'],
    ['JSON that stops early', '{ "text": "milk'],
    ['an empty body', ''],
    ['no body', undefined],
  ];
  for (const [name, body] of notJson) {
    it(`answers 400 VALIDATION_FAILED to a body that is not JSON: ${name}`, async () => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', requestId: 'req-123' });
      expect(res.body.draft).toBeUndefined();
    });
  }

  it('answers 200 to 120 letters with no space, and the title is the first 80 characters', async () => {
    const letters = 'Abcdefghij'.repeat(12);
    const res = await postText(letters);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ draft: { title: letters.slice(0, 80) } });
  });

  it('answers 200 with the draft and blocked to appendix B row 12', async () => {
    const res = await postText(row(12).text);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ draft: row(12).expected, blocked: { category: 'DRUGS', matched: 'ganja' } });
  });

  it('answers 200 with the draft and no blocked key to appendix B row 1', async () => {
    const res = await postText(row(1).text);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ draft: row(1).expected });
    expect('blocked' in res.body).toBe(false);
  });

  it('fills the post form from the sentence of the plan', async () => {
    const res = await postText('milk from the parlour to BH-3 in 2 hours for 20');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      draft: {
        kind: 'FETCH',
        title: 'Milk',
        pickup: 'Parlour',
        dropArea: 'BH-3',
        listedPrice: 20,
        deadline: new Date(NOW.getTime() + 2 * HOUR).toISOString(),
      },
    });
  });

  it('answers with no field that holds the room number', async () => {
    const res = await post('{ "text": "milk to room 214 for 20" }');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ draft: { title: 'Milk', listedPrice: 20 } });
  });

  it('reads a body that API Gateway sends as base64', async () => {
    const body = Buffer.from(JSON.stringify({ text: row(1).text }), 'utf8').toString('base64');
    const res = await handler(apiEvent(body, ID_CLAIMS, true));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? 'null')).toStrictEqual({ draft: row(1).expected });
  });

  it('answers 401 to an access token, and the model is not called', async () => {
    const model = { adapter: 'test', draft: vi.fn(async () => ({})) } satisfies ModelPort;
    const res = await handlerWith(model)(apiEvent(JSON.stringify({ text: 'milk' }), { ...ID_CLAIMS, token_use: 'access' }));
    expect(res.statusCode).toBe(401);
    expect(model.draft).not.toHaveBeenCalled();
  });
});

describe('parseRoute, appendix B', () => {
  it('holds the 33 rows of the plan, numbered from 1', () => {
    expect(APPENDIX_B.map(([num]) => num)).toStrictEqual(Array.from({ length: 33 }, (_, i) => i + 1));
  });

  for (const [num, text, expected, blocked] of APPENDIX_B) {
    it(`row ${num}: ${JSON.stringify(text)} is blocked: ${blocked}`, async () => {
      const answer = await parseRoute({ model: new RuleModel() }, { text }, NOW);

      expect(answer.draft).toStrictEqual(expected);
      if (blocked === 'no') {
        expect('blocked' in answer).toBe(false);
      } else {
        const [category, matched] = blocked.split(': ');
        expect(answer.blocked).toStrictEqual({ category, matched });
      }
      expect(ParseResponse.safeParse(answer).success).toBe(true);
    });
  }
});

describe('parseRoute with a model of the test', () => {
  it('gives the model the text without the spaces around it, and the clock', async () => {
    const model = { adapter: 'test', draft: vi.fn(async () => ({ title: 'From the model' })) } satisfies ModelPort;
    const now = new Date('2026-12-20T08:00:00.000Z');

    const answer = await parseRoute({ model }, { text: '  milk for 20  ' }, now);

    expect(model.draft).toHaveBeenCalledExactlyOnceWith('milk for 20', now);
    expect(answer).toStrictEqual({ draft: { title: 'From the model' } });
  });

  it('refuses a bad body with HttpError 400 before the model is called', async () => {
    const model = { adapter: 'test', draft: vi.fn(async () => ({})) } satisfies ModelPort;

    const refused = parseRoute({ model }, { text: '' }, NOW);

    await expect(refused).rejects.toBeInstanceOf(HttpError);
    await expect(refused).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED', extra: { fields: { text: 'Required' } } });
    expect(model.draft).not.toHaveBeenCalled();
  });

  it('answers 500 INTERNAL when the model throws', async () => {
    const model: ModelPort = { adapter: 'test', draft: async () => Promise.reject(new Error('the model is down')) };

    const res = await post(JSON.stringify({ text: 'milk' }), handlerWith(model));

    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL', requestId: 'req-123' });
  });
});

/** The JSON lines the request wrote, parsed. */
const lines = () => written.map((line) => JSON.parse(line) as Record<string, unknown>);
const linesOf = (event: string) => lines().filter((line) => line.event === event);

/** The words of a text in lower case, and the parts of a word such as `BH-3`. */
const wordsOf = (text: string) => [
  ...new Set(
    text
      .toLowerCase()
      .split(/\s+/)
      .flatMap((word) => [word, ...word.split(/[^a-z0-9]+/)])
      .filter((word) => word !== ''),
  ),
];
/** Every word of the logged lines, keys and values alike, split at whatever is not a letter or a digit. */
const loggedWords = () => new Set(written.join('\n').toLowerCase().split(/[^a-z0-9]+/));

// The clock stands still in this file, so every `ms` is 0 and no logged number can equal a number of a text by chance.
describe('what the parse route logs', () => {
  it('logs assist.model_call with the adapter, ms, the outcome and the request id', async () => {
    await postText(row(1).text);

    expect(linesOf('assist.model_call')).toStrictEqual([
      { event: 'assist.model_call', adapter: 'rule', ms: 0, outcome: 'ok', requestId: 'req-123', stage: 'test' },
    ]);
    expect(linesOf('policy.blocked')).toHaveLength(0);
  });

  it('logs policy.blocked with the category and the request id for a refused text', async () => {
    await postText(row(12).text);

    expect(linesOf('policy.blocked')).toStrictEqual([{ event: 'policy.blocked', category: 'DRUGS', requestId: 'req-123', stage: 'test' }]);
    expect(linesOf('assist.model_call')).toHaveLength(1);
  });

  it('logs the outcome error with the name of the error when the model throws, and never its message', async () => {
    const model: ModelPort = { adapter: 'test', draft: async () => Promise.reject(new TypeError('cannot read thadi')) };

    const res = await post(JSON.stringify({ text: row(12).text }), handlerWith(model));

    expect(res.status).toBe(500);
    expect(linesOf('assist.model_call')).toStrictEqual([
      { event: 'assist.model_call', adapter: 'test', ms: 0, outcome: 'error', errorName: 'TypeError', requestId: 'req-123', stage: 'test' },
    ]);
    // The policy check comes after the model, so a failed call logs no refusal.
    expect(linesOf('policy.blocked')).toHaveLength(0);
    for (const line of written) expect(line).not.toContain('thadi');
  });

  const refusals: Array<[name: string, body: string, reason: string]> = [
    ['a body that is not JSON', 'ganja from thadi', 'not_json'],
    ['a body with no text', '{ "note": "ganja from thadi" }', 'no_text'],
    ['a text of 281 characters', JSON.stringify({ text: 'ganja from thadi '.repeat(17).slice(0, 281) }), 'too_long'],
  ];
  for (const [name, body, reason] of refusals) {
    it(`logs assist.parse_refused with the reason ${reason} for ${name}, and nothing of the body`, async () => {
      const res = await post(body);

      expect(res.status).toBe(400);
      expect(linesOf('assist.parse_refused')).toStrictEqual([{ event: 'assist.parse_refused', reason, requestId: 'req-123', stage: 'test' }]);
      expect(linesOf('assist.model_call')).toHaveLength(0);
      for (const line of written) {
        expect(line).not.toContain('ganja');
        expect(line).not.toContain('thadi');
      }
    });
  }

  const texts: Array<[name: string, text: string, events: string[]]> = [
    ['a refused text', row(12).text, ['assist.model_call', 'policy.blocked', 'http.request']],
    ['a plain text', 'milk from the parlour to BH-3 in 2 hours for 20', ['assist.model_call', 'http.request']],
  ];
  for (const [name, text, events] of texts) {
    it(`logs no word of ${name}, and no field of its draft`, async () => {
      const res = await postText(text);

      expect(res.status).toBe(200);
      expect(lines().map((line) => line.event)).toStrictEqual(events);
      const logged = loggedWords();
      for (const word of wordsOf(text)) {
        expect(logged.has(word), `the word ${word} is in a logged line`).toBe(false);
        // A word of three letters or more must not be inside a longer logged word either.
        if (word.length >= 3) for (const line of written) expect(line.toLowerCase()).not.toContain(word);
      }
      // The kind, the title, the pickup and the drop area, and the deadline of the text that has one.
      const fields = Object.values(res.body.draft ?? {}).filter((value) => typeof value === 'string');
      expect(fields.length).toBeGreaterThanOrEqual(4);
      for (const value of fields) for (const line of written) expect(line).not.toContain(value);
    });
  }
});
