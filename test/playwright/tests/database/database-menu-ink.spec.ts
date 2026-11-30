/**
 * Database menus line up on what the eye sees: a drawing starts about 3px inside its box, so headings,
 * labels, placeholders and chevrons line up on ink, within 1px.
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

const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a2' },
  {
    id: 'p-act', name: 'Action', type: 'button', position: 'a3',
    button: { label: 'Finish', buttonActions: [{ id: 'x', type: 'editProperty', propertyId: 'p-done', value: true }] },
  },
  { id: 'p-double', name: 'Double', type: 'formula', position: 'a4', formula: { expression: '{{property:p-amount}} * 2' } },
  { id: 'p-next', name: 'Next', type: 'relation', position: 'a5', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-prev' } },
  { id: 'p-prev', name: 'Prev', type: 'relation', position: 'a6', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-next' } },
];

const database = (): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: SCHEMA,
      // Two views: the tab bar (and its tab menu) shows only with more than one.
      views: [
        { id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] },
        { id: 'v2', name: 'Second', type: 'table', position: 'a1', sorts: [], filters: [], visibleProperties: [] },
        { id: 'v3', name: 'Board', type: 'board', position: 'a2', sorts: [], filters: [], visibleProperties: [] },
      ],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha', 'p-amount': 3 } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', title: 'Beta', properties: { 'p-title': 'Beta' } } },
] as OutputBlockData[];

/** Another database in the document: the tab menu's Source picker lists it under "Existing data sources". */
const otherDatabase = (): OutputBlockData[] => [
  {
    id: 'db-2',
    type: 'database',
    data: {
      title: 'Notes',
      schema: [{ id: 'q-title', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'w1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'w1',
    },
    content: [],
  },
] as OutputBlockData[];

const mount = async (page: Page, extra: OutputBlockData[] = []): Promise<void> => {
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
  }, [...database(), ...extra]);
  await expect(page.getByRole('grid').first()).toBeVisible();
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

/** Ink edges, in px from the viewport. */
interface Ink { left: number; right: number }

/** Takes an icon box; reads the drawing inside it. A stroke adds half its width; a fill adds nothing. */
const svgInk = (locator: Locator): Promise<Ink> => locator.evaluate((box) => {
  const svg = box instanceof SVGSVGElement ? box : box.querySelector('svg');

  if (svg === null) throw new Error('no svg');
  const rect = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const path = svg.getBBox();
  const scale = rect.width / view.width;
  const shape = svg.querySelector('path, rect, circle, ellipse, line, polyline, polygon') ?? svg;
  const stroked = getComputedStyle(shape).stroke !== 'none';
  const stroke = stroked ? Number.parseFloat(getComputedStyle(shape).strokeWidth) * scale : 0;

  return {
    left: rect.left + (path.x - view.x) * scale - stroke / 2,
    right: rect.left + (path.x + path.width - view.x) * scale + stroke / 2,
  };
});

/** Left from canvas metrics; right from the DOM text box (canvas falls back to other fonts for ⌃⌘). */
const textInk = (locator: Locator): Promise<Ink> => locator.evaluate((el) => {
  const range = document.createRange();

  range.selectNodeContents(el);
  const rect = range.getBoundingClientRect();
  const style = getComputedStyle(el);
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const metrics = context.measureText((el.textContent ?? '').trimStart());

  return { left: rect.left - metrics.actualBoundingBoxLeft, right: rect.right };
});

/** Takes a search input or a field holding one; reads its placeholder's ink start. */
const placeholderInk = (field: Locator): Promise<number> => field.evaluate((el) => {
  const input = el instanceof HTMLInputElement ? el : el.querySelector('input');

  if (!(input instanceof HTMLInputElement)) throw new Error('no input');
  const style = getComputedStyle(input);
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

  return input.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft) - context.measureText(input.placeholder).actualBoundingBoxLeft;
});

/** The middle value: drawings vary 1-2px, so a line is the typical one. */
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);

  return sorted[Math.floor(sorted.length / 2)];
};

interface RowsInk { icons: number[]; labels: number[] }

