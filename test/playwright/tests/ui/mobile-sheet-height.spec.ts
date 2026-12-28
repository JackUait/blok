import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, holdForMenu, openBlok, openInsertSheet, showKeyboard } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('the insert sheet stays in the visible space above the keyboard and scrolls inside', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await openInsertSheet(page);

  const popover = page.locator('[data-blok-testid="toolbox-popover"]');
  const sheet = popover.locator('[data-blok-popover-container]').first();
  const items = popover.locator('[data-blok-popover-items]').first();
  const box = (): Promise<{ top: number; bottom: number }> => sheet.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();

    return { top, bottom };
  });

  await expect(sheet).toBeVisible();
  // It slides in from under the window.
  await expect.poll(async () => (await box()).bottom).toBeLessThanOrEqual(844);
  expect((await box()).top).toBeGreaterThanOrEqual(44);

  await showKeyboard(page, 336);
  await expect.poll(async () => (await box()).bottom).toBeLessThanOrEqual(844 - 336);
  expect((await box()).top).toBeGreaterThanOrEqual(44);

  // The last row can be reached.
  await items.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
  const last = await items.locator('[data-blok-item-name]:not([data-blok-hidden])').last().evaluate((node) => node.getBoundingClientRect().bottom);

  expect(last).toBeLessThanOrEqual(844 - 336);

  // The page above the sheet still closes it.
  await page.touchscreen.tap(195, 20);
  await expect(popover).not.toHaveAttribute('data-blok-popover-opened', 'true');
});

test('"Turn into" keeps the width of the block menu and leaves a strip of the page above it', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: 'A line' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await holdForMenu(page, page.locator('[contenteditable="true"]').first());
  const sheet = page.getByTestId('block-tunes-popover').locator('[data-blok-popover-container]').first();

  await expect(sheet).toBeVisible();
  // The sheet opens from a smaller scale, so a box read too early is too narrow.
  await sheet.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
  const menu = await sheet.boundingBox();

  await sheet.locator('[data-blok-item-name="convert-to"]').tap();
  await expect(sheet.locator('[data-blok-convert-item]').first()).toBeVisible();
  const list = await sheet.boundingBox();

  expect(list?.width).toBeCloseTo(menu?.width ?? 0, 0);
  expect(list?.y ?? 0).toBeGreaterThanOrEqual(10);
});
