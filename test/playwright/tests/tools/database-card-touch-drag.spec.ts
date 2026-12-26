import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { Finger, PHONE, garden, middleOf, openBlok, paragraphs } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const card = (page: Page, title: string): Locator => page.locator('[data-blok-database-card]').filter({ hasText: title });
const column = (page: Page, option: string): Locator => page.locator(`[data-blok-database-column][data-option-id="${option}"]`);

test('a held card moves to the next column, and the block that holds the board stays', async ({ page }) => {
  await openBlok(page, [...garden('board'), ...paragraphs(2)]);
  const from = middleOf(await card(page, 'Sunflower').boundingBox());
  const finger = await Finger.down(page, from);

  await finger.hold();
  await expect(page.locator('[data-blok-database-ghost]')).toBeVisible();
  // The next column comes in from the side, then the finger goes over it.
  await finger.move({ x: 370, y: from.y });
  await expect.poll(async () => (await column(page, 'o-bed').boundingBox())?.x ?? 999).toBeLessThan(150);
  await finger.move({ x: 220, y: from.y });
  // The board may have scrolled past the next column by now, or stopped with a gap under the finger.
  const near = await page.locator('[data-blok-database-column]').evaluateAll((columns) => columns
    .filter((one) => one.closest('[data-blok-testid="drag-preview"]') === null)
    .map((one) => {
      const { left, right } = one.getBoundingClientRect();

      return { option: one.getAttribute('data-option-id') ?? '', x: Math.min(Math.max(220, left + 10), right - 10) };
    })
    .sort((one, other) => Math.abs(one.x - 220) - Math.abs(other.x - 220))[0]);
  const under = near.option;

  expect(['o-bed', 'o-pick']).toContain(under);
  await finger.move({ x: near.x, y: from.y });
  await expect(page.locator('[data-blok-interface=blok]')).not.toHaveAttribute('data-blok-dragging', 'true');
  await finger.up();

  await expect(card(page, 'Sunflower')).toHaveCount(1);
  await expect(column(page, under).locator('[data-blok-database-card]').filter({ hasText: 'Sunflower' })).toBeVisible();
  // The release opens neither the card nor its menu.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('the board scrolls while a held card waits at its side', async ({ page }) => {
  await openBlok(page, garden('board'));
  const from = middleOf(await card(page, 'Sunflower').boundingBox());
  const finger = await Finger.down(page, from);

  await finger.hold();
  await finger.move({ x: 366, y: from.y });
  await finger.move({ x: 370, y: from.y }, 4);
  await expect.poll(async () => (await column(page, 'o-pick').boundingBox())?.x ?? 999).toBeLessThan(200);
  await finger.up();
});

const sunflower = (page: Page): Promise<unknown> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks
  .find((block) => block.id === 'row-0')?.data);

const pages = (page: Page): Promise<number> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks
  .filter((block) => block.type === 'page').length ?? 0);

[320, 344, 390].forEach((width) => {
  test.describe(`${width} px wide, on a page that takes cards`, () => {
    let from = { x: 0, y: 0 };
    let bottom = 0;

    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openBlok(page, [...garden('board'), ...paragraphs(6)], 16, {}, true);
      from = middleOf(await card(page, 'Sunflower').boundingBox());
      const box = await page.locator('[data-blok-id="garden"]').boundingBox();

      bottom = (box?.y ?? 0) + (box?.height ?? 0);
    });

    test('a finger that slips below the board while it scrolls keeps the card in the board', async ({ page }) => {
      const finger = await Finger.down(page, from);

      await finger.hold();
      await finger.move({ x: width - 14, y: from.y });
      await finger.move({ x: width - 14, y: bottom + 60 });
      await finger.up();

      await expect(page.locator('[data-blok-database-ghost]')).toHaveCount(0);
      await expect(card(page, 'Sunflower')).toHaveCount(1);
      expect(await pages(page)).toBe(0);
    });

    test('a finger just below the board keeps the card in the board, however long it rests', async ({ page }) => {
      const finger = await Finger.down(page, from);

      await finger.hold();
      await finger.move({ x: width / 2, y: bottom + 16 });
      await finger.hold();
      await finger.up();

      await expect(page.locator('[data-blok-database-ghost]')).toHaveCount(0);
      await expect(card(page, 'Sunflower')).toHaveCount(1);
      expect(await pages(page)).toBe(0);
    });

    test('a finger at rest clearly below the board makes a page, and undo brings back the row as it was', async ({ page }) => {
      const before = await sunflower(page);
      const finger = await Finger.down(page, from);

      await finger.hold();
      await finger.move({ x: width / 2, y: bottom + 40 });
      await finger.hold();
      await finger.up();
      await expect.poll(() => pages(page)).toBe(1);
      await expect(card(page, 'Sunflower')).toHaveCount(0);

      await page.evaluate(() => window.blokInstance?.history.undo());
      await expect(card(page, 'Sunflower')).toHaveCount(1);
      expect(await pages(page)).toBe(0);
      expect(await sunflower(page)).toEqual(before);
    });
  });
});

test('a swipe that starts on a card scrolls and moves no card', async ({ page }) => {
  await openBlok(page, [...garden('board'), ...paragraphs(60)]);
  const from = middleOf(await card(page, 'Sunflower').boundingBox());
  const finger = await Finger.down(page, from);

  await finger.move({ x: from.x, y: from.y - 200 });
  await expect(page.locator('[data-blok-database-ghost]')).toHaveCount(0);
  await finger.up();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
  await expect(column(page, 'o-seed').locator('[data-blok-database-card]').filter({ hasText: 'Sunflower' })).toHaveCount(1);
});

test('a held card goes back when the system takes the touch', async ({ page }) => {
  await openBlok(page, garden('board'));
  const from = middleOf(await card(page, 'Sunflower').boundingBox());
  const finger = await Finger.down(page, from);

  await finger.hold();
  await finger.move({ x: 340, y: from.y });
  await finger.cancel();

  await expect(page.locator('[data-blok-database-ghost]')).toHaveCount(0);
  await expect(column(page, 'o-seed').locator('[data-blok-database-card]').filter({ hasText: 'Sunflower' })).toHaveCount(1);
});

test('a card held and let go opens its menu', async ({ page }) => {
  await openBlok(page, garden('board'));
  const finger = await Finger.down(page, middleOf(await card(page, 'Sunflower').boundingBox()));

  await finger.hold();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await finger.up();

  await expect(page.locator('[data-blok-database-ghost]')).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible();
});

test('a tap still opens the card', async ({ page }) => {
  await openBlok(page, garden('board'));
  await card(page, 'Sunflower').getByText('Sunflower').tap();
  await expect(page.locator('[data-blok-database-drawer-content]').first()).toBeVisible();
});
