import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

interface Box { x: number; y: number; width: number; height: number }

const box = async (target: Locator): Promise<Box> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('not on screen');

  return found;
};
const still = (sheet: Locator): Promise<unknown> =>
  sheet.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
const openMenu = async (page: Page): Promise<Locator> => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: 'A line' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await page.getByTestId('settings-toggler').tap();
  const sheet = page.getByTestId('block-tunes-popover').locator('[data-blok-popover-container]').first();

  await expect(sheet).toBeVisible();
  await still(sheet);

  return sheet;
};
const rows = (sheet: Locator): Locator => sheet.locator('[data-blok-popover-item]:not([data-blok-popover-item-html], [data-blok-hidden])');

test('the block menu is a half sheet from edge to edge, with a handle, its name and a close word', async ({ page }) => {
  const sheet = await openMenu(page);
  const at = await box(sheet);

  expect(at).toMatchObject({ x: 0, width: 390 });
  expect(at.y + at.height).toBeCloseTo(844, 0);
  expect(at.y / 844).toBeGreaterThanOrEqual(0.5);
  await expect(sheet).toHaveCSS('border-radius', '12px 12px 0px 0px');

  const handle = await box(sheet.getByTestId('popover-sheet-handle'));

  expect(handle).toMatchObject({ width: 38, height: 5 });
  expect(handle.x + handle.width / 2).toBeCloseTo(195, 0);
  expect(handle.y - at.y).toBeCloseTo(6, 0);

  const head = sheet.getByTestId('popover-header');
  const name = head.getByTestId('popover-header-text');

  expect((await box(head)).height).toBe(44);
  await expect(name).toHaveText('Actions');
  await expect(name).toHaveCSS('font-size', '16px');
  const named = await box(name);

  expect(named.x + named.width / 2).toBeCloseTo(195, 0);
  await expect(head.getByTestId('popover-header-back-button')).toHaveCount(0);
  const close = head.getByRole('button', { name: 'Close' });

  expect((await box(close)).height).toBe(44);
  await close.tap();
  await expect(sheet).toBeHidden();
});

test('rows of 45 stand in cards 16 from the edges, 16 apart', async ({ page }) => {
  const sheet = await openMenu(page);
  const first = rows(sheet).first();
  const at = await box(first);

  expect(at).toMatchObject({ x: 16, width: 358, height: 45 });
  await expect(first).toHaveCSS('border-start-start-radius', '10px');
  const icon = await box(first.locator('[data-blok-popover-item-icon] svg').first());
  const label = await box(first.locator('[data-blok-popover-item-title]'));

  expect(icon.x).toBeCloseTo(29, 0);
  expect(icon.width).toBe(20);
  expect(label.x).toBeCloseTo(62, 0);
  await expect(first.locator('[data-blok-popover-item-title]')).toHaveCSS('font-size', '17px');
  await expect(first.locator('[data-blok-popover-item-title]')).toHaveCSS('font-weight', '400');

  const boxes = await rows(sheet).evaluateAll((nodes) => nodes.map((node) => {
    const { top, bottom } = node.getBoundingClientRect();

    return { top, bottom, last: getComputedStyle(node).borderEndEndRadius === '10px' };
  }));
  const steps = boxes.slice(1).map((next, index) => ({ gap: Math.round(next.top - boxes[index].bottom), apart: boxes[index].last }));

  expect(steps.filter(({ apart }) => apart).map(({ gap }) => gap)).toContain(16);
  expect(steps.filter(({ apart }) => !apart).every(({ gap }) => gap === 0)).toBe(true);
  await expect(sheet.locator('[data-blok-popover-item-secondary-title]:visible')).toHaveCount(0);
});

test('delete is red at rest', async ({ page }) => {
  const sheet = await openMenu(page);
  const [remove, other] = await Promise.all(['delete', 'convert-to'].map((name) =>
    sheet.locator(`[data-blok-item-name="${name}"] [data-blok-popover-item-title]`).evaluate((node) => getComputedStyle(node).color)));

  expect(remove).not.toBe(other);
});

test('a list inside opens over the full height with a back button, and goes back', async ({ page }) => {
  const sheet = await openMenu(page);

  await sheet.locator('[data-blok-item-name="convert-to"]').tap();
  await expect(sheet.locator('[data-blok-convert-item]').first()).toBeVisible();
  await still(sheet);
  expect((await box(sheet)).y).toBeCloseTo(10, 0);
  const back = sheet.getByRole('button', { name: 'Back' });

  expect(await box(back)).toMatchObject({ x: 0, width: 58, height: 44 });
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Turn into');
  await back.tap();
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Actions');
  await expect(back).toHaveCount(0);
});

for (const [theme, strength] of [['light', '0.2'], ['dark', '0.5']] as const) {
  test(`the page behind goes darker by ${strength} in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openMenu(page);
    const overlay = page.getByTestId('block-tunes-popover').getByTestId('popover-overlay');

    const paint = await overlay.evaluate((node) => getComputedStyle(node).backgroundColor);

    expect(paint).toMatch(new RegExp(`[ ,]${strength}\\)$`));
    await expect(overlay).toHaveCSS('opacity', '1');
  });
}
