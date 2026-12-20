import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOCK_API, MOCK_APP } from '../playwright.config';

const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', 'shots');
mkdirSync(SHOTS, { recursive: true });

const TEA = /Ginger tea and a bun/;

/** A picture of the whole page. The viewport grows to the page, so the sticky tab bar is drawn once, where it rests. */
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const before = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: before.width, height: Math.max(height, before.height) });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  await page.setViewportSize(before);
}

/** The line Chrome logs for the 422 of a wrong code and the 423 of a locked one, which this test sends on purpose. */
const refusedCode = (text: string, url: string) => /status of 42[23]\b/.test(text) && url.endsWith('/handoff');

/** Fails the test when the page asks any host but this machine, or logs an error. */
function watch(page: Page) {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !['data:', 'blob:'].includes(url.protocol)) elsewhere.push(url.origin);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !refusedCode(message.text(), message.location().url)) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return () => {
    expect(elsewhere, 'requests to another host').toEqual([]);
    expect(errors, 'errors in the console').toEqual([]);
  };
}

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

/** One person in a browser context of their own, signed in on the mock server. */
async function person(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  const done = watch(page);
  await page.goto(MOCK_APP);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('heading', { name: 'Open jobs' })).toBeVisible();
  return { page, done };
}

/** Opens the seeded tea job from "My jobs", in the tab given. */
async function openTea(page: Page, tab: 'Posted' | 'Running') {
  await page.getByRole('link', { name: 'My jobs' }).click();
  await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
  await page.getByRole('link', { name: TEA }).click();
  await expect(page).toHaveURL(/\/jobs\/.+/);
}

