import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openBlok, PHONE } from '../helpers/touch';

test.use(PHONE);

const LINE = '[data-blok-id="line"] [contenteditable="true"]';
const sheetOf = (page: Page): Locator => page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();

/** Selects "Plant" and opens a tool of the bar. */
const openTool = async (page: Page, name: string): Promise<Locator> => {
  await openBlok(page, [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }], 0);
  await page.locator(LINE).tap();
  await page.locator(LINE).evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();

    if (text !== null) getSelection()?.setBaseAndExtent(text, 0, text, 5);
  });
  await page.locator(`[data-blok-popover-inline] [data-blok-item-name="${name}"]`).tap();
  const sheet = sheetOf(page);

  await expect(sheet).toBeVisible();
  await expect.poll(async () => sheet.boundingBox()).toMatchObject({ x: 0, y: 10, width: 390 });

  return sheet;
};

const inText = (page: Page): Promise<boolean> => page.evaluate(() => document.activeElement?.closest('[data-blok-id="line"]') !== null || document.activeElement?.closest('[contenteditable="true"]') !== null);

test('turn into is a full sheet, and a pick gives the caret back to the text', async ({ page }) => {
  const sheet = await openTool(page, 'convert-to');

  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Turn into');
  const rows = sheet.locator('[data-blok-popover-item]:not([data-blok-popover-item-html]):visible');

  expect(await rows.evaluateAll((all) => [...new Set(all.map((row) => Math.round(row.getBoundingClientRect().height)))])).toEqual([45]);
  await sheet.locator('[data-blok-item-name="header-2"]').tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Plant the beans' })).toBeVisible();
  expect(await inText(page)).toBe(true);
});

test('a link is typed on a full sheet and lands on the selected word', async ({ page }) => {
  const sheet = await openTool(page, 'link');
  const field = sheet.getByTestId('inline-tool-input');

  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('font-size', '16px');
  await field.fill('https://beans.test/');
  const row = sheet.locator('[data-link-suggestion-row]');

  await expect(row).toBeVisible();
  expect(await row.evaluate((element) => element.getBoundingClientRect().width)).toBe(358);
  await field.press('Enter');
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Plant', exact: true })).toHaveAttribute('href', 'https://beans.test/');
});

test('what the link field finds are rows of a sheet', async ({ page }) => {
  const sheet = await openTool(page, 'link');

  await sheet.getByTestId('inline-tool-input').fill('h');
  const row = sheet.locator('[data-link-page-row]').first();

  await expect(row).toBeVisible();
  expect(await row.evaluate((element) => {
    const { x, width, height } = element.getBoundingClientRect();
    const list = element.parentElement;

    return { x, width, height, corner: list === null ? '' : getComputedStyle(list).borderRadius, font: getComputedStyle(element.querySelector('[data-link-page-title]') ?? element).fontSize };
  })).toEqual({ x: 16, width: 358, height: 45, corner: '10px', font: '17px' });
});

test('the close word shuts the sheet and leaves the text and its bar', async ({ page }) => {
  const sheet = await openTool(page, 'link');

  await sheet.getByTestId('popover-header-close').tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
  await expect(page.locator(LINE)).toHaveText('Plant the beans');
  await expect(page.locator('[data-blok-popover-inline]')).toBeVisible();
});

test('the colors of the bar are one column of rows', async ({ page }) => {
  const sheet = await openTool(page, 'marker');
  const heights = await sheet.locator('[data-blok-color-rows] button').evaluateAll((all) => [...new Set(all.map((row) => row.getBoundingClientRect().height))]);

  expect(heights).toEqual([45]);
});
