/**
 * The database's ⋮⋮ menu and its add-view menu line up on what the eye sees: glyph ink and text, not boxes.
 * A Blok Line drawing starts about 3px inside its box, so box edges alone would pass while the ink is off.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const database = (): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha' } } },
] as OutputBlockData[];

const mount = async (page: Page): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:240px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, database());
  await expect(page.getByRole('grid')).toBeVisible();
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

/** Ink edges, in px from the viewport. A glyph's ink is its path box plus half the stroke; text uses canvas metrics. */
interface Ink { left: number; right: number }

/** Takes an icon box; reads the drawing inside it. */
const svgInk = (locator: Locator): Promise<Ink> => locator.evaluate((box) => {
  const svg = box.querySelector('svg');

  if (svg === null) throw new Error('no svg');
  const rect = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const path = svg.getBBox();
  const scale = rect.width / view.width;
  const stroke = Number.parseFloat(getComputedStyle(svg.querySelector('path, rect, circle, ellipse, line') ?? svg).strokeWidth) * scale;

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

  // The right edge comes from the DOM: canvas falls back to other fonts for symbols like ⌃⌘, so its right metric drifts.
  return { left: rect.left - metrics.actualBoundingBoxLeft, right: rect.right };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

test.describe('the ⋮⋮ menu', () => {
  const open = async (page: Page): Promise<Locator> => {
    await page.locator('[data-blok-database-title]').hover();
    await page.getByTestId('settings-toggler').first().click();
    const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

    await expect(menu).toBeVisible();
    await settle(page);

    return menu;
  };

  const firstRow = (menu: Locator): Locator => menu.locator('[data-blok-popover-item]').first();

  test('the search glyph and the row icons start on one line, and so do the placeholder and the row labels', async ({ page }) => {
    const menu = await open(page);
    const field = menu.getByTestId('popover-search-field');
    const row = firstRow(menu);
    const rowIcon = await svgInk(row.locator('[data-blok-popover-item-icon]').first());
    const rowLabel = await textInk(row.locator('[data-blok-popover-item-title]'));
    // The glyph is the field's ::before: it starts at the field's content edge and has no path to read.
    const glyph = await field.evaluate((el) => {
      const style = getComputedStyle(el);
      const before = getComputedStyle(el, '::before');
      const left = el.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);

      // The mask's circle starts at 3.5 - 0.625 of a 20 viewBox.
      return { ink: left + (2.875 / 20) * Number.parseFloat(before.width) };
    });
    const placeholder = await menu.getByTestId('popover-search-input').evaluate((input) => {
      if (!(input instanceof HTMLInputElement)) throw new Error('not an input');
      const context = document.createElement('canvas').getContext('2d');
      const style = getComputedStyle(input);

      if (context === null) throw new Error('no canvas');
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

      return input.getBoundingClientRect().left - context.measureText(input.placeholder).actualBoundingBoxLeft;
    });

    expect(Math.abs(glyph.ink - rowIcon.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(placeholder - rowLabel.left)).toBeLessThanOrEqual(1);
  });

  test('"Last edited" starts on the row icons\' line', async ({ page }) => {
    const menu = await open(page);
    const rowIcon = await svgInk(firstRow(menu).locator('[data-blok-popover-item-icon]').first());
    const footer = await textInk(menu.locator('[data-edit-meta-label]'));

    expect(Math.abs(footer.left - rowIcon.left)).toBeLessThanOrEqual(1);
  });

  test('a row\'s "›" ends where a shortcut ends', async ({ page }) => {
    const menu = await open(page);
    const chevron = await svgInk(menu.locator('[data-blok-item-name="duplicate"] [data-blok-popover-item-icon-chevron-right]'));
    const shortcut = await textInk(menu.locator('[data-blok-item-name="copy-link"] [data-blok-popover-item-secondary-title]'));

    expect(Math.abs(chevron.right - shortcut.right)).toBeLessThanOrEqual(1);
  });
});

test('the add-view heading starts on the "New data source" icon\'s line', async ({ page }) => {
  await page.locator('[data-blok-database-add-view]').first().click();
  const menu = page.locator("[data-blok-popover-custom-class~='blok-database-add-view-menu'] [data-blok-popover-container]");

  await expect(menu).toBeVisible();
  await settle(page);
  const heading = await textInk(menu.locator('[data-blok-database-view-popover-heading]'));
  const icon = await svgInk(menu.locator('[data-blok-database-view-new-source] [data-blok-database-view-option-icon]'));

  expect(Math.abs(heading.left - icon.left)).toBeLessThanOrEqual(1);
});
