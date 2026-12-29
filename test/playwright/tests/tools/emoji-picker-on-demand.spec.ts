/** The emoji picker is downloaded apart from the page. A click and typing before it is there are not lost. */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { holdBack } from '../helpers/hold-back';

const PICKER = /\/emoji-(?:picker|landing)-[\w-]+\.mjs/;

const open = async (page: Page, readOnly = false): Promise<string[]> => {
  const requests: string[] = [];

  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (isReading) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const blok = new window.Blok({
      holder,
      readOnly: isReading,
      data: { blocks: [{ id: 'note', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null } }] },
    });

    Object.assign(window, { blokInstance: blok });
    await blok.isReady;
  }, readOnly);

  return requests;
};

const icon = (page: Page): Locator => page.getByTestId('callout-emoji-btn');
const picker = (page: Page): Locator => page.getByRole('dialog', { name: 'Edit icon' });

const savedEmoji = (page: Page): Promise<unknown> => page.evaluate(async () => {
  const saved = await (window as unknown as { blokInstance: { save: () => Promise<OutputData> } }).blokInstance.save();

  return saved.blocks[0]?.data.emoji;
});

test.beforeAll(ensureBlokBundleBuilt);

test('the picker is there before the first click, and a reader never downloads it', async ({ page, browser }) => {
  const requests = await open(page);

  await expect.poll(() => requests.filter((path) => PICKER.test(path)).length).toBe(2);

  const reader = await browser.newPage();
  const read = await open(reader, true);

  await expect(icon(reader)).toHaveText('💡');
  await expect.poll(() => reader.evaluate(() => document.readyState)).toBe('complete');
  expect(read.filter((path) => PICKER.test(path))).toEqual([]);
  await reader.close();
});

test('a click before the picker is there opens it, with the letters typed meanwhile in its search', async ({ page }) => {
  const release = await holdBack(page, PICKER);

  await open(page);
  await icon(page).click();
  await page.keyboard.type('rocket');
  await expect(picker(page)).toHaveCount(0);
  release();
  await expect(picker(page)).toBeVisible();
  const search = picker(page).getByRole('searchbox');

  await expect(search).toHaveValue('rocket');
  await expect(search).toBeFocused();
  await page.keyboard.type(' ');
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('rocket');

  // The very first pick has its landing.
  const landing = page.locator('[data-blok-emoji-landing]');
  const landed = landing.waitFor({ state: 'attached' });

  await picker(page).getByRole('button', { name: 'rocket' }).first().click();
  await landed;
  await expect.poll(() => savedEmoji(page)).toBe('🚀');
  await expect(landing).toHaveCount(0);
});

test('Escape before the picker is there gives the icon back, and the next click opens it', async ({ page }) => {
  const release = await holdBack(page, PICKER);

  await open(page);
  await icon(page).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Edit icon' })).toHaveCount(0);
  const arrived = page.waitForResponse(PICKER);

  release();
  await arrived;
  await expect(picker(page)).toHaveCount(0);
  await icon(page).click();
  await expect(picker(page)).toBeVisible();
});

test('a download that failed is tried again on the next click', async ({ page }) => {
  const net = { up: false };

  await page.route(PICKER, (route) => (net.up ? route.continue() : route.abort()));
  await open(page);
  await icon(page).click();
  await expect(page.getByRole('textbox', { name: 'Edit icon' })).toHaveCount(0);
  await expect(picker(page)).toHaveCount(0);
  net.up = true;
  await icon(page).click();
  await expect(picker(page)).toBeVisible();
});
