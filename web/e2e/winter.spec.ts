import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { MOCK_API, MOCK_APP } from '../playwright.config';

const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', 'shots');
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };
const WEATHER = '**/v1/assist/weather*';
const SENTENCE = 'milk from the parlour to BH-3 by 9 for 20';

mkdirSync(SHOTS, { recursive: true });

async function shot(page: Page, name: string, wholeForm = false) {
  await page.evaluate(() => document.fonts.ready);
  const phone = page.viewportSize()!;
  if (wholeForm) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: phone.width, height });
  }
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (wholeForm) await page.setViewportSize(phone);
}

function watch(page: Page, expectedStatus?: number) {
  const hosts: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && ![MOCK_APP, MOCK_API].includes(url.origin)) hosts.push(url.origin);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (expectedStatus !== undefined && text.startsWith(`Failed to load resource: the server responded with a status of ${expectedStatus} (`)) return;
    errors.push(text);
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return () => {
    expect(hosts, 'requests outside the mock app and API').toEqual([]);
    expect(errors, 'errors in the console').toEqual([]);
  };
}

async function signIn(page: Page, name: string) {
  await page.goto(MOCK_APP);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
}

async function openPost(page: Page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Post a job' }).click();
  await expect(page.getByRole('heading', { name: 'Post a job' })).toBeVisible();
}

async function expectTouchTargets(page: Page) {
  const tooSmall = await page.locator('main :is(a, button, input, textarea):visible').evaluateAll((controls) =>
    controls.filter((control) => {
      const { width, height } = control.getBoundingClientRect();
      return width < 44 || height < 44;
    }).map((control) => control.getAttribute('aria-label') ?? control.textContent),
  );
  expect(tooSmall).toEqual([]);
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
});

test('the cold strip leads to a filled post, and Ravi sees the job on his board', async ({ page: asha, browser }) => {
  const other = await browser.newContext(PHONE);
  const ravi = await other.newPage();
  const checkAsha = watch(asha);
  const checkRavi = watch(ravi);
  const posts: string[] = [];
  asha.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/jobs') posts.push(request.url());
  });

  try {
    await signIn(ravi, 'Ravi');
    const card = ravi.getByRole('main').getByRole('link', { name: /^Milk .*the parlour/i });
    await expect(card).toHaveCount(0);

    await signIn(asha, 'Asha');
    await expect(asha.getByText('6 °C')).toBeVisible();
    await expect(asha.getByText('₹10 extra for runners')).toBeVisible();
    await expect(asha.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/');
    await expectTouchTargets(asha);
    await shot(asha, 'board-cold');

    await openPost(asha);
    const entry = asha.getByRole('textbox', { name: 'Describe your job in one sentence' });
    await expect(entry).toHaveValue('');
    await shot(asha, 'sentence-empty');
    await entry.fill(SENTENCE);
    await entry.press('Enter');
    await expect(asha.getByLabel('What do you need?')).toHaveValue('Milk');
    await expect(asha.getByLabel('Where from?')).toHaveValue('the parlour');
    await expect(asha.getByLabel('Where to?')).toHaveValue('BH-3');
    const price = asha.getByLabel('What will you pay?');
    await expect(price).toHaveValue('20');
    await expect(price).toHaveAttribute('data-sentence-filled', 'true');
    expect(posts).toHaveLength(0);
    await shot(asha, 'sentence-filled', true);

    const tip = asha.getByRole('button', { name: 'Add ₹10' });
    await tip.scrollIntoViewIfNeeded();
    await expectTouchTargets(asha);
    await shot(asha, 'cold-offer');
    await tip.click();
    await expect(price).toHaveValue('30');
    await expect(tip).toHaveCount(0);

    await asha.getByRole('button', { name: 'Post this job' }).click();
    await expect(asha).toHaveURL(/\/jobs\/[0-9A-Z]{26}$/);
    expect(posts).toHaveLength(1);
    const id = new URL(asha.url()).pathname;
    const posted = ravi.getByRole('main').locator(`a[href="${id}"]`);
    await expect(posted).toContainText('Milk', { timeout: 5000 });
    await expect(posted).toContainText('₹30');
    checkAsha();
    checkRavi();
  } finally {
    await other.close();
  }
});

test('a mild reading leaves the list in place and the price has no cold offer', async ({ page }) => {
  const done = watch(page);
  let releaseWeather = () => {};
  const responseReady = new Promise<void>((resolve) => { releaseWeather = resolve; });
  await page.route(WEATHER, async (route) => {
    await responseReady;
    await route.fulfill({ json: { tempC: 16.3, condition: 'Clear', coldTip: 0, at: new Date().toISOString() } });
  });

  try {
    await signIn(page, 'Asha');
    const first = page.getByRole('main').getByRole('list').first();
    await expect(first).toBeVisible();
    const y = (await first.boundingBox())?.y;
    releaseWeather();
    await expect(page.getByText('16 °C')).toBeVisible();
    expect((await first.boundingBox())?.y).toBe(y);
    await expect(page.getByText(/extra for runners/)).toHaveCount(0);
    await shot(page, 'board-mild');

    await openPost(page);
    await expect(page.getByRole('button', { name: /Add ₹/ })).toHaveCount(0);
    done();
  } finally {
    releaseWeather();
  }
});

test('an unavailable reading has a quiet line and a working board', async ({ page }) => {
  const done = watch(page, 503);
  await page.route(WEATHER, (route) => route.fulfill({
    status: 503,
    json: { error: { code: 'UPSTREAM_DOWN', message: 'Weather failed.', requestId: 'mock-weather' } },
  }));
  await signIn(page, 'Asha');
  await expect(page.getByText('Weather is unavailable right now.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /night canteen/i })).toBeVisible();
  await shot(page, 'board-weather-down');
  done();
});

test('a blocked sentence fills the draft while showing the refusal', async ({ page }) => {
  const done = watch(page, 422);
  await signIn(page, 'Asha');
  await openPost(page);
  await page.getByRole('textbox', { name: 'Describe your job in one sentence' }).fill('pistol from the gate to BH-3 for 20');
  await page.getByRole('button', { name: 'Fill the form' }).click();
  await expect(page.getByText('Rajai does not post jobs for weapons.')).toBeVisible();
  await expect(page.getByLabel('What do you need?')).toHaveValue('Pistol');
  await shot(page, 'sentence-blocked');
  const refusal = page.waitForResponse((response) => new URL(response.url()).pathname === '/v1/jobs' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post this job' }).click();
  expect((await refusal).status()).toBe(422);
  await expect(page).toHaveURL(`${MOCK_APP}/post`);
  await expect(page.getByLabel('What do you need?')).toHaveValue('Pistol');
  done();
});
