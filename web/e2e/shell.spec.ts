import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { MOCK_API, MOCK_APP, POOL_APP } from '../playwright.config';

const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', 'shots');
mkdirSync(SHOTS, { recursive: true });

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

/** A picture of the whole page. The viewport grows to the page, so a sticky bar is drawn once, where it rests. */
async function longShot(page: Page, name: string) {
  const before = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: before.width, height });
  await shot(page, name);
  await page.setViewportSize(before);
}

/** Fails the test when the page asks any host but this machine, or logs an error. */
function watch(page: Page) {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !['data:', 'blob:'].includes(url.protocol)) elsewhere.push(url.origin);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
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

test('the Authenticator shows a sign-in and a sign-up that ask for what the pool requires', async ({ page }) => {
  const done = watch(page);
  await page.goto(POOL_APP);

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expectTouchTargets(page);
  await shot(page, 'auth-sign-in');

  await page.getByRole('tab', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Join the board' })).toBeVisible();
  for (const label of ['Your name', 'Email', 'Password', 'Password again']) {
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  }
  await expectTouchTargets(page);
  await longShot(page, 'auth-sign-up');
  done();
});

test('a person signs in on mocks, lands on the feed and opens the four routes', async ({ page }) => {
  const done = watch(page);
  await page.goto(MOCK_APP);
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Asha/ })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await shot(page, 'dev-sign-in');

  await page.getByRole('button', { name: /^Asha/ }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
  const cards = page.getByRole('main').locator('a[href^="/jobs/"]');
  await expect(cards.first()).toContainText('₹');
  expect(await cards.count()).toBeGreaterThan(3);
  expect(await page.evaluate(() => document.fonts.check('600 16px Hind', '₹'))).toBe(true);
  await expectTouchTargets(page);
  await shot(page, 'feed');

  await page.getByRole('link', { name: 'Post a job' }).click();
  await expect(page).toHaveURL(`${MOCK_APP}/post`);
  await expect(page.getByRole('heading', { level: 1, name: 'Post a job' })).toBeVisible();
  await shot(page, 'post');

  await page.getByRole('link', { name: 'My jobs' }).click();
  await expect(page).toHaveURL(`${MOCK_APP}/mine`);
  await expect(page.getByRole('heading', { level: 1, name: 'My jobs' })).toBeVisible();
  await shot(page, 'mine');

  await page.getByRole('link', { name: 'Board', exact: true }).click();
  await page.getByRole('main').locator('a[href^="/jobs/"]').first().click();
  await expect(page).toHaveURL(/\/jobs\/.+/);
  await expect(page.getByRole('heading', { level: 1, name: 'Job' })).toBeVisible();
  await shot(page, 'job');

  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
  done();
});

test('a person stays signed in after a reload, and signs out from the account sheet', async ({ page }) => {
  await signInAs(page, 'Ravi');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();

  await page.getByRole('button', { name: 'Your account, Ravi' }).click();
  await expect(page.getByRole('dialog', { name: 'Signed in as Ravi' })).toBeVisible();
  await shot(page, 'account-sheet');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
});

test('the kit page shows every shared piece', async ({ page }) => {
  const done = watch(page);
  await signInAs(page, 'Asha');
  await page.goto(`${MOCK_APP}/dev/kit`);
  await expect(page.getByRole('heading', { name: 'The kit' })).toBeVisible();
  for (const piece of ['Top bar', 'Button', 'Card', 'Text field', 'Bottom sheet', 'Banner', 'Empty state', 'Loading state', 'Tab bar']) {
    await expect(page.getByRole('region', { name: piece, exact: true })).toBeVisible();
  }
  await page.evaluate(() => document.fonts.ready);
  await longShot(page, 'kit');

  await page.getByRole('button', { name: 'Open the claim sheet' }).click();
  await expect(page.getByRole('dialog', { name: 'Claim this job for ₹40?' })).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'kit-sheet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  done();
});

test('the board stays centred and fits the screen on laptops, tablets and phones', async ({ page, request }) => {
  expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
  await page.setViewportSize({ width: 1366, height: 768 });
  await signInAs(page, 'Asha');
  const jobs = page.getByRole('main').locator('a[href^="/jobs/"]');
  await expect(jobs.nth(2)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const [width, columns] of [[1920, 4], [1366, 3], [1280, 3], [768, 2], [390, 1]] as const) {
    await page.setViewportSize({ width, height: 800 });
    const shell = await page.locator('.rj-app').boundingBox();
    expect(Math.round(shell!.x * 2 + shell!.width)).toBe(width);
    const cards = await jobs.evaluateAll((links) => links.map((link) => link.getBoundingClientRect()));
    const row = cards.filter((card) => card.top === cards[0]!.top);
    expect(row, `cards per row at ${width}px`).toHaveLength(columns);
    const left = row[0]!.left;
    const right = row[columns - 1]!.right;
    expect(Math.round(left + right)).toBe(width);
    expect(right - left).toBeGreaterThan(width * 0.8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 1280) await shot(page, 'feed-1280');
  }
});

test('motion stops for a person who asked for less of it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInAs(page, 'Asha');
  await page.goto(`${MOCK_APP}/dev/kit`);
  await page.getByRole('button', { name: 'Open the claim sheet' }).click();

  const seconds = await page.getByRole('dialog').evaluate((sheet) => parseFloat(getComputedStyle(sheet).animationDuration));
  expect(seconds).toBeLessThan(0.001);
});

test('a control reached by keyboard shows where the focus is', async ({ page }) => {
  await signInAs(page, 'Asha');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');

  const ring = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!);
    return { tag: document.activeElement!.tagName, style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  // After the brand, the language switch and the account, the fourth stop is the board's "Use my place" button.
  expect(ring).toEqual({ tag: 'BUTTON', style: 'solid', width: 3 });
  await expect(page.locator(':focus')).toHaveText(/my place/i);
  await shot(page, 'feed-focus');
});

test('a person switches the app to Hinglish, and it stays so after a reload', async ({ page }) => {
  await signInAs(page, 'Asha');
  await page.getByRole('button', { name: 'Switch the app to Hinglish' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Khule kaam/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Kaam daalo' })).toBeVisible();
  await shot(page, 'board-hinglish');

  await page.reload();
  await expect(page.getByRole('link', { name: 'Mere kaam' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch the app to English' }).click();
  await expect(page.getByRole('link', { name: 'My jobs' })).toBeVisible();
});

for (const width of [390, 768, 1366]) {
  test(`opening Post a job from the bottom of the board starts at the sentence box at ${width}px`, async ({ page, request }) => {
    expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
    await page.setViewportSize({ width, height: 768 });
    await signInAs(page, 'Asha');
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator('main a[href^="/jobs/"]').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.getByRole('navigation').getByRole('link', { name: 'Post a job' }).click();
    await expect(page.getByRole('textbox', { name: 'Describe your job in one sentence' })).toBeInViewport({ ratio: 1 });
    if (width === 1366) await expect(page.getByRole('button', { name: 'Post this job' })).toBeInViewport({ ratio: 1 });
  });
}