/** Every visible row's leading-icon ink start (chevrons excluded) and label ink start. */
const rowsInk = (menu: Locator): Promise<RowsInk> => menu.evaluate((root) => {
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  const shown = (el: Element): boolean => el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden';
  const rows = [...root.querySelectorAll('[data-blok-popover-item]')].filter(shown);
  const icons: number[] = [];
  const labels: number[] = [];

  for (const row of rows) {
    const lead = [...row.children].find((child) => child.hasAttribute('data-blok-popover-item-icon') && !child.hasAttribute('data-blok-popover-item-icon-chevron-right'));
    const svg = lead?.querySelector('svg');

    if (svg !== null && svg !== undefined && shown(svg) && svg.viewBox.baseVal.width > 0) {
      const rect = svg.getBoundingClientRect();
      const view = svg.viewBox.baseVal;
      const scale = rect.width / view.width;
      const shape = svg.querySelector('path, rect, circle, ellipse, line, polyline, polygon') ?? svg;
      const stroke = getComputedStyle(shape).stroke !== 'none' ? Number.parseFloat(getComputedStyle(shape).strokeWidth) * scale : 0;

      icons.push(rect.left + (svg.getBBox().x - view.x) * scale - stroke / 2);
    }
    const title = row.querySelector('[data-blok-popover-item-title]');

    if (title !== null && shown(title) && (title.textContent ?? '').trim() !== '') {
      const style = getComputedStyle(title);
      const range = document.createRange();

      range.selectNodeContents(title);
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      labels.push(range.getBoundingClientRect().left - context.measureText((title.textContent ?? '').trimStart()).actualBoundingBoxLeft);
    }
  }

  return { icons, labels };
});

const menuOf = (page: Page, custom: string): Locator =>
  page.locator(`[data-blok-popover-custom-class~='${custom}']`).locator('[data-blok-popover-container]').first();

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

test('A: a column menu "›" takes no leading-icon slot', async ({ page }) => {
  await page.getByRole('columnheader', { name: 'Amount' }).click();
  const menu = menuOf(page, 'blok-database-column-menu');

  await expect(menu).toBeVisible();
  await settle(page);
  const row = menu.locator('[data-blok-item-name="editProperty"]');
  const contentEnd = await row.evaluate((el) => el.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(el).paddingRight));
  const chevron = await row.locator('[data-blok-popover-item-icon-chevron-right]').evaluate((el) => el.getBoundingClientRect().right);

  expect(Math.abs(chevron - contentEnd)).toBeLessThanOrEqual(1);
});

const openRowMenu = async (page: Page): Promise<Locator> => {
  const row = page.locator('[data-row-id="r1"]').first();

  await row.hover();
  await row.locator('[data-blok-database-table-row-handle]').click();
  const menu = menuOf(page, 'blok-database-card-menu');

  await expect(menu).toBeVisible();
  await settle(page);

  return menu;
};

test('B: the row menu\'s "›" ends where its shortcuts end', async ({ page }) => {
  const menu = await openRowMenu(page);
  const chevron = await svgInk(menu.locator('[data-blok-popover-item][data-blok-has-children] [data-blok-popover-item-icon-chevron-right]').first());
  const shortcut = await textInk(menu.locator('[data-blok-popover-item-secondary-title]').first());

  expect(Math.abs(chevron.right - shortcut.right)).toBeLessThanOrEqual(1);
});

test('B: the row menu\'s heading, footer and placeholder start on the icons\' line; labels stay put', async ({ page }) => {
  const menu = await openRowMenu(page);
  const ink = await rowsInk(menu);
  const icons = median(ink.icons);
  const box = await menu.evaluate((el) => el.getBoundingClientRect().left);

  expect(Math.abs((await textInk(menu.locator('[data-blok-database-row-menu-heading]'))).left - icons)).toBeLessThanOrEqual(1);
  expect(Math.abs((await textInk(menu.locator('[data-blok-database-row-menu-footer-label]'))).left - icons)).toBeLessThanOrEqual(1);
  expect(Math.abs((await textInk(menu.locator('[data-blok-database-row-menu-footer-time]'))).left - icons)).toBeLessThanOrEqual(1);
  expect(Math.abs(await placeholderInk(menu.locator('[data-blok-field="search"]')) - icons)).toBeLessThanOrEqual(1);
  for (const label of ink.labels) {
    expect(Math.abs(label - box - 41)).toBeLessThanOrEqual(1);
  }
});

