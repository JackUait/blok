import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/*
 * Notion's open block menu lies on a full-page backdrop (research/r8-notion.md
 * item 7): a press away does nothing, no drag starts, and the release closes
 * the menu with the block still selected. A release on the menu keeps it open.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const MENU = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

const DATA: OutputData = {
  blocks: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map((text, i) => ({ id: `b${i}`, type: 'paragraph', data: { text } })),
};

const createBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async (data) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();

    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder: 'blok', data });
    await window.blokInstance.isReady;
  }, DATA);
};

const openMenuOnAlpha = async (page: Page): Promise<void> => {
  const alpha = await page.locator('[data-blok-id="b0"]').boundingBox();

  if (!alpha) {
    throw new Error('missing box');
  }
  await page.mouse.move(alpha.x + 40, alpha.y + alpha.height / 2);

  const handle = page.locator(HANDLE);

  await expect(handle).toBeVisible();
  await handle.click();
  await expect(page.locator(MENU)).toBeVisible();
  await expect(page.locator('[data-blok-id="b0"]')).toHaveAttribute('data-blok-selected', 'true');
};

/** A spot on Gamma's line, off the menu card (the card covers the handle column here). */
const gammaSpot = async (page: Page): Promise<{ x: number; y: number }> => {
  const gamma = await page.locator('[data-blok-id="b2"] [contenteditable="true"]').boundingBox();
  const menu = await page.locator(MENU).boundingBox();

  if (!gamma || !menu) {
    throw new Error('missing box');
  }

  return { x: Math.max(gamma.x + 20, menu.x + menu.width + 20), y: gamma.y + gamma.height / 2 };
};

const order = async (page: Page): Promise<string[]> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(block => block.id ?? '') ?? []);

test.describe('block menu backdrop', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    await createBlok(page);
  });

  test('a press on another block drags nothing; the release closes the menu and keeps the block selected', async ({ page }) => {
    await openMenuOnAlpha(page);
    const spot = await gammaSpot(page);
    const epsilon = await page.locator('[data-blok-id="b4"]').boundingBox();

    if (!epsilon) {
      throw new Error('missing box');
    }

    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    // Nothing happens at the press.
    await expect(page.locator(MENU)).toBeVisible();
    await expect(page.locator('[data-blok-id="b0"]')).toHaveAttribute('data-blok-selected', 'true');

    await page.mouse.move(700, epsilon.y + epsilon.height - 6, { steps: 12 });
    await expect(page.locator('[data-drop-indicator]')).toHaveCount(0);
    await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(0);

    await page.mouse.up();
    await expect(page.locator(MENU)).toHaveCount(0);
    await expect(page.locator('[data-blok-id="b0"]')).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator('[data-blok-id="b2"]')).not.toHaveAttribute('data-blok-selected', 'true');
    expect(await order(page)).toEqual(['b0', 'b1', 'b2', 'b3', 'b4']);
  });

  test('a press away released over the menu keeps the menu open', async ({ page }) => {
    await openMenuOnAlpha(page);
    const spot = await gammaSpot(page);
    const menu = await page.locator(MENU).boundingBox();

    if (!menu) {
      throw new Error('missing box');
    }

    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(menu.x + menu.width / 2, menu.y + menu.height / 2, { steps: 8 });
    await page.mouse.up();

    await expect(page.locator(MENU)).toBeVisible();
    await expect(page.locator('[data-blok-id="b0"]')).toHaveAttribute('data-blok-selected', 'true');
  });

  test('a right press away does nothing either: no word selection, no inline toolbar, and the release closes the menu', async ({ page }) => {
    await openMenuOnAlpha(page);
    const spot = await gammaSpot(page);

    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down({ button: 'right' });
    await expect(page.locator(MENU)).toBeVisible();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');

    await page.mouse.up({ button: 'right' });
    await expect(page.locator(MENU)).toHaveCount(0);
    await expect(page.locator('[data-blok-id="b0"]')).toHaveAttribute('data-blok-selected', 'true');
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await expect(page.locator('[data-blok-interface="inline-toolbar"]').getByRole('button').first()).toBeHidden();
  });
});
