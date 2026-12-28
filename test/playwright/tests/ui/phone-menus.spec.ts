import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, barTool, garden, openBlok } from '../helpers/touch';

test.use(PHONE);
test.beforeAll(() => ensureBlokBundleBuilt());

const sheetOf = (page: Page): Locator => page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();
/** It spans the window, stands on its bottom edge and carries its name. */
const isSheet = async (page: Page, name: string): Promise<Locator> => {
  const sheet = sheetOf(page);

  await expect(sheet).toBeVisible();
  await sheet.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
  const box = await sheet.boundingBox();

  expect(box).toMatchObject({ x: 0, width: 390 });
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(844, 0);
  await expect(sheet.getByTestId('popover-header-text')).toHaveText(name);

  return sheet;
};

test('the menu of a tab', async ({ page }) => {
  await openBlok(page, [
    { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
    { id: 't1', type: 'tab', data: { title: 'Rye' }, parent: 'tabs', content: ['p1'] }, { id: 'p1', type: 'paragraph', data: { text: 'Sow in autumn' }, parent: 't1' },
    { id: 't2', type: 'tab', data: { title: 'Oat' }, parent: 'tabs', content: [] },
  ]);
  await page.getByRole('tab', { name: 'Rye' }).tap();
  const sheet = await isSheet(page, 'Rye');

  await sheet.getByRole('menuitem', { name: 'Rename' }).tap();
  await expect(sheet).toBeHidden();
  await page.keyboard.type('Barley');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Barley' })).toBeVisible();
});

test('the menus of a table row and of its colours', async ({ page }) => {
  await openBlok(page, [{ id: 'grid', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat'], ['Two', 'One']] } }], 40);
  await page.locator('[data-blok-table-cell]').first().tap();
  await page.locator('[data-blok-table-grip-row]').first().tap();
  const sheet = await isSheet(page, 'Rows');

  await sheet.getByRole('menuitem', { name: 'Color' }).tap();
  await isSheet(page, 'Color');
  await sheetOf(page).getByRole('button', { name: 'Back', exact: true }).tap();
  await expect(sheetOf(page).getByTestId('popover-header-text')).toHaveText('Rows');
  await sheetOf(page).getByRole('menuitem', { name: 'Insert below' }).tap();
  await expect(page.locator('[data-blok-table-cell]')).toHaveCount(6);
});

test('the menu of the chosen cells', async ({ page }) => {
  await openBlok(page, [{ id: 'grid', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat'], ['Two', 'One']] } }], 40);
  await page.locator('[data-blok-table-cell]').first().tap();
  await page.locator('[data-blok-table-selection-pill]').tap();
  const sheet = await isSheet(page, 'Table');

  await sheet.getByRole('menuitem', { name: 'Clear contents' }).tap();
  await expect(page.locator('[data-blok-table-cell]').first()).not.toContainText('Rye');
  await expect(page.locator('[data-blok-table-cell]').last()).toContainText('One');
});

test('the choice after a pasted link', async ({ page }) => {
  await openBlok(page, [{ id: 'one', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[data-blok-id="one"] [contenteditable="true"]').tap();
  await page.evaluate(() => {
    const data = new DataTransfer();

    data.setData('text/plain', 'https://example.com/a');
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const sheet = await isSheet(page, 'https://example.com/a');

  await sheet.getByTestId('popover-header-close').tap();
  await expect(sheet).toBeHidden();
  await expect(page.locator('[data-blok-editor] a[href="https://example.com/a"]')).toBeVisible();
});

test('the place a block moves to', async ({ page }) => {
  await openBlok(page, [{ id: 'one', type: 'paragraph', data: { text: 'Water the beans' } }, ...garden('list')]);
  await page.locator('[data-blok-id="one"] [contenteditable="true"]').tap();
  await barTool(page, 'More options').tap();
  await sheetOf(page).getByRole('menuitem', { name: 'Move to' }).tap();
  await expect(sheetOf(page).getByTestId('page-picker-search-input')).toBeVisible();
  const sheet = await isSheet(page, 'Move to');

  // A field with focus would lay the keyboard over the rows.
  await expect(sheet.getByTestId('page-picker-search-input')).not.toBeFocused();
  await sheet.getByRole('option', { name: 'Runner bean' }).tap();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => (await page.evaluate(() => window.blokInstance?.save()))?.blocks.find(({ id }) => id === 'one')?.parent).toBe('row-2');
});
