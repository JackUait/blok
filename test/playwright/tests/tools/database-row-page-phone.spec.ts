import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const openRow = async (page: Page): Promise<Locator> => {
  await openBlok(page, garden('list'), 0);
  await page.locator('[data-blok-database-list-row]').filter({ hasText: 'Runner bean' }).tap();
  const row = page.locator('[data-blok-database-drawer]');

  await expect(row).toBeVisible();

  return row;
};

test('a row opens as a page over the whole window', async ({ page }) => {
  const row = await openRow(page);

  await expect.poll(() => row.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(row.locator('[data-blok-database-drawer-title]')).toHaveCSS('font-size', '28px');
  await expect(row.locator('[data-blok-database-peek-resize]')).toBeHidden();
});

test('its title starts at 26, its values at 154 with over 200 of room', async ({ page }) => {
  const row = await openRow(page);

  await expect.poll(async () => (await row.boundingBox())?.x).toBe(0);
  const start = (node: Element): number => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft);
  const value = row.locator('[data-blok-database-drawer-prop-value]').first();

  expect(await row.locator('[data-blok-database-drawer-title]').evaluate(start)).toBeCloseTo(26, 0);
  expect(await value.evaluate(start)).toBeCloseTo(154, 0);
  expect((await value.boundingBox())?.width ?? 0).toBeGreaterThan(200);
});

test('it stays open when the phone turns, and Back closes it', async ({ page }) => {
  const row = await openRow(page);

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(row).toBeVisible();
  await expect.poll(async () => (await row.boundingBox())?.width).toBeCloseTo(563, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Back', exact: true }).tap();
  await expect(row).toHaveCount(0);
});
