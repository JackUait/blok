import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok, showKeyboard, typeOnScreen } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const KEYBOARD_TOP = 844 - 336;

// Not the box on screen: the card is still growing to its size when it is first seen.
const layoutHeight = (row: Locator): Promise<number> => row.evaluate((node) => (node as HTMLElement).offsetHeight);

const startLine = async (page: Page): Promise<Locator> => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }], 0);
  const line = page.locator('[contenteditable="true"]').first();

  await line.tap();
  await showKeyboard(page, 336);

  return line;
};

test('a typed slash filters beside the text, above the keyboard', async ({ page }) => {
  const line = await startLine(page);

  await typeOnScreen(page, '/');
  const menu = page.getByTestId('toolbox-popover');
  const card = menu.locator('[data-blok-popover-container]').first();
  const rows = menu.locator('[data-blok-popover-item]:visible');

  await expect(card).toBeVisible();
  await expect(line).toBeFocused();
  await expect.poll(async () => (await card.boundingBox())?.width).toBeCloseTo(324, 0);
  const box = await card.boundingBox();

  expect(box?.height ?? 999).toBeLessThanOrEqual(211.5);
  expect((box?.y ?? 0) + (box?.height ?? 999)).toBeLessThanOrEqual(KEYBOARD_TOP);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect(await layoutHeight(rows.first())).toBeGreaterThanOrEqual(44);

  await typeOnScreen(page, 'quote');
  await expect(line).toBeFocused();
  await expect.poll(() => rows.count()).toBeLessThan(8);
  await menu.locator('[data-blok-item-name="quote"]:visible').first().tap();
  await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ type }) => type))).toEqual(['quote']);
});

test('the list of pages to mention stays above the keyboard', async ({ page }) => {
  await startLine(page);
  await typeOnScreen(page, '@me');
  const option = page.getByRole('option', { name: /Meadow/ }).first();

  await expect(option).toBeVisible();
  const card = page.locator('[data-blok-popover-container]').filter({ has: option }).first();
  const box = await card.boundingBox();

  expect((box?.y ?? 0) + (box?.height ?? 999)).toBeLessThanOrEqual(KEYBOARD_TOP);
  expect(box?.height ?? 999).toBeLessThanOrEqual(253.5);
  expect(await layoutHeight(option)).toBeGreaterThanOrEqual(44);
});