const codeOf = async (page: Page) => (await page.getByLabel(/^Code \d/).getAttribute('aria-label'))!.replace(/\D/g, '');

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API}/__mock/reset`)).ok()).toBe(true);
});

test('Ravi picks up Asha\'s tea, types a wrong code and then the right one, and both end on the done screen', async ({ browser }) => {
  const asha = await person(browser, 'Asha');
  const ravi = await person(browser, 'Ravi');

  await openTea(ravi.page, 'Running');
  await expect(ravi.page.getByRole('heading', { name: 'Pick it up for Asha' })).toBeVisible();
  await expect(ravi.page.getByText('Room 108')).toBeVisible();
  await expect(ravi.page.getByLabel(/^Code \d/)).toHaveCount(0);
  await expectTouchTargets(ravi.page);
  await shot(ravi.page, 'runner-before-pickup');

  await openTea(asha.page, 'Posted');
  await expect(asha.page.getByRole('heading', { name: 'Ravi is coming' })).toBeVisible();
  const code = await codeOf(asha.page);
  expect(code).toMatch(/^\d{4}$/);

  await ravi.page.getByRole('button', { name: 'I picked it up' }).click();
  await expect(ravi.page.getByRole('heading', { name: "Type Asha's code" })).toBeVisible();
  await expect(ravi.page.getByRole('button', { name: 'I picked it up' })).toHaveCount(0);
  await expectTouchTargets(ravi.page);
  await shot(ravi.page, 'runner-code-pad-empty');

  await expect(asha.page.getByRole('heading', { name: 'Ravi picked it up' })).toBeVisible({ timeout: 10_000 });
  await expect(asha.page.getByLabel(`Code ${code.split('').join(' ')}`)).toBeVisible();
  await expectTouchTargets(asha.page);
  await shot(asha.page, 'poster-code');

  const wrong = code === '0000' ? '1111' : '0000';
  await ravi.page.getByLabel('4-digit code').fill(wrong);
  await expect(ravi.page.getByText(/4 tries left/)).toBeVisible();
  await expect(ravi.page.getByLabel('4-digit code')).toHaveValue('');
  await shot(ravi.page, 'runner-wrong-code');

  await ravi.page.getByLabel('4-digit code').fill(code);
  await expect(ravi.page.getByRole('heading', { name: 'Done' })).toBeVisible();
  await expect(ravi.page.getByText('Collect it from Asha in cash or by UPI.')).toBeVisible();
  await shot(ravi.page, 'done-runner');

  await expect(asha.page.getByRole('heading', { name: 'Done' })).toBeVisible({ timeout: 10_000 });
  await expect(asha.page.getByText('Pay Ravi in cash or by UPI.')).toBeVisible();
  await shot(asha.page, 'done-poster');

  await asha.page.getByRole('link', { name: 'My jobs' }).click();
  await asha.page.getByRole('tab', { name: /^Posted/ }).click();
  await expect(asha.page.getByRole('link', { name: TEA })).toContainText('Done');
  await shot(asha.page, 'mine-posted');

  await ravi.page.getByRole('link', { name: 'My jobs' }).click();
  await ravi.page.getByRole('tab', { name: /^Running/ }).click();
  await expect(ravi.page.getByRole('link', { name: TEA })).toContainText('Done');
  await shot(ravi.page, 'mine-running');

  asha.done();
  ravi.done();
});

test('five wrong codes lock the pad, and the page says what the two people can do', async ({ browser }) => {
  const ravi = await person(browser, 'Ravi');
  await openTea(ravi.page, 'Running');
  await ravi.page.getByRole('button', { name: 'I picked it up' }).click();
  await expect(ravi.page.getByRole('heading', { name: "Type Asha's code" })).toBeVisible();

  for (const left of [4, 3, 2, 1]) {
    await ravi.page.getByLabel('4-digit code').fill('9999');
    await expect(ravi.page.getByText(left === 1 ? /1 try left/ : new RegExp(`${left} tries left`))).toBeVisible();
  }
  await ravi.page.getByLabel('4-digit code').fill('9999');
  await expect(ravi.page.getByLabel('4-digit code')).toBeDisabled();
  await expect(ravi.page.getByRole('button', { name: 'Hand over' })).toHaveCount(0);
  await shot(ravi.page, 'runner-code-locked');
  ravi.done();
});

test('an outsider reads one calm line, and the poster cancels behind a confirm sheet', async ({ browser }) => {
  const asha = await person(browser, 'Asha');
  await openTea(asha.page, 'Posted');
  const jobUrl = asha.page.url();

  const meera = await person(browser, 'Meera');
  await meera.page.goto(jobUrl);
  await expect(meera.page.getByRole('heading', { name: 'Ravi is on this job' })).toBeVisible();
  await expect(meera.page.getByRole('main').getByRole('button')).toHaveCount(0);
  await shot(meera.page, 'outsider');

  await asha.page.getByRole('button', { name: 'Cancel this job' }).click();
  await expect(asha.page.getByRole('dialog', { name: 'Cancel this job?' })).toBeVisible();
  await asha.page.waitForTimeout(400);
  await shot(asha.page, 'poster-cancel-sheet');
  await asha.page.getByRole('dialog').getByRole('button', { name: 'Cancel this job' }).click();
  await expect(asha.page.getByRole('heading', { name: 'This job was cancelled' })).toBeVisible();
  await shot(asha.page, 'cancelled');

  asha.done();
  meera.done();
});

test('"My jobs" shows each group behind its tab, and an empty group says what to do next', async ({ browser }) => {
  const asha = await person(browser, 'Asha');
  await asha.page.getByRole('link', { name: 'My jobs' }).click();
  await expect(asha.page.getByRole('tab', { name: /^Posted/, selected: true })).toBeVisible();
  await expect(asha.page.getByRole('link', { name: TEA })).toContainText('Needs you');
  await expectTouchTargets(asha.page);
  await shot(asha.page, 'mine-posted-live');

  await asha.page.getByRole('tab', { name: /^Running/ }).click();
  await expect(asha.page.getByRole('heading', { name: 'You are not running a job' })).toBeVisible();
  await shot(asha.page, 'mine-running-empty');

  const ravi = await person(browser, 'Ravi');
  await ravi.page.getByRole('link', { name: 'My jobs' }).click();
  await ravi.page.getByRole('tab', { name: /^Offers/ }).click();
  await expect(ravi.page.getByRole('link', { name: /Scientific calculator/ })).toContainText('Your turn');
  await shot(ravi.page, 'mine-offers');

  asha.done();
  ravi.done();
});
