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

type Block = OutputData['blocks'][number];

/** The database block with a change to its one view. */
const withView = (block: Block, change: Record<string, unknown>): Block => {
  const data = block.data as Record<string, unknown> & { views: Array<Record<string, unknown>> };

  return { ...block, data: { ...data, views: data.views.map((view) => ({ ...view, ...change })) } };
};

/** The garden with one long name, and a width of its own on one column when asked. */
const rows = (type: 'board' | 'table' | 'list' | 'gallery', width?: number): OutputData['blocks'] => garden(type).map((block) => {
  if (block.id === 'row-2') {
    const data = block.data as Record<string, unknown> & { properties: Record<string, unknown> };

    return { ...block, data: { ...data, title: LONG, properties: { ...data.properties, 'p-title': LONG } } };
  }
  if (block.type !== 'database' || width === undefined) return block;

  return withView(block, { properties: [{ id: 'p-title', visible: true }, { id: 'p-stage', visible: true, width }] });
});

/** The garden with a planting day on three rows: two on 9 October, one over three days. */
const dated = (type: 'calendar' | 'timeline'): OutputData['blocks'] => {
  const days: Record<string, string> = { 'row-0': '2026-10-09', 'row-1': '2026-10-09', 'row-3': '2026-10-13/2026-10-15' };

  return garden('table').map((block) => {
    const data = block.data as { schema: unknown[]; properties: Record<string, unknown> };

    if (block.type === 'database') {
      const dates = { id: 'p-day', name: 'Planted', type: 'date', position: 'z0' };

      return withView({ ...block, data: { ...data, schema: [...data.schema, dates] } }, { type, dateProperty: 'p-day' });
    }
    const day = days[block.id ?? ''];

    return day === undefined ? block : { ...block, data: { ...data, properties: { ...data.properties, 'p-day': day } } };
  });
};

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
  // The view is drawn anew, so a cell may be gone for a moment.
  await expect.poll(async () => (await cells.nth(0).boundingBox())?.width).toBe(280);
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

test('calendar: weeks of 60 with a dot for the pages of a day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-09T12:00:00'));
  await openBlok(page, dated('calendar'), 0);
  const day = (iso: string): Locator => page.locator(`[data-blok-database-calendar-day][data-day="${iso}"]`);
  const dot = '[data-blok-database-calendar-dot]';

  expect((await box(day('2026-10-09'))).height).toBe(60);
  await expect(page.locator('[data-blok-database-calendar-title]')).toHaveCSS('font-size', '16px');
  await expect(page.locator('[data-blok-database-calendar-event]')).toHaveCount(0);
  await expect(page.locator('[data-blok-database-calendar-add]')).toHaveCount(0);
  await expect(page.locator(dot)).toHaveCount(4);
  await expect(day('2026-10-09').locator(dot)).toHaveAttribute('aria-label', '2 pages');
  await expect(day('2026-10-14').locator(dot)).toHaveAttribute('aria-label', 'Sweet basil');
  const cell = await box(day('2026-10-08'));
  const number = await box(day('2026-10-08').locator('[data-blok-database-calendar-day-number]'));

  expect(Math.abs(number.x + number.width / 2 - (cell.x + cell.width / 2))).toBeLessThanOrEqual(1);
  await expect(day('2026-10-10')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await pageScrolls(page)).toBe(false);
});

test('calendar: a tap on a day shows its pages, the next day, and a new page', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-09T12:00:00'));
  await openBlok(page, dated('calendar'), 0);
  const panel = page.getByTestId('database-calendar-day-pages');

  await page.locator('[data-blok-database-calendar-day][data-day="2026-10-13"]').tap();
  await expect(panel).toContainText('October 13');
  await expect(panel.getByRole('button', { name: 'Sweet basil' })).toBeVisible();
  await panel.getByRole('button', { name: 'Next', exact: true }).tap();
  await expect(panel).toContainText('October 14');
  await panel.getByRole('button', { name: 'Previous', exact: true }).tap();
  await panel.getByRole('button', { name: 'Previous', exact: true }).tap();
  await expect(panel).toContainText('October 12');
  await expect(panel.getByRole('button', { name: 'Sweet basil' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'New page' }).tap();
  await expect(panel).toBeHidden();
  await expect.poll(async () => JSON.stringify(await page.evaluate(() => window.blokInstance?.save()))).toContain('"2026-10-12"');
});

test('calendar: a window that gets wide shows the names again', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-09T12:00:00'));
  await openBlok(page, dated('calendar'), 0);
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(page.locator('[data-blok-database-calendar-event]')).toHaveCount(3);
  await expect(page.locator('[data-blok-database-calendar-dot]')).toHaveCount(0);
});

test('timeline: rows of 44 with bars of 42, and no side table', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-09T12:00:00'));
  await openBlok(page, dated('timeline').map((block) => block.type === 'database' ? withView(block, { showTimelineTable: true }) : block), 0);
  const lanes = page.locator('[data-blok-database-timeline-row]');
  const bars = page.locator('[data-blok-database-timeline-bar]');
  const [first, second] = [await box(lanes.nth(0)), await box(lanes.nth(1))];

  expect(second.y - first.y).toBe(44);
  const bar = await box(bars.nth(1));

  expect(bar.height).toBe(42);
  expect(bar.y - second.y).toBe(1);
  await expect(bars.first()).toHaveCSS('border-radius', '10px');
  await expect(page.locator('[data-blok-database-timeline-table-toggle], [data-blok-database-timeline-table]')).toHaveCount(0);
  expect((await box(page.locator('[data-blok-database-timeline-new-lane]'))).height).toBe(44);
  expect(await pageScrolls(page)).toBe(false);
  expect(JSON.stringify(await page.evaluate(() => window.blokInstance?.save()))).toContain('"showTimelineTable":true');
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(page.locator('[data-blok-database-timeline-table]')).toBeVisible();
  expect((await box(bars.first())).height).toBe(34);
});

test('pages without a date: a sign and their number, so the name of the view stays whole', async ({ page }) => {
  await openBlok(page, dated('calendar'), 0);
  const button = page.getByTestId('database-toolbar-no-date');
  const name = page.locator('[data-blok-database-tab-compact]').getByText('View', { exact: true });

  await expect(button).toHaveText('1');
  await expect(button).toHaveAccessibleName('No date (1)');
  expect(await name.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await button.tap();
  await expect(page.getByTestId('database-no-date')).toContainText('Runner bean');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(button).toHaveText('No date (1)');
});
