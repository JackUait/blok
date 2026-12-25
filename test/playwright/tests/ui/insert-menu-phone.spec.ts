import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok, typeOnScreen } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(ensureBlokBundleBuilt);

const menu = (page: Page, id = 'toolbox-popover'): Locator => page.getByTestId(id);

/** Titles of the rows that carry a fill. */
const filled = (page: Page, id?: string): Promise<string[]> => menu(page, id).locator('[data-blok-popover-item]:visible').evaluateAll((rows) => rows
  .filter((row) => !/^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(row).backgroundColor))
  .map((row) => row.textContent ?? ''));

const ringed = (page: Page, id?: string): Promise<string[]> => menu(page, id).evaluate((root) => [root, ...root.querySelectorAll('*')]
  .filter((part) => getComputedStyle(part).outlineStyle !== 'none' && parseFloat(getComputedStyle(part).outlineWidth) > 0)
  .map((part) => part.getAttribute('data-blok-testid') ?? part.tagName));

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
  expect(await ringed(page)).toHaveLength(1);
  await expect(menu(page).locator('[data-blok-focused="true"]')).toHaveCSS('outline-style', 'solid');
  expect(await filled(page)).toHaveLength(1);
});

// The browser rings a scroll box that takes the focus after a key, never after a tap.
test('a sheet opened with a key has no ring around its list, only its first row filled', async ({ page }) => {
  await start(page);
  await page.keyboard.press('ControlOrMeta+/');
  await expect(menu(page, 'block-tunes-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
  await expect(menu(page, 'block-tunes-popover').getByRole('menuitem', { name: /Delete/ })).toBeVisible();
  await expect(menu(page, 'block-tunes-popover').locator('[data-blok-focused="true"]')).toHaveCount(1);

  expect(await ringed(page, 'block-tunes-popover')).toEqual([]);
  expect(await filled(page, 'block-tunes-popover')).toHaveLength(1);
});
