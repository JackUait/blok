import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

/** innerWidth grows with a page that is too wide, clientWidth does not. */
const extra = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const view of ['table', 'board', 'list', 'gallery'] as const) {
  test(`a database in the ${view} view leaves the page as wide as the window`, async ({ page }) => {
    await openBlok(page, garden(view), 0);
    await expect(page.getByText('Runner bean').first()).toBeVisible();
    expect(await extra(page)).toBe(0);
  });
}

test('a table of four columns does too, also with the caret in a cell', async ({ page }) => {
  await openBlok(page, [{ id: 't', type: 'table', data: { withHeadings: true, content: [['One', 'Two', 'Three', 'Four'], ['a', 'b', 'c', 'd']] } }], 0);
  await expect(page.locator('[data-blok-table-cell]').first()).toBeVisible();
  expect(await extra(page)).toBe(0);
  await page.locator('[data-blok-table-cell]').last().tap();
  expect(await extra(page)).toBe(0);
});

for (const type of ['paragraph', 'header', 'list', 'quote', 'toggle'] as const) {
  test(`the hint of an empty ${type} does not make a narrow page wider`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openBlok(page, [{ id: 'empty', type, data: { text: '' } }]);
    const line = page.locator('[data-blok-id="empty"] [contenteditable="true"]').first();

    await line.tap();
    // A language with longer words.
    await line.evaluate((node) => ['data-placeholder', 'data-blok-placeholder-active']
      .filter((name) => node.hasAttribute(name))
      .forEach((name) => node.setAttribute(name, 'A hint with so many words that no phone can show all of them in one line')));
    expect(await line.evaluate((node) => getComputedStyle(node, '::before').content)).toContain('so many words');
    expect(await extra(page)).toBe(0);
  });
}
