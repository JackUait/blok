import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, holdForMenu, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('a question opened by a tap has buttons for a finger and shows no focus ring', async ({ page }) => {
  await openBlok(page, garden('table'), 80);
  await page.locator('[data-blok-database-title]').tap();
  await holdForMenu(page, page.locator('[data-blok-database-title]'));
  await page.getByTestId('block-tunes-popover').locator('[data-blok-item-name="delete"]').tap();

  const buttons = page.getByRole('alertdialog').getByRole('button');

  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    // The layout height: the open motion scales the box.
    expect(await button.evaluate((one) => (one as HTMLElement).offsetHeight)).toBe(44);
    await expect(button).toHaveCSS('box-shadow', 'none');
    await expect(button).toHaveCSS('outline-style', 'none');
  }
  await expect(buttons.first()).toBeFocused();
});