/** The search glyph's ink start: its mask circle starts 2.875 into a 20 viewBox (field.css). */
const glyphInk = (field: Locator): Promise<number> => field.evaluate((el) => {
  const style = getComputedStyle(el);
  const glyph = getComputedStyle(el, '::before');
  const contentLeft = el.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);

  return contentLeft + (2.875 / 20) * Number.parseFloat(glyph.width);
});

test('A: the view tab menu\'s "›" keep their place, 18 from the menu\'s edge', async ({ page }) => {
  await page.locator('[data-blok-database-tab][data-view-id="v1"]').click();
  const menu = menuOf(page, 'blok-database-column-menu');

  await expect(menu.locator('[data-blok-item-name="database-tab-display"]')).toBeVisible();
  await settle(page);
  const edge = await menu.evaluate((el) => el.getBoundingClientRect().right);

  for (const name of ['database-tab-display', 'database-view-source']) {
    const chevron = await svgInk(menu.locator(`[data-blok-item-name="${name}"] [data-blok-popover-item-icon-chevron-right]`));

    expect(Math.abs(edge - chevron.right - 18.1)).toBeLessThanOrEqual(0.5);
  }
});

const openPeek = async (page: Page): Promise<void> => {
  const row = page.locator('[data-row-id="r1"]').first();

  await row.hover();
  await row.locator('[data-blok-database-table-open]').click();
  await expect(page.locator('[data-blok-database-drawer]')).toBeVisible();
  await settle(page);
};

test('C: the side peek ⋯ menu\'s glyph and footer start on the icons\' line, the placeholder on the labels\'', async ({ page }) => {
  await openPeek(page);
  await page.locator('[data-blok-database-peek-actions]').click();
  const menu = menuOf(page, 'blok-database-page-actions-menu');

  await expect(menu).toBeVisible();
  await settle(page);
  const ink = await rowsInk(menu);
  const icons = median(ink.icons);
  const labels = median(ink.labels);
  const field = menu.locator('[data-blok-field="search"]');

  expect(Math.abs(await glyphInk(field) - icons)).toBeLessThanOrEqual(1);
  expect(Math.abs(await placeholderInk(field) - labels)).toBeLessThanOrEqual(1);
  expect(Math.abs((await textInk(menu.locator('[data-blok-database-row-menu-footer-label]'))).left - icons)).toBeLessThanOrEqual(1);
  expect(Math.abs((await textInk(menu.locator('[data-blok-database-row-menu-footer-time]'))).left - icons)).toBeLessThanOrEqual(1);
});

const openPeekPropertyPanel = async (page: Page, property: string): Promise<Locator> => {
  await openPeek(page);
  await page.locator('[data-blok-database-drawer-prop-label]').filter({ hasText: property }).first().click();
  await page.getByRole('menuitem', { name: 'Edit property' }).last().click();
  const menu = menuOf(page, 'blok-database-property-panel');

  await expect(menu).toBeVisible();
  await settle(page);

  return menu;
};

/** Every visible chevron's ink right edge. */
const chevronRights = async (menu: Locator): Promise<number[]> => {
  const chevrons = menu.locator('[data-blok-popover-item-icon-chevron-right]');
  const rights: number[] = [];

  for (let index = 0; index < await chevrons.count(); index++) {
    if (await chevrons.nth(index).isVisible()) rights.push((await svgInk(chevrons.nth(index))).right);
  }

  return rights;
};

test('D: every "›" in a button\'s Edit property panel ends on one line', async ({ page }) => {
  const menu = await openPeekPropertyPanel(page, 'Action');
  const rights = await chevronRights(menu);

  expect(rights.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...rights) - Math.min(...rights)).toBeLessThanOrEqual(1);
});

