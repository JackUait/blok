/**
 * Tool menus line up on what the eye sees: drawing ink and text, not boxes.
 * Covers the video settings card and the code block's language picker.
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

const textInk = (locator: Locator): Promise<Ink> => locator.evaluate((el) => {
  const range = document.createRange();

  range.selectNodeContents(el);
  const rect = range.getBoundingClientRect();
  const style = getComputedStyle(el);
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const metrics = context.measureText(el.textContent ?? '');

  // The right edge comes from the DOM: canvas falls back to other fonts for symbols, so its right metric drifts.
  return { left: rect.left - metrics.actualBoundingBoxLeft, right: rect.right };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test('the video settings "›" ends where the Loop switch ends', async ({ page }) => {
  await mount(page, [{ type: 'video', data: { url: VIDEO_URL } }] as OutputBlockData[]);
  const block = page.locator('[data-blok-tool="video"]');

  await expect(block).toHaveAttribute('data-state', 'rendered');
  await block.locator('[data-role="center-play"]').click();
  await block.getByTestId('video-player').evaluate((el) => (el as HTMLVideoElement).pause());
  await page.mouse.move(0, 0);
  await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
  await block.getByRole('button', { name: 'Settings' }).click();
  const card = block.locator('[data-role="playback-menu"]');

  await expect(card).toBeVisible();
  await settle(page);
  const chevron = await svgInk(card.locator('[data-action="open-speed"] [aria-hidden="true"]').last());
  const loop = await card.getByRole('switch', { name: 'Loop' }).locator('[aria-hidden="true"]').last().evaluate((el) => el.getBoundingClientRect().right);

  expect(Math.abs(chevron.right - loop)).toBeLessThanOrEqual(1);
});

const openPicker = async (page: Page): Promise<Locator> => {
  await mount(page, [{ type: 'code', data: { code: 'const a = 1;', language: 'plain text' } }] as OutputBlockData[]);
  await page.getByTestId('code-content').hover();
  await page.getByTestId('code-language-btn').click();
  const menu = page.locator('[data-blok-popover-container]').filter({ has: page.getByTestId('code-language-badge') });

  await expect(menu.getByRole('menuitemradio', { name: /JavaScript/ })).toBeVisible();
  // The logos load after the first open; until then the rows show monograms.
  await expect(menu.locator('[data-blok-popover-item][data-blok-item-name="javascript"] [data-blok-testid="code-language-badge"] svg')).toBeAttached();
  await settle(page);

  return menu;
};

/** JavaScript's logo is a filled square that fills its viewBox: the typical row mark. */
const logoInk = (menu: Locator): Promise<Ink> => svgInk(menu.locator('[data-blok-item-name="javascript"]').getByTestId('code-language-badge'));

test('the language picker\'s section labels start on the logos\' line', async ({ page }) => {
  const menu = await openPicker(page);
  const logo = await logoInk(menu);
  const labels = menu.getByTestId('code-language-section').locator('[data-label]');

  for (const label of await labels.all()) {
    const ink = await textInk(label);

    expect(Math.abs(ink.left - logo.left), await label.textContent() ?? '').toBeLessThanOrEqual(1);
  }
});

// Waits on a scoped field rule outside the code tool's files (no code stylesheet exists yet).
test('the language picker\'s search glyph sits on the logos\' line and its placeholder on the labels\' line', async ({ page }) => {
  const menu = await openPicker(page);
  const logo = await logoInk(menu);
  const label = await textInk(menu.locator('[data-blok-item-name="javascript"] [data-blok-popover-item-title]'));
  const field = await menu.locator('[data-blok-field="search"]').evaluate((el) => {
    const style = getComputedStyle(el);
    const glyph = getComputedStyle(el, '::before');
    const input = el.querySelector('input');

    if (input === null) throw new Error('no input');
    const inputStyle = getComputedStyle(input);
    const context = document.createElement('canvas').getContext('2d');

    if (context === null) throw new Error('no canvas');
    context.font = `${inputStyle.fontWeight} ${inputStyle.fontSize} ${inputStyle.fontFamily}`;
    const contentLeft = el.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);

    return {
      // The glyph is a CSS mask, so it has no box to read. Its circle starts 2.875 into the 20-unit viewBox (field.css).
      glyph: contentLeft + (2.875 / 20) * Number.parseFloat(glyph.width),
      placeholder: input.getBoundingClientRect().left - context.measureText(input.placeholder).actualBoundingBoxLeft,
    };
  });

  expect(Math.abs(field.glyph - logo.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(field.placeholder - label.left)).toBeLessThanOrEqual(1);
});
