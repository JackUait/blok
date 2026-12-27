import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const LONG = 'Runner bean with a long name that needs more room than the row has';

/** The garden with one long name, and a width of its own on one column when asked. */
const rows = (type: 'board' | 'table' | 'list' | 'gallery', width?: number): OutputData['blocks'] => garden(type).map((block) => {
  if (block.id === 'row-2') return { ...block, data: { ...block.data, title: LONG, properties: { ...block.data.properties, 'p-title': LONG } } };
  if (block.type !== 'database' || width === undefined) return block;

  return { ...block, data: { ...block.data, views: block.data.views.map((view: object) => ({ ...view, properties: [{ id: 'p-title', visible: true }, { id: 'p-stage', visible: true, width }] })) } };
});

const box = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('not on screen');

  return found;
};
const px = (target: Locator, names: string[]): Promise<string[]> =>
  target.evaluate((node, props) => props.map((name) => getComputedStyle(node).getPropertyValue(name)), names);
const pageScrolls = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test('table: rows of 45, the name 180 and the next column 120', async ({ page }) => {
  await openBlok(page, rows('table'), 0);
  const cells = page.locator('[data-blok-database-table-row]').first().locator('[data-blok-database-table-cell]');

  expect((await box(page.locator('[data-blok-database-table-header]'))).height).toBe(36);
  expect(await box(cells.nth(0))).toMatchObject({ width: 180, height: 45 });
  expect(await box(cells.nth(1))).toMatchObject({ width: 120, height: 45 });
  expect((await box(page.locator('[data-blok-database-table-row]').nth(2))).height).toBe(45);
  expect(await px(cells.nth(0), ['font-size', 'line-height'])).toEqual(['16px', '20px']);
  expect((await box(cells.nth(1).locator('[data-blok-database-option-pill]'))).height).toBe(24);
  await expect(page.locator('[data-blok-database-table-column-name]').first()).toHaveCSS('font-size', '15px');
  const saved = JSON.stringify(await page.evaluate(() => window.blokInstance?.save()));

  expect(saved).toContain('Runner bean');
  expect(saved).not.toContain('"width"');
});

test('table: a saved width stays, and a wide window has its own widths', async ({ page }) => {
  await openBlok(page, rows('table', 230), 0);
  const cells = page.locator('[data-blok-database-table-row]').first().locator('[data-blok-database-table-cell]');

  expect((await box(cells.nth(1))).width).toBe(230);
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect.poll(async () => (await box(cells.nth(0))).width).toBe(280);
  expect(await box(cells.nth(1))).toMatchObject({ width: 230, height: 38 });
});

test('table: the editor of a name covers its cell, with the words in the same place', async ({ page }) => {
  await openBlok(page, rows('table'), 0);
  const cell = page.locator('[data-blok-database-table-row]').first().locator('[data-blok-database-table-cell]').first();
  const at = await box(cell);

  await cell.tap({ position: { x: 60, y: 22 } });
  const input = page.locator('[data-blok-database-cell-input="title"]');
  const editor = await box(input);

  expect(editor.y).toBeLessThanOrEqual(at.y);
  expect(editor.y + editor.height).toBeGreaterThanOrEqual(at.y + at.height);
  expect(await px(input, ['font-size', 'line-height'])).toEqual(['16px', '20px']);
  const top = await input.evaluate((node) => node.getBoundingClientRect().top + parseFloat(getComputedStyle(node).paddingTop));

  expect(top).toBeCloseTo(at.y + 12, 0);
});

test('board: names of 17, values of 14, cards 10 apart, a new page 52 high', async ({ page }) => {
  await openBlok(page, rows('board'), 0);
  const column = page.locator('[data-blok-database-column]').filter({ has: page.getByText('Plum tomato') });
  const cards = column.locator('[data-blok-database-card]');

  expect(await px(cards.nth(0).locator('[data-blok-database-card-title]'), ['font-size', 'line-height'])).toEqual(['17px', '25.5px']);
  expect(await px(cards.nth(0).locator('[data-blok-database-card-property]').first(), ['font-size', 'line-height', 'min-height'])).toEqual(['14px', '21px', '30px']);
  const [first, second] = [await box(cards.nth(0)), await box(cards.nth(1))];

  expect(second.y - first.y - first.height).toBeCloseTo(10, 1);
  const add = column.locator('[data-blok-database-add-card]');

  expect((await box(add)).height).toBe(52);
  await expect(add).toHaveCSS('font-size', '17px');
  expect(await pageScrolls(page)).toBe(false);
});

test('gallery: one card in a row, names of 17, values of 14', async ({ page }) => {
  await openBlok(page, rows('gallery'), 0);
  const cards = page.locator('[data-blok-database-gallery-card]');

  expect(await px(cards.nth(0).locator('[data-blok-database-gallery-title]'), ['font-size', 'line-height'])).toEqual(['17px', '25.5px']);
  expect(await px(cards.nth(0).locator('[data-blok-database-card-property], [data-blok-database-gallery-property]').first(), ['font-size', 'line-height'])).toEqual(['14px', '21px']);
  await expect(cards.nth(0).locator('[data-blok-database-option-pill]')).toHaveCSS('font-size', '14px');
  const [first, second] = [await box(cards.nth(0)), await box(cards.nth(1))];

  expect(second.x).toBe(first.x);
  expect(second.y - first.y - first.height).toBeCloseTo(16, 1);
});

test('list: the name on one line, its values under it', async ({ page }) => {
  await openBlok(page, rows('list'), 0);
  const row = page.locator('[data-blok-database-list-row]').filter({ hasText: LONG });
  const name = row.locator('[data-blok-database-list-row-title]');
  const value = row.locator('[data-blok-database-list-row-property]').first();

  expect((await box(row)).height).toBe(74);
  expect(await px(name, ['font-size', 'line-height'])).toEqual(['16px', '24px']);
  expect((await box(name)).width).toBeGreaterThan(250);
  expect((await box(value)).y).toBeGreaterThanOrEqual((await box(name)).y + 24);
  expect((await box(value.locator('[data-blok-database-option-pill]'))).x).toBeCloseTo((await box(name)).x, 0);
  expect((await box(value)).x + (await box(value)).width).toBeLessThanOrEqual(364);
  expect(await pageScrolls(page)).toBe(false);
});

test('list: a name alone is one line of 36', async ({ page }) => {
  await openBlok(page, rows('list').map((block) => block.type === 'database-row' ? { ...block, data: { ...block.data, properties: { 'p-title': block.data.title } } } : block), 0);

  expect((await box(page.locator('[data-blok-database-list-row]').first())).height).toBe(36);
});

test('a wide window keeps its sizes', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openBlok(page, rows('list'), 0);
  const row = page.locator('[data-blok-database-list-row]').first();

  expect((await box(row)).height).toBe(30);
  await expect(row.locator('[data-blok-database-list-row-title]')).toHaveCSS('font-size', '14px');
});