test('E: the all-views note starts on the Edit property panel\'s icons\' line', async ({ page }) => {
  const menu = await openPeekPropertyPanel(page, 'Amount');
  const icons = median((await rowsInk(menu)).icons);

  expect(Math.abs((await textInk(menu.locator('[data-blok-database-property-menu-note]'))).left - icons)).toBeLessThanOrEqual(1);
});

test('F: the relation picker\'s heading and placeholder start on the page icons\' line', async ({ page }) => {
  await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-next"]').click();
  const editor = page.locator('[data-blok-database-relation-editor]');

  await expect(editor).toBeVisible();
  await settle(page);
  const icon = await svgInk(editor.locator('[data-blok-database-relation-option]').first());
  const heading = await textInk(editor.locator('[data-blok-database-relation-heading]').first());
  const placeholder = await placeholderInk(editor.locator('[data-blok-database-relation-search]'));

  expect(Math.abs(heading.left - icon.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(placeholder - icon.left)).toBeLessThanOrEqual(1);
});

test('G: the comment "@" menu\'s section labels start on its icons\' line', async ({ page }) => {
  await openRowMenu(page);
  await page.getByRole('menuitem', { name: 'Comment' }).click();
  await page.keyboard.type('@');
  const menu = page.locator('[data-blok-database-comment-mention-menu]');

  await expect(menu).toBeVisible();
  await settle(page);
  const icons = menu.locator('[data-blok-database-comment-mention-icon]');
  const lefts: number[] = [];

  for (let index = 0; index < await icons.count(); index++) lefts.push((await svgInk(icons.nth(index))).left);
  const sections = menu.locator('[data-blok-database-comment-mention-section]');

  expect(await sections.count()).toBeGreaterThanOrEqual(1);
  for (let index = 0; index < await sections.count(); index++) {
    expect(Math.abs((await textInk(sections.nth(index))).left - median(lefts))).toBeLessThanOrEqual(1);
  }
});

test('H: the formula editor\'s section labels start on its reference icons\' line', async ({ page }) => {
  await openPeekPropertyPanel(page, 'Double');
  await page.getByRole('menuitem', { name: 'Edit formula' }).click();
  const pane = page.locator('[data-blok-database-formula-reference]');

  await expect(pane).toBeVisible();
  await settle(page);
  const icons = pane.locator('[data-blok-database-formula-reference-icon]');
  const lefts: number[] = [];

  for (let index = 0; index < Math.min(await icons.count(), 12); index++) {
    if (await icons.nth(index).evaluate((box) => box.querySelector('svg') !== null)) lefts.push((await svgInk(icons.nth(index))).left);
  }
  const labels = pane.locator('[data-blok-database-formula-reference-label]');

  expect(lefts.length).toBeGreaterThan(0);
  for (let index = 0; index < await labels.count(); index++) {
    const label = (await textInk(labels.nth(index))).left;

    for (const left of lefts) expect(Math.abs(label - left)).toBeLessThanOrEqual(1);
  }
});

interface PanelInk { icons: number[]; heads: number[]; placeholder: number | null; footerIcons: number[]; footerLabels: number[]; labels: number[] }

/**
 * The open settings panel: list-row icon and label ink, top-level (footer) row ink, the heading/section label
 * ink (a heading led by a back button is skipped) and the placeholder's ink start.
 */
const panelInk = (page: Page): Promise<PanelInk> => page.locator('[data-blok-database-panel][data-docked]').last().evaluate((panel) => {
  const context = document.createElement('canvas').getContext('2d');

  if (context === null) throw new Error('no canvas');
  const shown = (el: Element): boolean => el.getBoundingClientRect().width > 0;
  const text = (el: Element): number => {
    const style = getComputedStyle(el);
    const range = document.createRange();

    range.selectNodeContents(el);
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

    return range.getBoundingClientRect().left - context.measureText((el.textContent ?? '').trimStart()).actualBoundingBoxLeft;
  };
  const icon = (row: Element): number | null => {
    const box = [...row.children].find((child) => child.hasAttribute('data-blok-database-panel-icon'));
    const svg = box?.querySelector('svg');

    if (svg === null || svg === undefined || !shown(svg) || svg.viewBox.baseVal.width === 0) return null;
    const rect = svg.getBoundingClientRect();
    const view = svg.viewBox.baseVal;
    const scale = rect.width / view.width;
    const shape = svg.querySelector('path, rect, circle, ellipse, line, polyline, polygon') ?? svg;
    const stroke = getComputedStyle(shape).stroke !== 'none' ? Number.parseFloat(getComputedStyle(shape).strokeWidth) * scale : 0;

    return rect.left + (svg.getBBox().x - view.x) * scale - stroke / 2;
  };
  const rows = [...panel.querySelectorAll('[data-blok-database-panel-row]')].filter(shown);
  const listed = rows.filter((row) => row.parentElement !== panel);
  const footer = rows.filter((row) => row.parentElement === panel);
  const label = (row: Element): number | null => {
    const title = row.querySelector('[data-blok-database-panel-label]');

    return title === null ? null : text(title);
  };
  const input = panel.querySelector('[data-blok-database-panel-input]');
  const placeholder = input instanceof HTMLInputElement && shown(input)
    ? (() => {
      const style = getComputedStyle(input);

      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

      return input.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.borderLeftWidth) - context.measureText(input.placeholder).actualBoundingBoxLeft;
    })()
    : null;
  const heads = [...panel.querySelectorAll('[data-blok-database-panel-header], [data-blok-database-panel-section]')]
    .filter((el) => shown(el) && (el.textContent ?? '').trim() !== '' && el.querySelector('[data-blok-database-panel-back]') === null)
    .map(text);
  const numbers = (values: Array<number | null>): number[] => values.filter((value): value is number => value !== null);

  return {
    icons: numbers(listed.map(icon)),
    labels: numbers(listed.filter((row) => icon(row) !== null).map(label)),
    footerIcons: numbers(footer.map(icon)),
    footerLabels: numbers(footer.filter((row) => icon(row) !== null).map(label)),
    heads,
    placeholder,
  };
});

