import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const extra = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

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
