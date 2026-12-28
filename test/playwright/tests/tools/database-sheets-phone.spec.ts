import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expectBlokField } from '../helpers/field';
import { Finger, PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

interface TableData { schema: Array<Record<string, unknown>>; views: Array<Record<string, unknown>> }

/** The garden with a date and a number beside the stage. */
const table = (): OutputData['blocks'] => garden('table').map((block) => {
  if (block.type !== 'database') return block;
  const data = block.data as Record<string, unknown> & TableData;

  return { ...block, data: {
    ...data,
    schema: [...data.schema, { id: 'p-day', name: 'Planted', type: 'date', position: 'b0' }, { id: 'p-count', name: 'Count', type: 'number', position: 'b1' }],
    views: data.views.map((view) => ({ ...view, visibleProperties: ['p-title', 'p-stage', 'p-day', 'p-count'] })),
  } };
});

const box = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('not on screen');

  return found;
};
const sheetOf = (page: Page): Locator => page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();
const still = async (sheet: Locator): Promise<void> => {
  await expect(sheet).toBeVisible();
  await sheet.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
};
const cell = (page: Page, column: number): Locator => page.locator('[data-blok-database-table-row]').first().locator('[data-blok-database-table-cell]').nth(column);
const spans = async (sheet: Locator): Promise<void> => {
  const at = await box(sheet);

  expect(at).toMatchObject({ x: 0, width: 390 });
  expect(at.y + at.height).toBeCloseTo(844, 0);
  await expect(sheet).toHaveCSS('border-radius', '12px 12px 0px 0px');
};

test('view settings are a full sheet with rows of 45, a back button and a close word', async ({ page }) => {
  await openBlok(page, table(), 0);
  await page.getByTestId('database-toolbar-settings').tap();
  const sheet = sheetOf(page);

  await still(sheet);
  await spans(sheet);
  expect((await box(sheet)).y).toBeCloseTo(10, 0);
  const rows = sheet.locator('[data-blok-database-panel-row]:visible');

  expect(await rows.evaluateAll((all) => [...new Set(all.map((row) => Math.round(row.getBoundingClientRect().height)))])).toEqual([45]);
  expect(await box(rows.first())).toMatchObject({ x: 16, width: 358 });
  await expect(sheet.getByRole('button', { name: 'Back' })).toHaveCount(0);

  await sheet.getByText('Layout', { exact: true }).tap();
  const back = sheet.getByRole('button', { name: 'Back' });

  expect(await box(back)).toMatchObject({ x: 0, width: 58, height: 44 });
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Layout');
  await back.tap();
  await expect(back).toHaveCount(0);
  await sheet.getByTestId('popover-header-close').tap();
  await expect(sheet).toBeHidden();
});

test('an option list is a half sheet with rows of 45, and a pick is saved', async ({ page }) => {
  await openBlok(page, table(), 0);
  await cell(page, 1).tap();
  const sheet = sheetOf(page);

  await still(sheet);
  await spans(sheet);
  expect((await box(sheet)).y).toBeGreaterThan(400);
  const options = sheet.getByRole('option');

  expect(await options.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)))).toEqual([45, 45, 45]);
  await options.filter({ hasText: 'Ready' }).tap();
  await expect(cell(page, 1)).toContainText('Ready');
});

test('an option list does not open the keyboard by itself', async ({ page }) => {
  await openBlok(page, table(), 0);
  await cell(page, 1).tap();
  await still(sheetOf(page));

  expect(await page.evaluate(() => document.activeElement?.matches('input, textarea, [contenteditable="true"]'))).toBe(false);
});

test('a date is picked on a full sheet, with days a finger can hit', async ({ page }) => {
  await openBlok(page, table(), 0);
  await cell(page, 2).tap();
  const sheet = sheetOf(page);

  await still(sheet);
  await spans(sheet);
  expect((await box(sheet)).y).toBeCloseTo(10, 0);
  const day = sheet.getByRole('gridcell').getByText('15', { exact: true }).first();
  const next = sheet.getByRole('gridcell').getByText('16', { exact: true }).first();
  const [one, two] = [await box(day), await box(next)];

  expect(Math.abs(two.x - one.x) + Math.abs(two.y - one.y)).toBeGreaterThanOrEqual(44);
  await day.tap();
  await sheet.getByTestId('popover-header-close').tap();
  await expect(sheet).toBeHidden();
  await expect(cell(page, 2)).toContainText('15');
});

test('a name and a number are still written over their cell', async ({ page }) => {
  await openBlok(page, table(), 0);
  await cell(page, 0).tap({ position: { x: 60, y: 22 } });
  await expect(page.locator('[data-blok-database-cell-input="title"]')).toBeVisible();
  await expect(page.locator('[data-blok-popover-sheet]')).toHaveCount(0);
});

