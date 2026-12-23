import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('without hover', () => {
  test.use(PHONE);

  test('every row shows its Open button, clear of the title, and the first tap opens the row', async ({ page }) => {
    await openBlok(page, garden('table'));
    const row = page.locator('[data-blok-database-table-row]').filter({ hasText: 'Runner bean' });
    const open = row.locator('[data-blok-database-table-open]');

    await expect(open).toBeVisible();
    const overlap = await open.evaluate((button) => {
      const range = document.createRange();
      const title = button.parentElement?.querySelector('[data-blok-database-table-cell-text], [data-blok-database-title]') ?? button.previousElementSibling;

      if (title === null) {
        throw new Error('no title');
      }
      range.selectNodeContents(title);

      return Math.min(range.getBoundingClientRect().right, title.getBoundingClientRect().right) - button.getBoundingClientRect().left;
    });

    expect(overlap).toBeLessThanOrEqual(0);
    await open.tap();
    await expect(page.locator('[data-blok-database-cell-input]')).toHaveCount(0);
    await expect(page.locator('[data-blok-database-drawer-content]').first()).toBeVisible();
  });
});

test('with a mouse it stays hidden until the row is hovered', async ({ page }) => {
  await openBlok(page, garden('table'), 100);
  const row = page.locator('[data-blok-database-table-row]').filter({ hasText: 'Runner bean' });

  await expect(row.locator('[data-blok-database-table-open]')).toBeHidden();
  await row.hover();
  await expect(row.locator('[data-blok-database-table-open]')).toBeVisible();
});
