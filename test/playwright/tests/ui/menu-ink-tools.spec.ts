/**
 * Tool menus line up on what the eye sees: drawing ink and text, not boxes.
 * Covers the video settings card. Menus line up on boxes now (menu-geometry-law.spec.ts).
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const VIDEO_URL = new URL('/public/samples/big-buck-bunny.mp4?menu-ink=1', TEST_PAGE_URL).href;

const mount = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    localStorage.removeItem('blok:code:recent-languages');
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:120px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks);
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

/** Ink edges, in px from the viewport. */
interface Ink { left: number; right: number }

/** Takes an icon box or the drawing itself; reads the drawing inside it. A stroked drawing adds half its stroke; a filled mark has none. */
const svgInk = (locator: Locator): Promise<Ink> => locator.evaluate((box) => {
  const svg = box instanceof SVGSVGElement ? box : box.querySelector('svg');

  if (svg === null) throw new Error('no svg');
  const rect = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const path = svg.getBBox();
  const scale = rect.width / view.width;
  const shape = svg.querySelector('path, rect, circle, ellipse, line');
  const style = getComputedStyle(shape ?? svg);
  const stroke = style.stroke === 'none' ? 0 : Number.parseFloat(style.strokeWidth) * scale;

  return {
    left: rect.left + (path.x - view.x) * scale - stroke / 2,
    right: rect.left + (path.x + path.width - view.x) * scale + stroke / 2,
  };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test('the video settings card keeps one left line and one right line', async ({ page }) => {
  await mount(page, [{ type: 'video', data: { url: VIDEO_URL } }] as OutputBlockData[]);
  const block = page.locator('[data-blok-tool="video"]');

  await expect(block).toHaveAttribute('data-state', 'rendered');
  // The bar comes up on hover only while the video plays; an open card then holds it up.
  await block.locator('[data-role="center-play"]').click();
  await page.mouse.move(0, 0);
  await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
  await block.getByRole('button', { name: 'Settings' }).click();
  await block.getByTestId('video-player').evaluate((el) => (el as HTMLVideoElement).pause());
  const card = block.locator('[data-role="playback-menu"]');

  await expect(card).toBeVisible();
  await settle(page);
  const right = (locator: Locator): Promise<number> => locator.evaluate((el) => el.getBoundingClientRect().right);
  const head = card.locator('[data-role="speed-head"]');
  const loopRow = card.getByRole('switch', { name: 'Loop' });
  const loop = await right(loopRow.locator('[aria-hidden="true"]').last());

  // Right line: the speed value and the wire end where the Loop switch ends.
  expect(Math.abs(await right(head.locator('[data-role="speed-value"]')) - loop)).toBeLessThanOrEqual(1);
  expect(Math.abs(await right(card.locator('[data-role="peg-wire"]')) - loop)).toBeLessThanOrEqual(1);

  // Left line: the two row icons start on the same ink.
  const speedIcon = await svgInk(head.locator('[aria-hidden="true"]').first());
  const loopIcon = await svgInk(loopRow.locator('[aria-hidden="true"]').first());

  expect(Math.abs(speedIcon.left - loopIcon.left)).toBeLessThanOrEqual(1);
});