const openSettings = async (page: Page): Promise<void> => {
  await page.locator('[data-blok-database-toolbar-settings]').first().click();
  await expect(page.locator('[data-blok-database-panel][data-docked]')).toBeVisible();
  await settle(page);
};

const openSettingsPage = async (page: Page, row: string): Promise<PanelInk> => {
  await openSettings(page);
  await page.locator('[data-blok-database-panel-row]').filter({ hasText: row }).first().click();
  await settle(page);

  return panelInk(page);
};

test('I: View settings headings and section labels start on the icons\' line', async ({ page }) => {
  await openSettings(page);
  const root = await panelInk(page);
  const rootIcons = median([...root.icons, ...root.footerIcons]);

  expect(root.heads.length).toBeGreaterThanOrEqual(1);
  for (const head of root.heads) expect(Math.abs(head - rootIcons)).toBeLessThanOrEqual(1);

  await page.locator('[data-blok-database-panel-row]').filter({ hasText: 'Manage data sources' }).first().click();
  await settle(page);
  const manage = await panelInk(page);
  const manageIcons = median([...manage.icons, ...manage.footerIcons]);

  expect(manage.heads.length).toBeGreaterThanOrEqual(1);
  for (const head of manage.heads) expect(Math.abs(head - manageIcons)).toBeLessThanOrEqual(1);
});

test('J: Edit properties rows put their icons on the placeholder\'s line', async ({ page }) => {
  const ink = await openSettingsPage(page, 'Edit properties');

  expect(ink.placeholder).not.toBeNull();
  // The title row comes first; its drawing is the typical one (the other types' drawings vary 1-2px).
  expect(Math.abs(ink.icons[0] - (ink.placeholder ?? 0))).toBeLessThanOrEqual(1);
});

test('J: the Sub-group picker puts its icons on the placeholder\'s line', async ({ page }) => {
  await page.locator('[data-blok-database-tab][data-view-id="v3"]').click();
  await expect(page.locator('[data-blok-database-tab][data-view-id="v3"]')).toHaveAttribute('aria-selected', 'true');
  const ink = await openSettingsPage(page, 'Sub-group');

  expect(ink.placeholder).not.toBeNull();
  expect(Math.abs(ink.icons[0] - (ink.placeholder ?? 0))).toBeLessThanOrEqual(1);
});

