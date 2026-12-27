import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok, typeOnScreen } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(ensureBlokBundleBuilt);

const menu = (page: Page): Locator => page.getByTestId('toolbox-popover');

/** Titles of the rows that carry a fill. On a sheet the color is the card's, and a state lies over it as an image. */
const filled = (page: Page): Promise<string[]> => menu(page).locator('[data-blok-popover-item]:visible').evaluateAll((rows) => rows
  .filter((row) => row.hasAttribute('data-blok-popover-sheet-row')
    ? getComputedStyle(row).backgroundImage !== 'none'
    : !/^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(row).backgroundColor))
  .map((row) => row.textContent ?? ''));

const ringed = (page: Page): Promise<string[]> => menu(page).evaluate((root) => [root, ...root.querySelectorAll('*')]
  .filter((part) => getComputedStyle(part).outlineStyle !== 'none' && parseFloat(getComputedStyle(part).outlineWidth) > 0)
  .map((part) => `${part.getAttribute('data-blok-testid') ?? part.tagName}: ${part.textContent?.slice(0, 20) ?? ''}`));

const start = async (page: Page): Promise<void> => {
  await openBlok(page, [{ id: 'empty', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[data-blok-id="empty"] [contenteditable="true"]').tap();
};

test('the insert menu opened by a tap has no ring and no filled row', async ({ page }) => {
  await start(page);
  await page.getByTestId('plus-button').tap();
  await expect(menu(page)).toHaveAttribute('data-blok-popover-opened', 'true');
  await expect(menu(page).getByText('Heading 1', { exact: true })).toBeVisible();

  expect(await ringed(page)).toEqual([]);
  expect(await filled(page)).toEqual([]);
});

test('the insert menu of a typed slash has no ring and at most one filled row', async ({ page }) => {
  await start(page);
  await typeOnScreen(page, '/');
  await expect(menu(page)).toHaveAttribute('data-blok-popover-opened', 'true');
  await expect(menu(page).getByText('Heading 1', { exact: true })).toBeVisible();

  expect(await ringed(page)).toEqual([]);
  expect((await filled(page)).length).toBeLessThanOrEqual(1);
});

test('with a keyboard, the ring is on the row the arrows reach', async ({ page }) => {
  await start(page);
  await page.getByTestId('plus-button').tap();
  await expect(menu(page).getByText('Heading 1', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowDown');

  await expect(menu(page).locator('[data-blok-focused="true"]')).toHaveCount(1);
  await expect(menu(page).locator('[data-blok-focused="true"]')).toHaveCSS('outline-style', 'solid');
  // The row alone: a second ring would be the browser's own, around the list.
  expect(await ringed(page)).toHaveLength(1);
  expect(await filled(page)).toHaveLength(1);
});
