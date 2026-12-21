import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { database, mount, view } from '../../fixtures/rounding/database-menus';

/** The alpha of a computed colour, in either rgba() or color(srgb …) form. */
const alphaOf = (color: string): number => {
  const match = /\/\s*([\d.]+)\)$/.exec(color) ?? /rgba\([^)]*,\s*([\d.]+)\)$/.exec(color);

  if (match !== null) return Number(match[1]);

  return color === 'transparent' ? 0 : 1;
};

test.describe('table group header pill', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  // r6-notion-b item 15: Notion's pill takes the row hover fill (0.051), doubled (0.102) while pressed.
  test('hovers with the row fill and darkens while pressed', async ({ page }) => {
    await mount(page, database([view({ groupBy: 'p-stage' })]));
    const label = page.locator('[data-blok-database-table-group-label]').first();
    const fill = (): Promise<number> => label.evaluate((el) => getComputedStyle(el).backgroundColor).then(alphaOf);

    await expect(label).toBeVisible();
    expect(await fill()).toBe(0);

    const box = await label.boundingBox();

    expect(box).not.toBeNull();
    // Notion's pill button: 26 tall, corner 6.
    expect(box?.height).toBeCloseTo(26, 0);
    await expect(label).toHaveCSS('border-radius', '6px');
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;

    await page.mouse.move(x, y);
    await expect.poll(fill).toBeCloseTo(0.051, 2);
    await page.mouse.down();
    await expect.poll(fill).toBeCloseTo(0.102, 2);
    await page.mouse.up();
  });
});
