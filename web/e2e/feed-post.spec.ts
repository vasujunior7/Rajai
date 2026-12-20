import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { MOCK_API, MOCK_APP } from '../playwright.config';

const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', 'shots');
mkdirSync(SHOTS, { recursive: true });

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };
/** A spot inside the seeded campus, with more decimals than the app may keep. */
const HERE = { latitude: 28.613912, longitude: 77.209021 };

/** A picture of the whole page. The viewport grows to the page, so the sticky tab bar is drawn once, where it rests. */
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const before = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: before.width, height });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  await page.setViewportSize(before);
}

/**
 * Fails the test when the page asks any host but this machine, or logs an
 * error. `expected` names the lines the browser itself writes for an answer
 * that the test asks for, such as a 422.
 */
function watch(page: Page, expected: string[] = []) {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !['data:', 'blob:'].includes(url.protocol)) elsewhere.push(url.origin);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !expected.includes(message.text())) errors.push(message.text());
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
      .map((element) => ({ name: (element.getAttribute('aria-label') ?? element.textContent ?? element.getAttribute('name') ?? '').trim().slice(0, 40), box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`),
  );
  expect(small, 'controls smaller than 44 px').toEqual([]);
}

async function signInAs(page: Page, name: string) {
  await page.goto(MOCK_APP);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
}

async function phone(browser: Browser, extra: Parameters<Browser['newContext']>[0] = {}): Promise<BrowserContext> {
  return browser.newContext({ ...PHONE, ...extra });
}

async function fillTheForm(page: Page, title: string) {
  await page.getByLabel('What do you need?').fill(title);
  await page.getByLabel('Where from?').fill('Campus parlour');
  await page.getByLabel('Where to?').fill('BH-3');
  await page.getByLabel('Your exact door').fill('Room 214');
  await page.getByLabel('What will you pay?').fill('40');
  await page.getByRole('radio', { name: '2 hours' }).check();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
});

test('the board asks once about the place, and shows distances only after a yes', async ({ browser }) => {
  const context = await phone(browser, { geolocation: HERE, permissions: ['geolocation'] });
  const page = await context.newPage();
  const done = watch(page);
  const asked: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/v1/jobs') asked.push(url);
  });
  await signInAs(page, 'Asha');

  const question = page.getByRole('region', { name: 'See the jobs nearest to you first' });
  await expect(question).toContainText('about a kilometre wide, and never your exact place');
  await expect(page.getByRole('main').locator('a[href^="/jobs/"]').first()).toBeVisible();
  await expectTouchTargets(page);
  await shot(page, 'place-question');

  await question.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Newest jobs first.')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('km away');
  await shot(page, 'board-without-place');

  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('button', { name: 'Use my place' }).click();
  await expect(page.getByText('Nearest jobs first, from your rough spot.')).toBeVisible();
  await expect(page.getByRole('main').locator('a[href^="/jobs/"]').first()).toContainText('km away');
  await expectTouchTargets(page);
  await shot(page, 'board-with-place');

  const kept = await page.evaluate(() => localStorage.getItem(`rajai.place.${localStorage.getItem('rajai.dev.person')}`));
  expect(JSON.parse(kept!)).toEqual({ choice: 'yes', lat: 28.61, lon: 77.21 });
  const withPlace = asked.filter((url) => url.searchParams.has('lat'));
  expect(withPlace.length).toBeGreaterThan(0);
  for (const url of withPlace) expect([url.searchParams.get('lat'), url.searchParams.get('lon')]).toEqual(['28.61', '77.21']);
  done();
  await context.close();
});

test('Asha posts a job on her phone, and Ravi sees it on his open board within one poll', async ({ browser }) => {
  const ravi = await (await phone(browser)).newPage();
  const asha = await (await phone(browser)).newPage();
  const doneRavi = watch(ravi);
  const doneAsha = watch(asha);
  const title = 'A litre of milk from the parlour';

  await signInAs(ravi, 'Ravi');
  await ravi.getByRole('button', { name: 'Not now' }).click();
  await expect(ravi.getByRole('main').getByRole('link', { name: new RegExp(title) })).toHaveCount(0);

  await signInAs(asha, 'Asha');
  await asha.getByRole('button', { name: 'Not now' }).click();
  await asha.getByRole('link', { name: 'Post a job' }).first().click();
  await expect(asha.getByRole('heading', { level: 1, name: 'Post a job' })).toBeVisible();
  await expectTouchTargets(asha);
  await shot(asha, 'post-empty');

  await fillTheForm(asha, 'ab');
  await asha.getByLabel('What will you pay?').fill('900');
  await asha.getByRole('button', { name: 'Post this job' }).click();
  await expect(asha.getByText('Say what you need in 3 to 80 letters.')).toBeVisible();
  await expect(asha.getByText('Type a whole number of rupees from 0 to 500.')).toBeVisible();
  await expect(asha).toHaveURL(`${MOCK_APP}/post`);
  await shot(asha, 'post-two-errors');

  await asha.getByLabel('What do you need?').fill(title);
  await asha.getByLabel('What will you pay?').fill('40');
  await asha.getByRole('button', { name: 'Post this job' }).click();
  await expect(asha).toHaveURL(/\/jobs\/[0-9A-Z]{26}$/);

  // One poll is four seconds. A second of slack covers the read itself.
  await expect(ravi.getByRole('main').getByRole('link', { name: new RegExp(title) })).toBeVisible({ timeout: 5000 });
  await expect(ravi.getByRole('main').getByRole('link', { name: new RegExp(title) })).toContainText('₹40');
  doneRavi();
  doneAsha();
});

test('a blocked item shows its reason beside the title, and the text stays', async ({ browser }) => {
  const page = await (await phone(browser)).newPage();
  const done = watch(page, ['Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)']);
  await signInAs(page, 'Meera');
  await page.goto(`${MOCK_APP}/post`);

  await fillTheForm(page, 'Lend me a gun for the night');
  await page.getByRole('button', { name: 'Post this job' }).click();

  const titleField = page.getByLabel('What do you need?');
  await expect(titleField).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText("We can't post jobs for that item.")).toBeVisible();
  await expect(titleField).toHaveValue('Lend me a gun for the night');
  await expect(page.getByLabel('Where from?')).toHaveValue('Campus parlour');
  await expect(page).toHaveURL(`${MOCK_APP}/post`);
  await shot(page, 'post-blocked');
  done();
});

test('the form reads well on a laptop, 1280 px wide', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const done = watch(page);
  await signInAs(page, 'Asha');
  await page.goto(`${MOCK_APP}/post`);
  await expect(page.getByRole('heading', { level: 1, name: 'Post a job' })).toBeVisible();
  await shot(page, 'post-wide');
  done();
});
