import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import { MOCK_API, MOCK_APP } from '../playwright.config';

const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', 'shots');
mkdirSync(SHOTS, { recursive: true });

type Persona = { sub: string; name: string; token: string };
type Job = { jobId: string; title: string };

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };

/** A sheet rises in 260 ms. A picture of it is taken once it rests. */
const SHEET_RISE_MS = 400;

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

/** A picture of the whole page. The viewport grows to the page, so a sticky bar is drawn once, where it rests. */
async function longShot(page: Page, name: string) {
  const before = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: before.width, height: Math.max(height, before.height) });
  await shot(page, name);
  await page.setViewportSize(before);
}

/**
 * Fails the test when the page asks any host but this machine, or logs an
 * error. The browser itself logs every answer of 400 or more; `refusals` names
 * the statuses this person's story is meant to get.
 */
function watch(page: Page, refusals: number[] = []) {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  const expected = new Set(refusals.map((status) => `Failed to load resource: the server responded with a status of ${status} (Conflict)`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !['data:', 'blob:'].includes(url.protocol)) elsewhere.push(url.origin);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !expected.has(message.text())) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return () => {
    expect(elsewhere, 'requests to another host').toEqual([]);
    expect(errors, 'errors in the console').toEqual([]);
  };
}

/** Every control a finger can reach is at least 44 px in both directions. */
async function expectTouchTargets(page: Page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a, button, input, textarea, [role="tab"]')]
      .filter((element) => element.offsetParent !== null && element.getAttribute('tabindex') !== '-1')
      .map((element) => ({ name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40), box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`),
  );
  expect(small, 'controls smaller than 44 px').toEqual([]);
}

async function personas(request: APIRequestContext): Promise<Record<string, Persona>> {
  const answer = await request.get(`${MOCK_API}/__mock/personas`);
  const { personas: all } = (await answer.json()) as { personas: Persona[] };
  return Object.fromEntries(all.map((persona) => [persona.name, persona]));
}

async function postJob(request: APIRequestContext, poster: Persona): Promise<Job> {
  const answer = await request.post(`${MOCK_API}/v1/jobs`, {
    headers: { authorization: `Bearer ${poster.token}` },
    data: {
      kind: 'FETCH',
      title: 'A litre of milk from the campus parlour',
      details: 'Toned, the blue packet.',
      pickup: 'Campus parlour',
      dropArea: 'GH-1',
      dropExact: 'Room 108',
      listedPrice: 40,
      deadline: new Date(Date.now() + 90 * 60_000).toISOString(),
    },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { job: Job }).job;
}

async function postedBy(request: APIRequestContext, poster: Persona, title: string): Promise<Job> {
  const answer = await request.get(`${MOCK_API}/v1/jobs/mine`, { headers: { authorization: `Bearer ${poster.token}` } });
  const { posted } = (await answer.json()) as { posted: Job[] };
  const found = posted.find((job) => job.title === title);
  expect(found, `${poster.name} posted "${title}"`).toBeDefined();
  return found!;
}

/** A phone of its own for one person, signed in, on the page of the job. */
async function phone(browser: Browser, name: string, job: Job, refusals: number[] = []) {
  const page = await (await browser.newContext(PHONE)).newPage();
  const done = watch(page, refusals);
  await page.goto(MOCK_APP);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
  await page.goto(`${MOCK_APP}/jobs/${job.jobId}`);
  await expect(page.getByRole('heading', { name: job.title })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { page, done };
}

/**
 * Holds the reads of one job on one page, as on a phone with a slow line, so
 * that a tap lands on the page as it was. Moves still go through.
 */
async function holdReads(page: Page, job: Job) {
  let gate: Promise<void> | undefined;
  let open = () => {};
  await page.route(
    (url) => url.pathname === `/v1/jobs/${job.jobId}`,
    async (route) => {
      if (gate !== undefined && route.request().method() === 'GET') await gate;
      await route.continue();
    },
  );
  return {
    hold: () => {
      gate = new Promise((resolve) => (open = resolve));
    },
    release: () => {
      gate = undefined;
      open();
    },
  };
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
});

test('Ravi offers 30, Asha counters 35, Ravi accepts, and Meera, who opened the job before, reads that someone else took it', async ({ browser, request }) => {
  const people = await personas(request);
  const job = await postJob(request, people.Asha!);

  const meera = await phone(browser, 'Meera', job, [409]);
  await expect(meera.page.getByRole('button', { name: 'Claim this job' })).toBeVisible();
  await expect(meera.page.getByRole('button', { name: 'Offer a price' })).toBeVisible();
  await expectTouchTargets(meera.page);
  await shot(meera.page, 'runner-no-offer');

  const ravi = await phone(browser, 'Ravi', job);
  await ravi.page.getByRole('button', { name: 'Offer a price' }).click();
  const offer = ravi.page.getByRole('dialog', { name: 'Offer a price' });
  await offer.getByLabel('Your price').fill('30');
  await offer.getByLabel('Add a note').fill('On my way back from class');
  await ravi.page.waitForTimeout(SHEET_RISE_MS);
  await expectTouchTargets(ravi.page);
  await shot(ravi.page, 'offer-sheet');
  await offer.getByRole('button', { name: 'Offer ₹30' }).click();
  const ravisOffer = ravi.page.getByRole('region', { name: 'Your offer' });
  await expect(ravisOffer).toContainText('Waiting for Asha to answer.');
  await expect(ravisOffer).toContainText('Round 1 of 6');
  await shot(ravi.page, 'runner-waiting');

  const asha = await phone(browser, 'Asha', job);
  const fromRavi = asha.page.getByRole('region', { name: "Ravi's offer" });
  await expect(fromRavi).toContainText('Your turn to answer.');
  await expect(fromRavi.getByRole('button', { name: 'Accept ₹30' })).toBeVisible();
  await expectTouchTargets(asha.page);
  await longShot(asha.page, 'poster');
  await fromRavi.getByRole('button', { name: 'Counter' }).click();
  const counter = asha.page.getByRole('dialog', { name: 'Counter with another price' });
  await counter.getByLabel('Your price').fill('35');
  await counter.getByLabel('Add a note').fill('It is two packets, not one.');
  await counter.getByRole('button', { name: 'Counter with ₹35' }).click();
  await expect(fromRavi).toContainText('Waiting for Ravi to answer.');
  await expect(fromRavi).toContainText('Round 2 of 6');

  // Ravi's page reads the counter on its next poll.
  await expect(ravisOffer.getByRole('button', { name: 'Accept ₹35' })).toBeVisible({ timeout: 10_000 });
  await expect(ravisOffer).toContainText('Your turn to answer.');
  await expectTouchTargets(ravi.page);
  await longShot(ravi.page, 'runner-turn');

  // Meera opens the claim sheet while the job is still open, and her line is slow from here on.
  await meera.page.getByRole('button', { name: 'Claim this job' }).click();
  const claim = meera.page.getByRole('dialog', { name: 'Claim this job for ₹40?' });
  await expect(claim).toContainText('GH-1');
  const meerasLine = await holdReads(meera.page, job);
  meerasLine.hold();
  await meera.page.waitForTimeout(SHEET_RISE_MS);
  await shot(meera.page, 'claim-sheet');

  await ravisOffer.getByRole('button', { name: 'Accept ₹35' }).click();
  await expect(ravi.page.getByRole('region', { name: 'Your offer' })).toBeHidden({ timeout: 10_000 });

  await claim.getByRole('button', { name: 'Claim this job' }).click();
  await expect(meera.page.getByText('Someone else took this job.')).toBeVisible();
  meerasLine.release();
  await expect(meera.page.getByRole('button', { name: 'Claim this job' })).toBeHidden({ timeout: 10_000 });
  await expect(meera.page.getByText('Someone else took this job.')).toBeVisible();
  await shot(meera.page, 'lost-race');

  for (const person of [meera, ravi, asha]) person.done();
});

test('a haggle in its third round shows three proposals, three tied knots and whose turn it is', async ({ browser, request }) => {
  const people = await personas(request);
  const calculator = await postedBy(request, people.Asha!, 'Scientific calculator for the 9 am paper');

  const ravi = await phone(browser, 'Ravi', calculator);
  const mine = ravi.page.getByRole('region', { name: 'Your offer' });
  await expect(mine).toContainText('Round 2 of 6');
  await mine.getByRole('button', { name: 'Counter' }).click();
  const counter = ravi.page.getByRole('dialog', { name: 'Counter with another price' });
  await counter.getByLabel('Your price').fill('40');
  await counter.getByRole('button', { name: 'Counter with ₹40' }).click();
  await expect(mine).toContainText('Round 3 of 6');
  await expect(mine).toContainText('Waiting for Asha to answer.');

  const asha = await phone(browser, 'Asha', calculator);
  const fromRavi = asha.page.getByRole('region', { name: "Ravi's offer" });
  await expect(fromRavi).toContainText('Round 3 of 6');
  await expect(fromRavi.getByRole('listitem')).toHaveCount(3);
  await expect(fromRavi.getByRole('button', { name: 'Accept ₹40' })).toBeVisible();
  await expectTouchTargets(asha.page);
  await longShot(asha.page, 'thread-round-3');

  for (const person of [ravi, asha]) person.done();
});

test('a job past its deadline says it ran out of time, and offers no claim and no price', async ({ browser, request }) => {
  const people = await personas(request);
  const late = await postedBy(request, people.Asha!, 'Hot water for a flask from the mess');

  const ravi = await phone(browser, 'Ravi', late);
  await expect(ravi.page.getByText('This job ran out of time.')).toBeVisible();
  await expect(ravi.page.getByRole('button', { name: 'Claim this job' })).toHaveCount(0);
  await expect(ravi.page.getByRole('button', { name: 'Offer a price' })).toHaveCount(0);
  await expectTouchTargets(ravi.page);
  await shot(ravi.page, 'expired');

  ravi.done();
});
