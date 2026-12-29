import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { Finger, PHONE, middleOf, openBlok, paragraphs } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const cellIds = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'];
const table: OutputData['blocks'] = [
  ...paragraphs(4),
  {
    id: 'table',
    type: 'table',
    content: cellIds,
    data: { withHeadings: false, content: ['1', '2', '3'].map(row => [{ blocks: [`a${row}`] }, { blocks: [`b${row}`] }]) },
  },
  ...cellIds.map(id => ({ id, type: 'paragraph', parent: 'table', data: { text: id } })),
  ...Array.from({ length: 40 }, (_, at) => ({ id: `after-${at}`, type: 'paragraph', data: { text: `After ${at}` } })),
];

const rows = (page: Page): Locator => page.locator('[data-blok-table-row]');
const firstColumn = (page: Page): Promise<string[]> => page.locator('[data-blok-table-cell-col="0"]').allTextContents();
const ghost = (page: Page): Locator => page.locator('[data-blok-table-drag-ghost]');
const addRow = (page: Page): Locator => page.locator('[data-blok-table-add-row]');
const cell = (page: Page, text: string): Locator => page.locator('[data-blok-table-cell]', { hasText: text });

const tapBottomOf = async (page: Page, text: string): Promise<void> => {
  const box = await cell(page, text).boundingBox();

  if (box === null) {
    throw new Error(`no cell ${text}`);
  }
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 3);
};

const gripOfFirstRow = async (page: Page): Promise<{ x: number; y: number }> => {
  await cell(page, 'a1').tap();
  const grip = page.locator('[data-blok-table-grip-row="0"]');

  await expect(grip).toHaveCSS('opacity', '1');

  return middleOf(await grip.boundingBox());
};

test('a held row grip moves the row', async ({ page }) => {
  await openBlok(page, table);
  const at = await gripOfFirstRow(page);
  const finger = await Finger.down(page, at);

  await finger.hold();
  await finger.move({ x: at.x, y: at.y + 90 });
  await expect(ghost(page)).toHaveCount(1);
  await expect(page.locator('[data-blok-testid="drag-preview"]')).toHaveCount(0);
  await finger.up();

  await expect.poll(() => firstColumn(page)).toEqual(['a2', 'a3', 'a1']);
});

test('a second finger ends a row drag', async ({ page }) => {
  await openBlok(page, table);
  const at = await gripOfFirstRow(page);
  const finger = await Finger.down(page, at);

  await finger.hold();
  await finger.move({ x: at.x, y: at.y + 90 });
  await expect(ghost(page)).toHaveCount(1);
  await finger.addSecond();
  await expect(ghost(page)).toHaveCount(0);
  await finger.up();

  await expect(ghost(page)).toHaveCount(0);
  await expect(addRow(page)).toHaveCSS('opacity', '0');
  expect(await firstColumn(page)).toEqual(['a1', 'a2', 'a3']);
});

test('a swipe from a row grip moves no row', async ({ page }) => {
  await openBlok(page, table);
  const at = await gripOfFirstRow(page);
  const finger = await Finger.down(page, at);

  await finger.move({ x: at.x, y: at.y - 200 });
  await finger.up();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(ghost(page)).toHaveCount(0);
  await expect(page.locator('[data-blok-popover-opened="true"]')).toHaveCount(0);
  expect(await firstColumn(page)).toEqual(['a1', 'a2', 'a3']);
});

test('a swipe from the add bar scrolls and adds nothing, a held one adds rows', async ({ page }) => {
  await openBlok(page, table);
  await tapBottomOf(page, 'a3');
  await expect(addRow(page)).toHaveCSS('opacity', '1');
  const at = middleOf(await addRow(page).boundingBox());
  const swipe = await Finger.down(page, at);

  await swipe.move({ x: at.x, y: at.y - 200 });
  await swipe.up();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(rows(page)).toHaveCount(3);

  await page.evaluate(() => window.scrollTo(0, 0));
  await tapBottomOf(page, 'a3');
  await expect(addRow(page)).toHaveCSS('opacity', '1');
  const again = middleOf(await addRow(page).boundingBox());
  const held = await Finger.down(page, again);

  await held.hold();
  await held.move({ x: again.x, y: again.y + 120 });
  await held.up();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(3);
});

test('a block dropped under the table by a finger leaves no add bar', async ({ page }) => {
  await openBlok(page, table);
  const grid = await cell(page, 'a3').boundingBox();
  const finger = await Finger.down(page, middleOf(await page.getByText('After 3', { exact: true }).boundingBox()));

  if (grid === null) {
    throw new Error('no table');
  }
  await finger.hold();
  await finger.move({ x: grid.x + 100, y: grid.y + grid.height + 12 });
  await expect(page.locator('[data-blok-interface=blok]')).toHaveAttribute('data-blok-dragging', 'true');
  await finger.up();
  await expect(page.locator('[data-blok-interface=blok]')).not.toHaveAttribute('data-blok-dragging', 'true');

  // The bar would come a frame after the drop: wait past its fade.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
  await expect(addRow(page)).toHaveCSS('opacity', '0');
});
