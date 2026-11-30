/**
 * Core menus line up on what the eye sees: ink, not boxes.
 * Labels start on the row icons' ink, search text on the line its field calls for, and a "›" ends where a shortcut ends.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { selectAllInEditable } from '../helpers/selection';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

type Setup = 'plain' | 'pages' | 'page-link';

const mount = async (page: Page, blocks: OutputBlockData[], setup: Setup = 'plain'): Promise<void> => {
  await page.evaluate(async ({ input, kind }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:650px;margin:120px auto 0';
    document.body.appendChild(holder);
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', icon: { type: 'emoji' as const, value: '🗺️' } },
      { pageId: 'notes', title: 'Meeting notes', icon: { type: 'emoji' as const, value: '📝' } },
    ];
    const config = {
      search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
      resolve: (pageId: string) => pages.find((p) => p.pageId === pageId) ?? null,
      createFromMention: true,
      create: () => ({ pageId: 'created' }),
    };
    const tools: Record<string, unknown> = {};

    if (kind !== 'plain') {
      tools.page = { class: window.defaultBlockTools.page.class, config };
    }
    if (kind === 'page-link') {
      // A variable keeps tsc from resolving the built bundle.
      const toolsUrl = '/dist/tools.mjs?_v=1';
      const { PageLink } = await import(toolsUrl) as { PageLink: unknown };

      tools['page-link'] = { class: PageLink, config };
    }
    window.blokInstance = new window.Blok({ holder, tools, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, { input: blocks, kind: setup });
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

/** Ink edges, in px from the viewport. A glyph's ink is its path box plus half the stroke; text uses canvas metrics. */
interface Ink { left: number; right: number }

/** Takes an icon box; reads the drawing inside it. */
const svgInk = (locator: Locator): Promise<Ink> => locator.evaluate((box) => {
  const svg = box instanceof SVGSVGElement ? box : box.querySelector('svg');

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

/** Where a search field's glyph ink and placeholder ink start. */
const searchInk = (field: Locator): Promise<{ glyph: number | null; placeholder: number }> => field.evaluate((el) => {
  const input = el instanceof HTMLInputElement ? el : el.querySelector('input');

  if (input === null) throw new Error('no input');
  const fieldStyle = getComputedStyle(el);
  const before = getComputedStyle(el, '::before');
  const inputStyle = getComputedStyle(input);
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  context.font = `${inputStyle.fontWeight} ${inputStyle.fontSize} ${inputStyle.fontFamily}`;
  const contentLeft = el.getBoundingClientRect().left + Number.parseFloat(fieldStyle.borderLeftWidth) + Number.parseFloat(fieldStyle.paddingLeft);
  const hasGlyph = el !== input && before.display !== 'none' && before.content !== 'none';
  const inputLeft = input.getBoundingClientRect().left + (el === input ? 0 : Number.parseFloat(inputStyle.borderLeftWidth) + Number.parseFloat(inputStyle.paddingLeft));
  const textLeft = el === input ? contentLeft : inputLeft;

  return {
    // The glyph's circle starts 2.875 into its 20-wide view box (field.css).
    glyph: hasGlyph ? contentLeft + (2.875 / 20) * Number.parseFloat(before.width) : null,
    placeholder: textLeft - context.measureText(input.placeholder).actualBoundingBoxLeft,
  };
});

const near = (actual: number, expected: number): void => {
  expect(Math.abs(actual - expected), `${actual.toFixed(1)} vs ${expected.toFixed(1)}`).toBeLessThanOrEqual(1);
};

const leadIcon = (row: Locator): Locator => row.locator('[data-blok-popover-item-icon]:not([data-blok-popover-item-icon-chevron-right])').first();

/** The icons' line: the middle of the rows' drawing ink, since drawings vary by a pixel or two. */
const iconLine = async (menu: Locator): Promise<number> => {
  const lefts: number[] = [];

  for (const row of await menu.locator('[data-blok-popover-item]:not([data-blok-hidden])').all()) {
    if (await leadIcon(row).count() > 0 && await leadIcon(row).evaluate((el) => el.querySelector('svg') !== null)) {
      lefts.push((await svgInk(leadIcon(row))).left);
    }
  }
  lefts.sort((a, b) => a - b);

  return lefts[Math.floor(lefts.length / 2)];
};

const paragraph = (page: Page): Locator => page.locator('[data-blok-element-content] [contenteditable="true"]').first();

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test('the block menu\'s "›" ends where a shortcut ends', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: 'Every block has this menu.' } }]);
  await page.getByText('Every block has this menu.').click();
  await page.getByTestId('settings-toggler').click();
  const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

  await expect(menu).toBeVisible();
  await settle(page);
  const shortcut = await textInk(menu.locator('[data-blok-item-name="copy-link"]').getByTestId('popover-item-secondary-title'));
  const arrow = await svgInk(menu.locator('[data-blok-item-name="convert-to"] [data-blok-popover-item-icon-chevron-right]'));

  near(arrow.right, shortcut.right);
});