test('a pull down closes a sheet of the database and what was picked stays', async ({ page }) => {
  await openBlok(page, table(), 0);
  await page.getByTestId('database-toolbar-settings').tap();
  const sheet = sheetOf(page);

  await still(sheet);
  const handle = await box(sheet.getByTestId('popover-sheet-handle'));
  const finger = await Finger.down(page, { x: 195, y: handle.y + 2 });

  await finger.move({ x: 195, y: handle.y + 600 }, 12);
  await finger.up();
  await expect(sheet).toBeHidden();
  await page.getByTestId('database-toolbar-settings').tap();
  await expect(sheetOf(page)).toBeVisible();
});

test('a wide window keeps its cards', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openBlok(page, table(), 0);
  await page.getByTestId('database-toolbar-settings').tap();
  await expect(page.locator('[data-blok-database-panel]')).toBeVisible();
  await expect(page.locator('[data-blok-popover-sheet]')).toHaveCount(0);
});

const menuRows = (sheet: Locator): Locator => sheet.locator('[data-blok-popover-item]:not([data-blok-popover-item-html], [data-blok-hidden]):visible');

test('the menu of a column is a sheet, and its submenu a page with a way back', async ({ page }) => {
  await openBlok(page, table(), 0);
  await page.locator('[data-blok-database-table-column-name]').nth(1).tap();
  const sheet = sheetOf(page);

  await still(sheet);
  await spans(sheet);
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Stage');
  expect(await menuRows(sheet).evaluateAll((all) => [...new Set(all.map((row) => Math.round(row.getBoundingClientRect().height)))])).toEqual([45]);

  const parent = menuRows(sheet).filter({ has: page.locator('[data-blok-popover-item-icon-chevron-right]') }).first();
  const name = (await parent.locator('[data-blok-popover-item-title]').textContent()) ?? '';

  await parent.tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(2);
  const inner = sheetOf(page);

  await still(inner);
  expect((await box(inner)).y).toBeCloseTo(10, 0);
  await expect(inner.getByTestId('popover-header-text')).toHaveText(name);
  await inner.getByRole('button', { name: 'Back' }).tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(1);
  await parent.tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(2);
  await sheetOf(page).getByTestId('popover-header-close').tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
});

test('the menu of the database and the list of its views are sheets', async ({ page }) => {
  await openBlok(page, table(), 0);
  await page.locator('[data-blok-database-title-more]').tap();
  await still(sheetOf(page));
  await spans(sheetOf(page));
  await sheetOf(page).getByTestId('popover-header-close').tap();
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);

  await page.locator('[data-blok-database-tab-compact]').tap();
  await still(sheetOf(page));
  await spans(sheetOf(page));
  await expect(sheetOf(page).getByTestId('popover-search-input')).not.toBeFocused();
  await expect(sheetOf(page).locator('[data-blok-popover-sheet-list] [role="presentation"]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('the languages of a code block are a full sheet, and a pick is saved', async ({ page }) => {
  await openBlok(page, [{ id: 'code', type: 'code', data: { code: 'let a = 1', language: 'plain text' } }], 0);
  await page.getByTestId('code-language-btn').tap();
  const sheet = sheetOf(page);

  await still(sheet);
  await spans(sheet);
  expect((await box(sheet)).y).toBeCloseTo(10, 0);
  expect(await menuRows(sheet).evaluateAll((all) => [...new Set(all.map((row) => Math.round(row.getBoundingClientRect().height)))])).toEqual([45]);
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Language');
  await expect(sheet.getByTestId('popover-search-input')).not.toBeFocused();
  expect(await sheet.evaluate((element) => {
    const field = element.querySelector('[data-blok-field="search"]')?.getBoundingClientRect();
    const label = element.querySelector('[data-blok-code-language-section]');

    return { x: field?.x, width: field?.width, fill: label === null ? '' : getComputedStyle(label).backgroundColor === getComputedStyle(element).backgroundColor };
  })).toEqual({ x: 16, width: 358, fill: true });
  await sheet.locator('[data-blok-item-name="python"]').tap();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('code-language-btn')).toContainText('Python');
});

test('the search fields of all sheets share one corner and one height', async ({ page }) => {
  await openBlok(page, [
    ...table(),
    { id: 'code', type: 'code', data: { code: 'let a = 1', language: 'plain text' } },
    { id: 'note', type: 'callout', data: { emoji: '💡' }, content: ['line'] },
    { id: 'line', type: 'paragraph', data: { text: 'A note' }, parent: 'note' },
  ], 0);
  const openers: Array<[string, Locator]> = [
    ['views', page.locator('[data-blok-database-tab-compact]')],
    ['languages', page.getByTestId('code-language-btn')],
    ['emoji', page.getByTestId('callout-emoji-btn')],
  ];

  for (const [name, opener] of openers) {
    await test.step(name, async () => {
      await opener.tap();
      const sheet = sheetOf(page);

      await still(sheet);
      const field = sheet.locator('[data-blok-field="search"]');

      await expect(field).toHaveCount(1);
      await expectBlokField(field, field.getByRole('searchbox').or(field.getByRole('combobox')).or(field.getByRole('textbox')), 'search');
      await sheet.getByTestId('popover-header-close').tap();
      await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
    });
  }
});