test('K: the Filter page\'s "Advanced filter" row lines up with the property rows above it', async ({ page }) => {
  const ink = await openSettingsPage(page, 'Filter');

  // Its drawing differs from the property drawings, so the icon boxes and the label ink carry the check.
  const boxes = await page.locator('[data-blok-database-panel][data-docked]').last().evaluate((panel) => [...panel.querySelectorAll('[data-blok-database-panel-row]')]
    .filter((row) => row.getBoundingClientRect().width > 0)
    .map((row) => [...row.children].find((child) => child.hasAttribute('data-blok-database-panel-icon')))
    .filter((icon): icon is Element => icon !== undefined)
    .map((icon) => ({ left: icon.getBoundingClientRect().left, footer: icon.parentElement?.parentElement === panel })));
  const footer = boxes.filter((box) => box.footer).map((box) => box.left);
  const listed = boxes.filter((box) => !box.footer).map((box) => box.left);

  expect(footer.length).toBeGreaterThanOrEqual(1);
  expect(Math.abs(median(footer) - median(listed))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(median(ink.footerLabels) - median(ink.labels))).toBeLessThanOrEqual(1);
});

/** Ink starts of every visible drawing in the given boxes. */
const inkLefts = async (boxes: Locator): Promise<number[]> => {
  const lefts: number[] = [];

  for (let index = 0; index < await boxes.count(); index++) {
    if (await boxes.nth(index).isVisible()) lefts.push((await svgInk(boxes.nth(index))).left);
  }

  return lefts;
};

test('L: the property-type picker\'s heading and search placeholder start on its icons\' line', async ({ page }) => {
  await page.getByRole('button', { name: 'Add property' }).click();
  const picker = page.locator('[data-blok-database-property-type-popover]');

  await expect(picker).toBeVisible();
  await settle(page);
  const lefts = await inkLefts(picker.locator('[data-blok-database-property-type-option-icon]'));
  // Types sit in two columns: the line is the first column's.
  const icons = median(lefts.filter((left) => left < Math.min(...lefts) + 40));

  expect(Math.abs((await textInk(picker.locator('[data-blok-database-property-type-heading]').first())).left - icons)).toBeLessThanOrEqual(1);

  await picker.locator('[data-blok-database-property-type-search]').click();
  const search = picker.locator('[data-blok-database-property-type-search-input]');

  await expect(search).toBeVisible();
  await settle(page);
  expect(Math.abs(await placeholderInk(search) - icons)).toBeLessThanOrEqual(1);
});

test('M: the templates menu\'s header and description start on the "New template" icon\'s line', async ({ page }) => {
  await page.getByTestId('database-toolbar-new-menu').click();
  const add = page.locator('[data-blok-item-name="template-add"]');

  await expect(add).toBeVisible();
  await settle(page);
  const icon = await svgInk(add.locator('[data-blok-popover-item-icon]'));

  expect(Math.abs((await textInk(page.locator('[data-blok-database-template-header]'))).left - icon.left)).toBeLessThanOrEqual(1);
  expect(Math.abs((await textInk(page.locator('[data-blok-database-template-description]'))).left - icon.left)).toBeLessThanOrEqual(1);
});

test('N: the tab menu\'s Source picker puts its icons on the placeholder\'s line, and its labels on the icons\'', async ({ page }) => {
  await mount(page, otherDatabase());
  await page.locator('[data-blok-database-tab][data-view-id="v1"]').click();
  await page.locator('[data-blok-item-name="database-view-source"]').click();
  await expect(page.getByTestId('database-source-search')).toBeVisible();
  await settle(page);
  const ink = await panelInk(page);
  const icons = median(ink.icons);

  expect(ink.icons.length).toBeGreaterThanOrEqual(1);
  expect(Math.abs((ink.placeholder ?? 0) - icons)).toBeLessThanOrEqual(1);
  for (const head of ink.heads) expect(Math.abs(head - icons)).toBeLessThanOrEqual(1);
});