test('the block menu\'s search group labels start on the icons\' ink', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: 'Every block has this menu.' } }]);
  await page.getByText('Every block has this menu.').click();
  await page.getByTestId('settings-toggler').click();
  const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

  await menu.getByTestId('popover-search-input').fill('co');
  const labels = menu.locator('[data-blok-promoted-group-label], [data-blok-top-level-group-label]');

  await expect(labels.first()).toBeVisible();
  await settle(page);
  const icon = await iconLine(menu);

  for (const label of await labels.all()) {
    near((await textInk(label)).left, icon);
  }
});

test.describe('the "/" menu', () => {
  test.beforeEach(async ({ page }) => {
    await mount(page, [{ type: 'paragraph', data: { text: '' } }]);
    await paragraph(page).click();
  });

  test('section labels and the footer start on the icons\' ink', async ({ page }) => {
    await page.keyboard.type('/');
    const menu = page.getByTestId('toolbox-popover').getByTestId('popover-container').first();

    await expect(menu.getByTestId('toolbox-section-title').first()).toBeVisible();
    await settle(page);
    const icon = await iconLine(menu);
    const labels = await menu.getByTestId('toolbox-section-title').all();

    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      near((await textInk(label)).left, icon);
    }
    near((await textInk(menu.getByTestId('popover-footer-action').getByText('Close menu'))).left, icon);
  });

  test('the filtered results label starts on the icons\' ink', async ({ page }) => {
    await page.keyboard.type('/co');
    const menu = page.getByTestId('toolbox-popover').getByTestId('popover-container').first();
    const label = menu.getByText('Filtered results', { exact: true });

    await expect(label).toBeVisible();
    await settle(page);
    near((await textInk(label)).left, await iconLine(menu));
  });
});

test('the "@" menu\'s New page label starts on its icons\' ink', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: '' } }], 'pages');
  await paragraph(page).click();
  await page.keyboard.type('@');
  const subPage = page.getByTestId('page-picker-new-sub-page');

  await expect(subPage).toBeVisible();
  await settle(page);
  const label = await textInk(page.locator('[data-blok-page-picker-section="new"]'));
  const icon = await svgInk(subPage.getByTestId('page-picker-option-icon'));

  near(label.left, icon.left);
});

test('Link to page: the glyph sits on the icons\' ink and the placeholder on the titles', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: '' } }], 'page-link');
  await paragraph(page).click();
  await page.keyboard.type('/link');
  await expect(page.getByRole('option', { name: 'Link to page' })).toBeVisible();
  await page.keyboard.press('Enter');
  const input = page.getByTestId('page-picker-search-input');
  const row = page.getByTestId('page-picker-option').first();

  await expect(row).toBeVisible();
  await settle(page);
  const search = await searchInk(page.locator('[data-blok-field="search"]').filter({ has: input }));
  const emoji = await textInk(row.getByTestId('page-picker-option-icon'));
  const title = await textInk(row.getByText('Roadmap', { exact: true }));

  near(search.placeholder, title.left);
  expect(search.glyph).not.toBeNull();
  near(search.glyph ?? 0, emoji.left);
});

test('Turn into from the inline toolbar: the glyph sits on the icons\' ink and the placeholder on the labels', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: 'Turn this into a heading' } }]);
  await selectAllInEditable(page.getByText('Turn this into a heading', { exact: true }));
  await page.getByTestId('inline-toolbar').getByRole('menuitem', { name: 'Text', exact: true }).click();
  const menu = page.getByTestId('popover-container').filter({ has: page.locator('[data-blok-convert-item]') }).last();

  await expect(menu).toBeVisible();
  await settle(page);
  const search = await searchInk(menu.getByTestId('popover-search-field'));
  const row = menu.locator('[data-blok-convert-item]').first();
  const icon = await svgInk(leadIcon(row));
  const label = await textInk(row.getByTestId('popover-item-title'));

  near(search.placeholder, label.left);
  expect(search.glyph).not.toBeNull();
  near(search.glyph ?? 0, icon.left);
});

test('the block menu\'s Turn into keeps its look', async ({ page }) => {
  await mount(page, [{ type: 'paragraph', data: { text: 'Every block has this menu.' } }]);
  await page.getByText('Every block has this menu.').click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
  const menu = page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');

  await expect(menu.locator('[data-blok-convert-item]').first()).toBeVisible();
  await settle(page);
  const field = menu.getByTestId('popover-search-field');

  await expect(field).toHaveCSS('padding-left', '7px');
  await expect(field).toHaveCSS('padding-right', '7px');
  expect(await field.evaluate((el) => getComputedStyle(el, '::before').display)).toBe('none');
});

test('the link card\'s placeholder starts on its rows\' ink', async ({ page }) => {
  await mount(page, [
    { type: 'header', data: { text: 'Overview', level: 2 } },
    { type: 'paragraph', data: { text: 'Link this word' } },
  ]);
  await page.getByText('Link this word', { exact: true }).evaluate((element) => {
    const node = element.firstChild;

    if (node === null) throw new Error('no text');
    const range = document.createRange();

    range.setStart(node, 5);
    range.setEnd(node, 9);
    (element as HTMLElement).focus();
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
  const input = page.locator('[data-blok-link-tool-input-opened="true"]');
  const label = page.locator('[data-link-headings-label]');

  await expect(label).toBeVisible();
  await expect.poll(async () => (await input.boundingBox())?.height).toBe(32);
  await settle(page);

  near((await searchInk(input)).placeholder, (await textInk(label)).left);
});
