import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

interface ViewsData { views: Array<Record<string, unknown>> }

const views = (count: number): OutputData['blocks'] => garden('table').map((block) => {
  if (block.type !== 'database') return block;
  const data = block.data as Record<string, unknown> & ViewsData;
  const [first] = data.views;

  return { ...block, data: { ...data, views: Array.from({ length: count }, (_, at) => ({ ...first, id: `v${at + 1}`, name: `View ${at + 1}`, position: `a${at}` })) } };
});

const bar = (page: Page): Locator => page.locator('[data-blok-database-view-bar]');
const tool = (page: Page, name: string): Locator => page.getByTestId(`database-toolbar-${name}`);
const box = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('not on screen');

  return found;
};

for (const count of [1, 4]) {
  test(`${count} views: the open view, search, filter, settings and new share one row in this order`, async ({ page }) => {
    await openBlok(page, views(count), 0);
    const pill = bar(page).locator('[data-blok-database-tab-compact]');

    await expect(pill).toHaveText('View 1');
    await expect(pill).toHaveCSS('font-size', '15px');
    expect((await box(pill)).height).toBe(36);
    const parts = [pill, tool(page, 'search'), tool(page, 'filter'), tool(page, 'settings'), tool(page, 'new'), tool(page, 'new-menu')];
    const boxes = await Promise.all(parts.map(box));

    for (const part of boxes) {
      expect(part.y + part.height / 2).toBeCloseTo(boxes[0].y + 18, 0);
    }
    for (const [at, part] of boxes.slice(1).entries()) {
      expect(part.x).toBeGreaterThanOrEqual(boxes[at].x + boxes[at].width);
    }
    for (const part of boxes.slice(1, 4)) {
      expect(part).toMatchObject({ width: 32, height: 32 });
    }
    expect(boxes[4]).toMatchObject({ width: 32, height: 32 });
    expect(boxes[0].x).toBeGreaterThanOrEqual(24);
    expect(boxes[5].x + boxes[5].width).toBeLessThanOrEqual(366);
    await expect(tool(page, 'new')).toHaveAccessibleName('New');
    for (const name of ['sort', 'full-page', 'minimize']) await expect(tool(page, name)).toBeHidden();
  });
}

test('the arrow after the name opens the menu of the database', async ({ page }) => {
  await openBlok(page, views(1), 0);
  const arrow = page.locator('[data-blok-database-title-more]');

  await expect(arrow).toHaveCSS('opacity', '1');
  await arrow.tap();
  await expect(page.locator('[data-blok-item-name="database-title-duplicate"], [data-blok-item-name="database-title-edit"]').first()).toBeVisible();
});

for (const count of [1, 4]) {
  test(`${count} views: a reader opens the database from the arrow after the name`, async ({ page }) => {
    await openBlok(page, views(count), 0);
    await page.evaluate(() => window.blokInstance?.readOnly.set(true));
    const arrow = page.locator('[data-blok-database-title-more]');

    await expect(arrow).toBeVisible();
    await expect(arrow).toHaveCSS('opacity', '1');
    await arrow.tap();
    await expect(page.locator('[data-blok-item-name^="database-title-"]')).toHaveCount(1);
    await page.locator('[data-blok-item-name="database-title-view-database"]').tap();
    await expect(page.locator('[data-blok-database-full-open]')).toHaveCount(1);
    await expect(arrow).toBeHidden();
  });
}

test('an open search takes the row, and leaves it when it closes empty', async ({ page }) => {
  await openBlok(page, views(2), 0);
  await tool(page, 'search').tap();
  const field = page.getByTestId('database-search-input');

  await expect(field).toBeFocused();
  await expect(tool(page, 'search')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(bar(page).locator('[data-blok-database-tab-compact]')).toBeHidden();
  await expect(tool(page, 'settings')).toBeHidden();
  await expect(tool(page, 'new')).toBeHidden();
  await expect.poll(async () => (await box(field)).width).toBeGreaterThan(280);
  await field.blur();
  await expect(field).toHaveCount(0);
  await expect(tool(page, 'settings')).toBeVisible();
});

test('a toolbar folded away on a computer shows on a phone', async ({ page }) => {
  await openBlok(page, views(2).map((block) => block.type === 'database'
    ? { ...block, data: { ...block.data, views: (block.data as Record<string, unknown> & ViewsData).views.map((view) => ({ ...view, toolbarMinimized: true })) } }
    : block), 0);

  await expect(tool(page, 'search')).toBeVisible();
  await expect(tool(page, 'new')).toBeVisible();
  await expect(tool(page, 'expand')).toBeHidden();
});

test('a wider window brings the title row back, and a phone the bar', async ({ page }) => {
  await openBlok(page, views(1), 0);
  await expect(bar(page)).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(bar(page)).toBeHidden();
  await expect(page.locator('[data-blok-database-title-row] [data-blok-database-view-toolbar]')).toBeVisible();
  await expect(tool(page, 'new')).toHaveText('New');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar(page).locator('[data-blok-database-tab-compact]')).toBeVisible();
});
