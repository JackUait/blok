import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, middleOf, openBlok } from '../helpers/touch';

/** The plants, with a title column `width` wide. */
const gardenWithTitle = (width: number): ReturnType<typeof garden> => garden('table').map((block) => (block.type !== 'database' ? block : {
  ...block,
  data: {
    ...block.data,
    views: [{
      id: 'v1', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['p-title', 'p-stage'],
      properties: [{ id: 'p-title', visible: true, width }, { id: 'p-stage', visible: true }],
    }],
  },
}));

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

  test('one tap opens the row while its title is edited, and keeps what was typed', async ({ page }) => {
    await openBlok(page, garden('table'));
    const row = page.locator('[data-blok-database-table-row]').filter({ hasText: 'Runner bean' });

    await row.getByText('Runner bean').tap();
    const input = page.locator('[data-blok-database-cell-input]');

    await expect(input).toBeFocused();
    await input.fill('Broad bean');
    const open = middleOf(await page.locator('[data-row-id="row-2"] [data-blok-database-table-open]').boundingBox());

    await page.touchscreen.tap(open.x, open.y);
    await expect(input).toHaveCount(0);
    await expect(page.locator('[data-blok-database-drawer-title]')).toHaveValue('Broad bean');
  });

  test('right to left: the editor ends before the button on its own side', async ({ page }) => {
    await openBlok(page, garden('table'));
    await page.evaluate(async () => {
      // The row's handles stand outside the table. Only a right-to-left page keeps them from widening it.
      document.documentElement.dir = 'rtl';
      await window.blokInstance?.i18n.update({ direction: 'rtl' });
    });
    const cell = page.locator('[data-row-id="row-2"] [data-blok-database-table-cell][data-type="title"]');
    const button = cell.locator('[data-blok-database-table-open]');
    const input = page.locator('[data-blok-database-cell-input]');

    await expect.poll(async () => {
      const [outer, inner] = [await cell.boundingBox(), await button.boundingBox()];

      return outer !== null && inner !== null && Math.abs(inner.x - outer.x) <= 1;
    }).toBe(true);
    await cell.getByText('Runner bean').tap();
    await expect(input).toBeFocused();
    await input.fill('Broad bean');
    const open = middleOf(await button.boundingBox());

    expect(open.x).toBeGreaterThan(0);
    await page.touchscreen.tap(open.x, open.y);
    await expect(input).toHaveCount(0);
    await expect(page.locator('[data-blok-database-drawer-title]')).toHaveValue('Broad bean');
  });

  test('a 120px title column: the editor covers the button, one tap elsewhere closes it, the next opens the row', async ({ page }) => {
    await openBlok(page, gardenWithTitle(120));
    const cell = page.locator('[data-row-id="row-2"] [data-blok-database-table-cell][data-type="title"]');
    const button = cell.locator('[data-blok-database-table-open]');
    const input = page.locator('[data-blok-database-cell-input]');
    const drawerTitle = page.locator('[data-blok-database-drawer-title]');

    expect((await cell.boundingBox())?.width).toBe(120);
    const title = await cell.boundingBox();
    const open = middleOf(await button.boundingBox());

    await page.touchscreen.tap((title?.x ?? 0) + 20, open.y);
    await expect(input).toBeFocused();
    await input.fill('Broad bean');
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-blok-popover]') !== null, open)).toBe(true);

    await page.touchscreen.tap(195, 780);
    await expect(input).toHaveCount(0);
    await expect(drawerTitle).toHaveCount(0);
    await expect(cell).toContainText('Broad bean');

    await button.tap();
    await expect(drawerTitle).toHaveValue('Broad bean');
  });
});

test('with a mouse it stays hidden until the row is hovered', async ({ page }) => {
  await openBlok(page, garden('table'), 100);
  const row = page.locator('[data-blok-database-table-row]').filter({ hasText: 'Runner bean' });

  await expect(row.locator('[data-blok-database-table-open]')).toBeHidden();
  await row.hover();
  await expect(row.locator('[data-blok-database-table-open]')).toBeVisible();
});
