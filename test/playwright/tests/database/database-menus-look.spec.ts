/**
 * The database's ⋮⋮ menu is every block's ⋮⋮ menu: only its items differ, never its look.
 * The add-view menu lines up on what the eye sees: glyph ink and text, not boxes.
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
  { id: 'p-1', type: 'paragraph', data: { text: 'Every block has this menu.' } },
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

/** The look of a ⋮⋮ menu: everything a reader sees that is not an item's own words or icon. */
const lookOf = async (page: Page): Promise<Record<string, string>> => {
  const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

  await expect(menu).toBeVisible();
  await settle(page);

  return menu.evaluate((el) => {
    const read = (node: Element | null, props: string[], pseudo?: string): string => {
      if (node === null) return 'missing';
      const style = getComputedStyle(node, pseudo);

      return props.map((prop) => `${prop}=${style.getPropertyValue(prop)}`).join(' ');
    };
    const row = el.querySelector('[data-blok-popover-item]');
    const footer = el.querySelector('[data-edit-meta-label]');

    return {
      card: read(el, ['width', 'border-radius', 'padding-left', 'padding-right']),
      field: read(el.querySelector('[data-blok-field="search"]'), ['height', 'font-size', 'padding-left', 'background-color', 'border-radius']),
      glyph: read(el.querySelector('[data-blok-field="search"]'), ['display'], '::before'),
      row: read(row, ['height', 'padding-left', 'padding-right', 'margin-bottom']),
      label: read(row?.querySelector('[data-blok-popover-item-title]') ?? null, ['font-size', 'font-weight', 'color']),
      icon: read(row?.querySelector('[data-blok-popover-item-icon]') ?? null, ['width', 'margin-left', 'margin-right', 'color']),
      separator: read(el.querySelector('[role="separator"]'), ['margin-left', 'padding-top', 'padding-bottom']),
      footer: read(footer, ['display', 'font-size', 'color']),
    };
  });
};

test('the database ⋮⋮ menu looks like every block\'s ⋮⋮ menu', async ({ page }) => {
  await page.getByText('Every block has this menu.').click();
  await page.getByTestId('settings-toggler').first().click();
  const paragraph = await lookOf(page);

  await page.keyboard.press('Escape');
  await page.locator('[data-blok-database-title]').hover();
  await page.getByTestId('settings-toggler').first().click();

  expect(await lookOf(page)).toEqual(paragraph);
});

test('a submenu with no search field keeps 10px of air above its first row', async ({ page }) => {
  await page.locator('[data-blok-database-title]').hover();
  await page.getByTestId('settings-toggler').first().click();
  await page.getByTestId('block-tunes-popover').locator('[data-blok-item-name="duplicate"]').hover();
  const sub = page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');

  await expect(sub.getByTestId('popover-item').first()).toBeVisible();
  await expect(sub.getByTestId('popover-search-field')).toHaveCount(0);
  await expect(sub.locator('[data-blok-popover-items]')).toHaveCSS('padding-top', '10px');
  await expect(sub.locator('[data-blok-popover-items]')).toHaveCSS('padding-bottom', '10px');
  await expect(sub).toHaveCSS('padding-left', '10px');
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
