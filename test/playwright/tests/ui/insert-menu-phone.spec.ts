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

test('the insert menu is named and shows its blocks as tiles in two columns', async ({ page }) => {
  await start(page);
  await page.getByTestId('plus-button').tap();
  const heading = menu(page).getByText('Heading 1', { exact: true });

  await expect(heading).toBeVisible();
  await expect(menu(page).getByTestId('popover-header-text')).toHaveText('Insert block');

  const tiles = menu(page).locator('[data-blok-popover-item]:not([data-blok-popover-item-html], [data-blok-hidden])');
  const places = await tiles.evaluateAll((all) => all.slice(0, 3).map((tile) => {
    const { x, y, width, height } = tile.getBoundingClientRect();

    return { x, y, width, height };
  }));
  const [first, second, third] = places;

  expect(first).toMatchObject({ x: 16, width: 172, height: 46 });
  expect(second).toMatchObject({ x: 202, y: first.y, width: 172, height: 46 });
  expect(third).toMatchObject({ x: 16, width: 172, height: 46 });
  expect(third.y - first.y).toBeCloseTo(54, 0);
  await expect(heading).toHaveCSS('font-size', '16px');
  await expect(tiles.first()).toHaveCSS('border-radius', '10px');
});

test('a tile puts its block after the line with the caret and closes the sheet', async ({ page }) => {
  await openBlok(page, [
    { id: 'first', type: 'paragraph', data: { text: 'First' } },
    { id: 'last', type: 'paragraph', data: { text: 'Last' } },
  ]);
  await page.locator('[data-blok-id="first"] [contenteditable="true"]').tap();
  await page.getByTestId('plus-button').tap();
  await menu(page).getByText('Heading 1', { exact: true }).tap();

  await expect(menu(page).locator('[data-blok-popover-container]')).toBeHidden();
  await expect(page.locator('[data-blok-element]').nth(1).getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-blok-element]')).toHaveCount(3);
});

test('a narrow phone keeps the long names of tiles inside them', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await start(page);
  await page.getByTestId('plus-button').tap();
  await expect(menu(page).getByText('Heading 1', { exact: true })).toBeVisible();

  const out = await menu(page).locator('[data-blok-popover-sheet-row]').evaluateAll((tiles) => tiles
    .filter((tile) => {
      const name = tile.querySelector('[data-blok-popover-item-title]');

      return name !== null && name.getBoundingClientRect().right > tile.getBoundingClientRect().right;
    })
    .map((tile) => tile.textContent));

  expect(out).toEqual([]);
});

test('the insert menu lists the same blocks after the sheet and the card were both used', async ({ page }) => {
  await start(page);
  const names = (): Promise<(string | null)[]> => menu(page).locator('[data-blok-popover-item]:not([data-blok-popover-item-html])').evaluateAll((items) => items
    .filter((item) => item.getBoundingClientRect().height > 0)
    .map((item) => item.getAttribute('data-blok-item-name')));
  const openSheet = async (): Promise<void> => {
    await page.getByTestId('plus-button').tap();
    await expect(menu(page).getByTestId('popover-header')).toBeVisible();
  };
  const closeMenu = async (): Promise<void> => {
    await page.keyboard.press('Escape');
    await expect(menu(page).locator('[data-blok-popover-container]')).toBeHidden();
  };

  await openSheet();
  const listed = await names();

  expect(listed.length).toBeGreaterThan(5);
  expect(listed.filter((name) => name === 'header-5')).toEqual([]);
  await closeMenu();
  await page.locator('[data-blok-id="empty"] [contenteditable="true"]').tap();
  await typeOnScreen(page, '/');
  await expect(menu(page).getByText('Heading 1', { exact: true })).toBeVisible();
  const typed = await names();

  await closeMenu();
  await page.keyboard.press('Backspace');
  await page.locator('[data-blok-id="empty"] [contenteditable="true"]').tap();
  await openSheet();

  expect({ typed, again: await names() }).toEqual({ typed: listed, again: listed });
});

test('a sheet that closed a while ago is gone when a typed slash opens the card', async ({ page }) => {
  await start(page);
  await page.getByTestId('plus-button').tap();
  await expect(menu(page).getByTestId('popover-header')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(page).locator('[data-blok-popover-container]')).toBeHidden();
  // Until these end the browser keeps the sheet in the top layer, with no width.
  await expect.poll(() => menu(page).evaluate((root) => root.getAnimations({ subtree: true }).length)).toBe(0);
  await page.locator('[data-blok-id="empty"] [contenteditable="true"]').tap();
  await page.evaluate(() => {
    new MutationObserver(() => {
      const menus = document.querySelectorAll('[data-blok-testid="toolbox-popover"]').length;

      document.body.dataset.most = String(Math.max(menus, Number(document.body.dataset.most ?? 0)));
    }).observe(document.body, { childList: true });
  });
  await typeOnScreen(page, '/');
  await expect(page.locator('[data-blok-phone-card]').locator('[data-blok-popover-container]')).toBeVisible();

  expect(await page.evaluate(() => document.body.dataset.most)).toBe('1');
});

test('a block the insert menu hides leaves no empty place between the tiles', async ({ page }) => {
  await start(page);
  await page.getByTestId('plus-button').tap();
  const place = async (name: string): Promise<{ x: number; y: number } | null> => menu(page).getByText(name, { exact: true })
    .evaluate((node) => {
      const { x, y } = (node.closest('[data-blok-popover-item]') ?? node).getBoundingClientRect();

      return { x, y };
    });

  await expect(menu(page).getByText('Heading 4', { exact: true })).toBeVisible();
  await menu(page).locator('[data-blok-popover-container]').evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
  const last = await place('Heading 4');

  // Headings 5 and 6 stand between them, and only a search shows those.
  expect(await place('Bulleted list')).toEqual({ x: 202, y: last?.y });
});
