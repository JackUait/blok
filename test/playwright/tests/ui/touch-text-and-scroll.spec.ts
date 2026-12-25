import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok, paragraphs } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const table = [
  ...paragraphs(1),
  { id: 'table', type: 'table', data: { withHeadings: false, content: [['Rope', 'Paint'], ['Nails', 'Oars']] } },
];
const cell = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-table-cell] [contenteditable="true"]').first();
const field = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-database-cell-input]').first();

test.describe('on a phone', () => {
  test.use(PHONE);

  // iOS Safari zooms the page into a focused field with smaller text.
  test('text being edited in a table or a database is 16px', async ({ page }) => {
    await openBlok(page, table);
    await cell(page).tap();
    await expect(cell(page)).toHaveCSS('font-size', '16px');

    await openBlok(page, garden('table'));
    await page.locator('[data-blok-database-table-row]').filter({ hasText: 'Runner bean' }).getByText('Runner bean').tap();
    await expect(field(page)).toHaveCSS('font-size', '16px');
  });

  // The input is see-through over a copy of its text, so another size moves the caret off its letter.
  test('a link field and the text drawn under it are both 16px', async ({ page }) => {
    await openBlok(page, [{ id: 'embed', type: 'embed', data: {} }]);
    const sizes = await page.locator('[data-blok-tool="embed"] [data-blok-field]').evaluate((node) => ['input', '.blok-media-empty__embed-mirror']
      .map((part) => getComputedStyle(node.querySelector(part) ?? document.body).fontSize));

    expect(sizes).toEqual(['16px', '16px']);
  });

  test('a long press on a board card selects no text', async ({ page }) => {
    await openBlok(page, garden('board'));
    await expect(page.locator('[data-blok-database-card]').first()).toHaveCSS('user-select', 'none');
  });

  for (const [name, blocks] of [['table', table], ['table database', garden('table')]] as const) {
    test(`a page with a ${name} does not scroll sideways`, async ({ page }) => {
      await openBlok(page, [...blocks]);
      await expect(page.locator('[data-blok-table-cell], [data-blok-database-table-row]').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test('with a mouse table text keeps its size, and card text can be selected as before', async ({ page }) => {
  await openBlok(page, table, 100);
  await cell(page).click();
  await expect(cell(page)).toHaveCSS('font-size', '14px');

  await openBlok(page, garden('board'), 100);
  await expect(page.locator('[data-blok-database-card]').first()).not.toHaveCSS('user-select', 'none');
});
