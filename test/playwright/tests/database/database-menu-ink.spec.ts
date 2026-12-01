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

/** The middle value: drawings vary 1-2px, so a line is the typical one. */
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);

  return sorted[Math.floor(sorted.length / 2)];
};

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

const openPeek = async (page: Page): Promise<void> => {
  const row = page.locator('[data-row-id="r1"]').first();

  await row.hover();
  await row.locator('[data-blok-database-table-open]').click();
  await expect(page.locator('[data-blok-database-drawer]')).toBeVisible();
  await settle(page);
};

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
