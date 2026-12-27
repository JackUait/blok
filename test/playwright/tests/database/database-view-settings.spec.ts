/**
 * Phase 3 view settings: the settings panel, filter pills and personal
 * edits, sorts, the advanced filter, grouping, conditional color, search
 * and lock. Behaviour from https://www.notion.com/help/views-filters-and-sorts
 * and research/08; every case checks the saved JSON, not only the DOM.
 */

import type { Locator, Page } from '@playwright/test';

import { generateKeyBetween } from '../../../../src/shared/database/fractional-index';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/** Valid fractional keys. `a000`-style keys are ones the library rejects. */
const rowKey = (i: number): string => Array.from({ length: i }).reduce<string>((key) => generateKeyBetween(key, null), 'a0');

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  {
    id: 'p-stage',
    name: 'Stage',
    type: 'select',
    position: 'a2',
    config: { options: [
      { id: 'o-idea', label: 'Idea', color: 'yellow', position: 'a0' },
      { id: 'o-build', label: 'Build', color: 'blue', position: 'a1' },
    ] },
  },
];

const ROWS: Array<{ id: string; properties: Record<string, unknown> }> = [
  { id: 'r1', properties: { 'p-title': 'Alpha', 'p-amount': 1200, 'p-stage': 'o-idea' } },
  { id: 'r2', properties: { 'p-title': 'Bravo', 'p-amount': 35, 'p-stage': 'o-build' } },
  { id: 'r3', properties: { 'p-title': 'Charlie' } },
];

const blocks = (view: Record<string, unknown> = {}): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: SCHEMA,
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...view }],
      activeViewId: 'v1',
    },
    content: ROWS.map((row) => row.id),
  },
  ...ROWS.map((row, i) => ({
    id: row.id,
    type: 'database-row',
    data: { position: rowKey(i), properties: row.properties },
  })),
];

const mount = async (page: Page, data: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ data: input }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, { data });
  await expect(page.getByRole('grid')).toBeVisible();
};

const savedView = async (page: Page): Promise<Record<string, unknown>> => page.evaluate(async () => {
  const output = await window.blokInstance?.save();
  const db = output?.blocks.find((block) => block.id === 'db-1');

  return (db?.data as { views: Array<Record<string, unknown>> }).views[0];
});

const rowIds = async (page: Page): Promise<string[]> =>
  page.locator('[data-blok-database-table-row]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-id') ?? ''));

const byTestId = (page: Page, id: string): Locator => page.getByTestId(id);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('database view settings', () => {
  test('opens the settings panel and pages forward and back', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();

    const panel = byTestId(page, 'database-view-settings');

    await expect(panel).toBeVisible();
    await expect(panel).toHaveCSS('width', '290px');
    await byTestId(page, 'database-settings-layout').click();
    await expect(byTestId(page, 'database-layout-table')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(byTestId(page, 'database-settings-layout')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });

  // Each page has its own width per language (menu width table): in ru the card is 292, Layout 324.
  test('the card takes each page\'s width and stays 12px from the window edge', async ({ page }) => {
    await page.evaluate(async (input) => {
      document.getElementById('blok')?.remove();
      const holder = document.createElement('div');

      holder.id = 'blok';
      holder.style.cssText = 'max-width:900px;margin:40px auto 0';
      document.body.appendChild(holder);
      window.blokInstance = new window.Blok({ holder, i18n: { locale: 'ru' }, data: { blocks: input } });
      await window.blokInstance.isReady;
    }, blocks());
    await expect(page.getByRole('grid')).toBeVisible();
    await byTestId(page, 'database-toolbar-settings').click();
    const card = page.locator('[data-blok-popover-container]:has([data-blok-testid="database-view-settings"])');
    const box = async (): Promise<{ width: number; gap: number }> => card.evaluate((el) => {
      const rect = el.getBoundingClientRect();

      return { width: Math.round(rect.width), gap: Math.round(window.innerWidth - rect.right) };
    });

    await expect(byTestId(page, 'database-settings-layout')).toBeVisible();
    await expect.poll(box).toEqual({ width: 292, gap: 12 });
    await byTestId(page, 'database-settings-layout').click();
    await expect.poll(box).toEqual({ width: 324, gap: 12 });
    await byTestId(page, 'database-panel-back').click();
    await expect.poll(box).toEqual({ width: 292, gap: 12 });
  });

  test.describe('Add view', () => {
    const tabs = (page: Page): Locator => page.locator('[data-blok-database-tab]');
    const viewNames = async (page: Page): Promise<string[]> => page.evaluate(async () => {
      const output = await window.blokInstance?.save();
      const db = output?.blocks.find((block) => block.id === 'db-1');

      return (db?.data as { views: Array<{ name: string }> }).views.map((view) => view.name);
    });

    test.beforeEach(async ({ page }) => {
      await mount(page, blocks());
      await page.locator('[data-blok-database-add-view]').click();
      await page.locator('[data-blok-database-view-option="list"]').click();
      await expect(byTestId(page, 'database-view-settings')).toBeVisible();
    });

    test('opens a New view panel with the empty name field focused, and Done names the view after its layout', async ({ page }) => {
      const field = byTestId(page, 'database-settings-view-name');
      const done = byTestId(page, 'database-new-view-done');

      await expect(field).toBeFocused();
      await expect(field).toHaveValue('');
      await expect(tabs(page).last()).toHaveText('New view');
      await byTestId(page, 'database-layout-gallery').click();
      await expect(tabs(page).last()).toHaveText('New view');
      await done.scrollIntoViewIfNeeded();
      const inside = await done.evaluate((el) => {
        const button = el.getBoundingClientRect();
        const panel = el.parentElement?.getBoundingClientRect();

        return panel !== undefined && button.left - panel.left === panel.right - button.right && button.width > panel.width / 2;
      });

      expect(inside).toBe(true);
      await done.click();
      await expect(byTestId(page, 'database-view-settings')).toBeHidden();
      await expect(tabs(page).last()).toHaveText('Gallery');
      expect(await viewNames(page)).toEqual(['Table', 'Gallery']);
    });

    test('stays open when it is scrolled after a layout was picked', async ({ page }) => {
      const panel = byTestId(page, 'database-view-settings');

      await byTestId(page, 'database-layout-gallery').click();
      await panel.hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      // The scroll is answered in the next frame. A closing panel fades, but is marked closed at once.
      await panel.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

      await expect(page.locator('[data-blok-popover-opened="true"]').filter({ has: panel })).toHaveCount(1);
      await expect(panel).toBeInViewport();
    });

    test('Escape names the view after its layout and focuses its tab', async ({ page }) => {
      await page.keyboard.press('Escape');

      await expect(byTestId(page, 'database-view-settings')).toBeHidden();
      await expect(tabs(page).last()).toHaveText('List');
      await expect(tabs(page).last()).toBeFocused();
    });

    test('one press on another tab keeps the typed name and shows that tab', async ({ page }) => {
      await page.keyboard.type('Plan');
      await tabs(page).first().click();

      await expect(byTestId(page, 'database-view-settings')).toBeHidden();
      await expect(tabs(page).first()).toHaveAttribute('aria-selected', 'true');
      await expect(tabs(page).last()).toHaveText('Plan');
      expect(await viewNames(page)).toEqual(['Table', 'Plan']);
    });
  });

  test('switches the layout and the load limit', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-layout').click();
    await byTestId(page, 'database-settings-load-limit').click();
    await byTestId(page, 'database-load-limit-10').click();
    await byTestId(page, 'database-panel-back').click();
    await byTestId(page, 'database-layout-list').click();

    await expect(page.locator('[data-blok-database-list]')).toBeVisible();
    expect(await savedView(page)).toMatchObject({ type: 'list', loadLimit: 10 });
  });

  test('keeps a filter personal until Save for everyone', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-filter').click();
    await byTestId(page, 'database-pick-property-p-stage').click();
    await byTestId(page, 'database-filter-option-o-idea').click();
    await page.keyboard.press('Escape');

    expect(await rowIds(page)).toEqual(['r1']);
    expect((await savedView(page)).filters).toEqual([]);

    const pill = page.locator('[data-blok-database-filter-pill][data-filter-id]');

    await expect(pill).toHaveText('Stage: Idea');
    // Gray, not Notion's blue (D3).
    const color = await pill.evaluate((el) => getComputedStyle(el).color);

    expect(color).not.toMatch(/rgb\(39, 131, 222\)/);

    await byTestId(page, 'database-view-save').click();

    expect((await savedView(page)).filters).toEqual([expect.objectContaining({ propertyId: 'p-stage', operator: 'equals', value: ['o-idea'] })]);
    await expect(byTestId(page, 'database-view-save')).toHaveCount(0);
  });

  test('Reset drops a personal sort', async ({ page }) => {
    await mount(page, blocks());
    await page.locator('[data-blok-database-table-column-header][data-property-id="p-amount"] [data-blok-database-table-column-button]').click();
    await page.getByRole('menuitem', { name: 'Sort' }).click();
    await byTestId(page, 'database-header-sort-desc').click();

    expect(await rowIds(page)).toEqual(['r1', 'r2', 'r3']);
    // The arrow is the chip's glyph now (findings V16); the chip reads the property.
    await expect(byTestId(page, 'database-sort-pill')).toHaveText('Amount');
    await expect(byTestId(page, 'database-sort-pill')).toHaveAttribute('data-direction', 'desc');

    await byTestId(page, 'database-view-reset').click();

    await expect(byTestId(page, 'database-sort-pill')).toHaveCount(0);
    expect((await savedView(page)).sorts).toEqual([]);
  });

  test('builds an advanced filter with an Or group', async ({ page }) => {
    await mount(page, blocks({ filterTree: { id: 'root', conjunction: 'and', filterRules: [] } }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-filter').click();
    await byTestId(page, 'database-filter-advanced').click();
    await byTestId(page, 'database-filter-add-rule-root').click();
    await byTestId(page, 'database-filter-add-rule').click();
    await expect(byTestId(page, 'database-filter-add-menu')).toHaveCount(0);
    await byTestId(page, 'database-filter-add-rule-root').click();
    await byTestId(page, 'database-filter-add-rule').click();
    await byTestId(page, 'database-filter-conjunction-root').click();
    await byTestId(page, 'database-filter-conjunction-or').click();

    await expect(byTestId(page, 'database-advanced-pill')).toHaveText('2 rules');
  });

  // notion-motion.md Round 19 §1 (r19-adv-andor.raw): "And ⌄" is 61 wide and reads in full.
  test('shows the whole "And" on the root conjunction button', async ({ page }) => {
    const rule = { propertyId: 'p-title', operator: 'contains', value: '' };

    await mount(page, blocks({ filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'f1', ...rule }, { id: 'f2', ...rule }] } }));
    await byTestId(page, 'database-advanced-pill').click();

    const button = byTestId(page, 'database-filter-conjunction-root');

    await expect(button).toHaveText('And');

    // The popover scales in on open; measure after it settles.
    const fit = await button.evaluate(async (element) => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const label = element.querySelector('[data-blok-database-panel-label]');

      if (label === null) return null;
      const range = document.createRange();

      range.selectNodeContents(label);

      return { text: range.getBoundingClientRect().width, box: label.getBoundingClientRect().width, button: element.getBoundingClientRect().width };
    });

    expect(fit).not.toBeNull();
    expect(fit?.text).toBeLessThanOrEqual(fit?.box ?? 0);
    expect(fit?.button).toBeGreaterThanOrEqual(61);
  });

  test('groups by a select and hides a group', async ({ page }) => {
    await mount(page, blocks({ groupBy: 'p-stage' }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-group').click();
    await byTestId(page, 'database-group-visible-o-build').click();

    await expect(page.locator('[data-blok-database-table-group][data-group-key="o-build"]')).toHaveCount(0);
    expect((await savedView(page)).hiddenGroups).toEqual([{ id: 'o-build' }]);
  });

  // research/22 §7, Notion shots 37/38: the Range fields live on the "Number by" page.
  test('sets a number Range on the Number by page, not the Group page', async ({ page }) => {
    await mount(page, blocks({ groupBy: 'p-amount' }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-group').click();
    await byTestId(page, 'database-group-number-by').click();
    await byTestId(page, 'database-group-number-by-range').click();

    const panel = byTestId(page, 'database-view-settings');

    await expect(panel.locator('[data-blok-database-panel-header]')).toHaveText('Number by');
    await expect(byTestId(page, 'database-group-number-by-range')).toHaveAttribute('aria-checked', 'true');
    await expect(byTestId(page, 'database-group-rangeStart')).toHaveValue('0');
    await expect(byTestId(page, 'database-group-rangeEnd')).toHaveValue('1000');

    const size = byTestId(page, 'database-group-rangeSize');

    await size.fill('');
    await size.pressSequentially('50');

    await expect(size).toHaveValue('50');
    await expect(byTestId(page, 'database-group-range-example')).toHaveText('0 to 50, 50 to 100, ...');
    await expect.poll(async () => (await savedView(page)).groupSettings).toMatchObject({ numberBy: 'range', rangeSize: 50 });

    await byTestId(page, 'database-panel-back').click();

    await expect(panel.locator('[data-blok-database-panel-header]')).toHaveText('Group');
    await expect(byTestId(page, 'database-group-number-by')).toContainText('Range');
    await expect(byTestId(page, 'database-group-rangeStart')).toHaveCount(0);
    await expect(byTestId(page, 'database-group-range-example')).toHaveCount(0);
  });

  test('colors rows that match a rule', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-color').click();
    await byTestId(page, 'database-color-add').click();
    await byTestId(page, 'database-pick-property-p-amount').click();

    // notion-motion.md Round 21 §1: a new Number rule starts on Green.
    await expect(page.locator('[data-row-id="r1"][data-blok-database-color="green"]')).toHaveCount(1);
    await expect(page.locator('[data-row-id="r3"][data-blok-database-color]')).toHaveCount(0);
  });

  // notion-motion.md Round 20 §4 (r20-cc-list-style.raw, r20-cc-is.raw, r20-cc-selval.raw), Round 21 §1 (r21-cc-*-cc.raw).
  test('lays out conditional color cards and the value field at Notion\'s sizes', async ({ page }) => {
    await mount(page, blocks({ colorRules: [
      { id: 'c1', propertyId: 'p-stage', operator: 'is_not_empty', value: null, color: 'match' },
      { id: 'c2', propertyId: 'p-stage', operator: 'equals', value: null, color: 'match' },
      { id: 'c3', propertyId: 'p-amount', operator: 'equals', value: null, color: 'gray' },
      { id: 'c4', propertyId: 'p-title', operator: 'contains', value: null, color: 'gray' },
    ] }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-color').click();
    await byTestId(page, 'database-color-value-c2').click();
    await expect(byTestId(page, 'database-filter-value-picker')).toBeVisible();

    const box = await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const rect = (selector: string): DOMRect | undefined => document.querySelector(selector)?.getBoundingClientRect();
      const one = rect('[data-blok-testid="database-color-rule-c1"]');
      const two = rect('[data-blok-testid="database-color-rule-c2"]');
      const wrapper = rect('[data-blok-testid="database-color-value-c2"]');
      const field = rect('[data-blok-testid="database-color-value-c2"] [data-blok-database-color-rule-field]');
      const flyout = rect('[data-blok-testid="database-filter-value-picker"]');
      const three = rect('[data-blok-testid="database-color-rule-c3"]');
      const input = rect('[data-blok-testid="database-color-rule-c3"] [data-blok-database-color-rule-box]');
      const four = rect('[data-blok-testid="database-color-rule-c4"]');
      const name = document.querySelector('[data-blok-testid="database-color-rule-c1"] [data-blok-database-color-rule-name]');
      const label = document.querySelector('[data-blok-testid="database-color-operator-c1"] [data-blok-database-chip-operator-label]');
      const textRect = (node: Element | null | undefined): DOMRect | undefined => {
        if (!node) return undefined;
        const range = document.createRange();

        range.selectNodeContents(node);

        return range.getBoundingClientRect();
      };
      const nameText = textRect(name);
      const labelText = textRect(label);

      if (!one || !two || !wrapper || !field || !flyout || !three || !input || !four || !nameText || !labelText) return null;

      return {
        card: [one.width, one.height],
        wrapper: [wrapper.x - two.x, wrapper.y - two.y, wrapper.width, wrapper.height],
        field: [field.x - two.x, field.y - two.y, field.width, field.height],
        flyout: [flyout.x - wrapper.x, flyout.y - wrapper.bottom, flyout.width],
        input: [input.x - three.x, input.y - three.y, input.width, input.height],
        heights: [two.height, three.height, four.height],
        gap: Math.round((labelText.x - nameText.right) * 10) / 10,
      };
    });

    // The page is 292 in en (menu width table), not Notion's 290: a card and its fields are 2 wider.
    expect(box?.card).toEqual([260, 100]);
    expect(box?.heights).toEqual([143, 141, 137]);
    expect(box?.gap).toBe(4);
    expect(box?.wrapper).toEqual([9, 36, 242, 34]);
    expect(box?.field).toEqual([13, 38, 234, 30]);
    expect(box?.flyout).toEqual([0, 4, 240]);
    // r21-cc-num-field.raw: a 28 tall box 36 down the card.
    expect(box?.input).toEqual([13, 36, 234, 28]);
  });

  // notion-motion.md Round 21 §1 (r21-cc-add3.raw, r21-cc-add3-srch.raw): the property list opens above
  // "Add another" when it does not fit below, its bottom 4 over the button, and keeps that bottom while filtered.
  test('opens the color property list above "Add another" when it does not fit below', async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 560 });
    await mount(page, blocks({ colorRules: [
      { id: 'c1', propertyId: 'p-stage', operator: 'is_not_empty', value: null, color: 'match' },
      { id: 'c2', propertyId: 'p-amount', operator: 'is_not_empty', value: null, color: 'green' },
      { id: 'c3', propertyId: 'p-title', operator: 'is_not_empty', value: null, color: 'green' },
    ] }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-color').click();
    await byTestId(page, 'database-color-add').click();
    await expect(byTestId(page, 'database-color-property-picker')).toBeVisible();
    // The click may scroll the panel, so the button is read once the list is open.
    const settled = async (): Promise<{ top: number; bottom: number; add: number } | null> => page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const rect = document.querySelector('[data-blok-testid="database-color-property-picker"]')?.getBoundingClientRect();
      const add = document.querySelector('[data-blok-testid="database-color-add"]')?.getBoundingClientRect();

      return rect === undefined || add === undefined ? null : { top: rect.top, bottom: rect.bottom, add: add.top };
    });
    const full = await settled();

    expect(full?.bottom).toBeCloseTo((full?.add ?? 0) - 4, 0);

    await page.keyboard.type('Am');
    await expect(byTestId(page, 'database-pick-property-p-stage')).toHaveCount(0);
    // The list re-places on its next resize callback.
    await expect.poll(async () => Math.round((await settled())?.bottom ?? 0)).toBe(Math.round((full?.add ?? 0) - 4));
    expect((await settled())?.top).toBeGreaterThan(full?.top ?? 0);
  });

  // notion-motion.md Round 22 §6 (r22-flip-cc-op.raw): a rule's operator list opens above its button, its bottom on the
  // button's top, when it does not fit below.
  test('opens a color rule\'s operator list above its button when it does not fit below', async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 530 });
    await mount(page, blocks({ colorRules: [
      { id: 'c1', propertyId: 'p-stage', operator: 'is_not_empty', value: null, color: 'match' },
      { id: 'c2', propertyId: 'p-amount', operator: 'is_not_empty', value: null, color: 'green' },
      { id: 'c3', propertyId: 'p-stage', operator: 'is_not_empty', value: null, color: 'match' },
      { id: 'c4', propertyId: 'p-title', operator: 'is_not_empty', value: null, color: 'green' },
    ] }));
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-color').click();
    await byTestId(page, 'database-color-apply-c4').scrollIntoViewIfNeeded();
    await byTestId(page, 'database-color-operator-c4').click();
    await expect(byTestId(page, 'database-filter-operator-picker')).toBeVisible();
    const placed = await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const list = document.querySelector('[data-blok-testid="database-filter-operator-picker"]')?.getBoundingClientRect();
      const button = document.querySelector('[data-blok-testid="database-color-operator-c4"]')?.getBoundingClientRect();

      return list === undefined || button === undefined ? null : { bottom: list.bottom, button: button.top, belowEnd: button.bottom + list.height };
    });

    expect(placed?.belowEnd).toBeGreaterThan(530 - 12);
    expect(placed?.bottom).toBeCloseTo(placed?.button ?? 0, 0);
  });

  // notion-motion.md Round 23 §1 (r23-flipH-*.raw): the Date filter popover is at most half the window tall and keeps
  // 8 from the window's top and bottom. Under a chip at 277 it opens above at 530 and slides up over the chip at 600.
  const placeDateFilter = async (page: Page, height: number): Promise<{ top: number; bottom: number; height: number; chipTop: number; chipBottom: number } | null> => {
    await page.setViewportSize({ width: 1512, height });
    const [database, ...rows] = blocks({ filters: [{ id: 'f1', propertyId: 'p-due', operator: 'equals', value: null }] });
    const data = database.data as { schema: unknown[] };

    await mount(page, [{ ...database, data: { ...data, schema: [...data.schema, { id: 'p-due', name: 'Due', type: 'date', position: 'a3' }] } }, ...rows]);
    await page.evaluate(() => {
      const holder = document.getElementById('blok');

      if (holder !== null) holder.style.marginTop = '0px';
      const chip = document.querySelector('[data-blok-testid="database-filter-pill-f1"]')?.getBoundingClientRect();

      if (holder !== null && chip !== undefined) holder.style.marginTop = `${277 - chip.top}px`;
    });
    await byTestId(page, 'database-filter-pill-f1').click();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const holder = document.getElementById('blok');
      const chip = document.querySelector('[data-blok-testid="database-filter-pill-f1"]')?.getBoundingClientRect();

      if (holder !== null && chip !== undefined) holder.style.marginTop = `${parseFloat(holder.style.marginTop) + 277 - chip.top}px`;
    });
    await byTestId(page, 'database-filter-pill-f1').click();
    await expect(byTestId(page, 'database-filter-popover')).toBeVisible();
    const placed = await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const panel = document.querySelector('[data-blok-testid="database-filter-popover"]');
      const box = panel?.closest('[data-blok-popover-container]')?.getBoundingClientRect();
      const chip = document.querySelector('[data-blok-testid="database-filter-pill-f1"]')?.getBoundingClientRect();

      return box === undefined || chip === undefined ? null : { top: box.top, bottom: box.bottom, height: box.height, chipTop: chip.top, chipBottom: chip.bottom };
    });

    return placed;
  };

  test('opens a Date filter popover above its chip, half the window tall, in a 530-tall window', async ({ page }) => {
    const placed = await placeDateFilter(page, 530);

    expect(placed?.chipTop).toBeCloseTo(277, 0);
    expect(placed?.height).toBeCloseTo(265, 0);
    expect(placed?.bottom).toBeCloseTo(277 - 4, 0);
    expect(placed?.top).toBeCloseTo(8, 0);
  });

  test('slides a Date filter popover up over its chip, 8 from the bottom, in a 600-tall window', async ({ page }) => {
    const placed = await placeDateFilter(page, 600);

    expect(placed?.chipTop).toBeCloseTo(277, 0);
    expect(placed?.height).toBeCloseTo(300, 0);
    expect(placed?.bottom).toBeCloseTo(600 - 8, 0);
    expect(placed?.top).toBeLessThan(placed?.chipBottom ?? 0);
  });

  test('searches rows by title and property text', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-search').click();
    await page.keyboard.type('bra');

    await expect.poll(() => rowIds(page)).toEqual(['r2']);
  });

  test('a locked database keeps its views but takes data', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-lock').click();
    await page.keyboard.press('Escape');

    await expect(byTestId(page, 'database-toolbar-locked')).toBeVisible();
    const locked = await page.evaluate(async () => {
      const output = await window.blokInstance?.save();
      const db = output?.blocks.find((block) => block.id === 'db-1');

      return (db?.data as { schema: Array<{ type: string; databaseLocked?: boolean }> }).schema.find((p) => p.type === 'title')?.databaseLocked;
    });

    expect(locked).toBe(true);
  });

  test('Enter on the focused Locked button opens its menu and inserts no block', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-lock').click();
    await page.keyboard.press('Escape');
    const count = (): Promise<number | undefined> => page.evaluate(() => window.blokInstance?.blocks.getBlocksCount());
    const before = await count();

    await byTestId(page, 'database-toolbar-locked').focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('[data-blok-popover-opened] [data-blok-item-name^="database-unlock"]').first()).toBeVisible();
    expect(await count()).toBe(before);
  });

  test('Enter on the focused add-view "+" opens its menu once and inserts no block', async ({ page }) => {
    await mount(page, blocks());
    const count = (): Promise<number | undefined> => page.evaluate(() => window.blokInstance?.blocks.getBlocksCount());
    const before = await count();

    await page.locator('[data-blok-database-add-view]').first().focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('[data-blok-database-view-option="board"]')).toHaveCount(1);
    await expect(page.locator('[data-blok-database-view-option="board"]')).toBeVisible();
    expect(await count()).toBe(before);
  });

  test('A1a Active switch reads differently on and off without painting its row', async ({ page }) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-blok-theme', 'light'));
    const data = blocks().map((block) => block.id === 'db-1' ? {
      ...block,
      data: {
        ...block.data,
        automations: {
          version: 1,
          definitions: [{
            id: 'active-switch', name: 'Active switch', status: 'active',
            scope: { type: 'database' }, triggerMode: 'any',
            triggers: [{ id: 'added', type: 'pageAdded' }],
            actions: [{
              id: 'set-amount', type: 'editProperty', target: 'triggerRow',
              propertyId: 'p-amount', value: 42,
            }],
          }],
        },
      },
    } : block);

    await mount(page, data);
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-automations').click();
    await byTestId(page, 'database-automation-open-active-switch').click();
    await page.mouse.move(0, 0);
    const active = byTestId(page, 'database-automation-active');
    const read = () => active.evaluate((control) => {
      const track = control.querySelector('[data-blok-database-switch-track]');

      if (!(track instanceof HTMLElement)) throw new Error('missing Active switch track');
      const style = getComputedStyle(control);

      return { trackFill: getComputedStyle(track).backgroundColor, rowFill: style.backgroundColor, ink: style.color };
    });

    await expect(active).toHaveAttribute('aria-checked', 'true');
    const on = await read();

    await active.click();
    await page.mouse.move(0, 0);
    await expect(active).toHaveAttribute('aria-checked', 'false');
    // The hover fill fades out after the pointer leaves; wait for it to settle.
    await expect.poll(async () => (await read()).rowFill).toBe(on.rowFill);
    const off = await read();

    expect(on.trackFill).not.toBe(off.trackFill);
    expect(on.rowFill).toBe('rgba(0, 0, 0, 0)');
    expect(off.rowFill).toBe(on.rowFill);
    expect(off.ink).toBe(on.ink);
  });

  test('toggle switch knob moves 12px over 200ms ease-out', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    const knob = byTestId(page, 'database-settings-lock').locator('[data-blok-database-switch-knob]');

    await expect(knob).toHaveCSS('transition', /transform 0.2s ease-out/);
    await byTestId(page, 'database-settings-lock').click();
    await expect(knob).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 12, 0)');
  });

  // notion-live/settings.png and vs-propvis.png, panel box top y 130 (motion-vspage.json): field box 49–79.
  // Menu geometry: rows are plates 4 in (282 wide), 28 tall on a 29px step on both pages.
  // Gap rules 4 and 9: a line 11 under a row, a label's text 16 under the line, its row 9 under the text.
  test('lays out the root and Property visibility pages on the menu geometry', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    const panel = byTestId(page, 'database-view-settings');
    const boxes = async (selectors: string[]): Promise<Array<{ top: number; bottom: number; left: number; width: number; height: number }>> =>
      panel.evaluate((root, list) => {
        const origin = root.getBoundingClientRect();

        return list.map((selector) => {
          const r = (root.querySelector(selector) ?? root).getBoundingClientRect();

          return { top: r.top - origin.top, bottom: r.bottom - origin.top, left: r.left - origin.left, width: r.width, height: r.height };
        });
      }, selectors);

    const [field, layout, visibility, separator, source] = await boxes([
      '[data-blok-testid="database-settings-view-name"]',
      '[data-blok-testid="database-settings-layout"]',
      '[data-blok-testid="database-settings-properties"]',
      '[data-blok-database-panel-separator]',
      '[data-blok-testid="database-settings-source"]',
    ]);
    const beforeSeparator = await panel.evaluate((root) => {
      const line = root.querySelector('[data-blok-database-panel-separator]');
      const row = line?.previousElementSibling;

      return row === null || row === undefined ? 0 : row.getBoundingClientRect().bottom - root.getBoundingClientRect().top;
    });
    const labelText = async (selector: string): Promise<{ top: number; bottom: number }> => panel.evaluate((root, sel) => {
      const range = document.createRange();

      range.selectNodeContents(root.querySelector(sel) ?? root);
      const r = range.getBoundingClientRect();
      const top = root.getBoundingClientRect().top;

      return { top: r.top - top, bottom: r.bottom - top };
    }, selector);
    const sourceLabel = await labelText('[data-blok-database-panel-separator] + [data-blok-database-panel-section]');

    expect(field.top + field.height / 2).toBeCloseTo(64, 0);
    expect(layout.top).toBeCloseTo(86, 0);
    expect(visibility.top - layout.top).toBeCloseTo(29, 0);
    expect(layout.width).toBe(282);
    expect(layout.left).toBe(4);
    expect(separator.height).toBe(1);
    expect(separator.top - beforeSeparator).toBeCloseTo(11, 0);
    expect(sourceLabel.top - separator.bottom).toBeCloseTo(16, 0);
    expect(source.top - sourceLabel.bottom).toBeCloseTo(9, 0);

    await byTestId(page, 'database-settings-properties').click();
    const [search, label, first, second] = await boxes([
      '[data-blok-testid="database-property-search"]',
      '[data-blok-database-property-visibility-header]',
      '[data-blok-database-panel-list-item]',
      '[data-blok-database-panel-list-item] + [data-blok-database-panel-list-item]',
    ]);

    expect(search.top + search.height / 2).toBeCloseTo(64, 0);
    expect(label.top + label.height / 2).toBeCloseTo(110, 0);
    expect(first.top - (await labelText('[data-blok-database-property-visibility-header] > [data-blok-database-panel-section]')).bottom).toBeCloseTo(9, 0);
    expect(second.top - first.top).toBe(29);
    expect(first.width).toBe(282);
  });

  // research/10 L16 and research/35 L197: a property opens its Edit property panel; New property asks for a name and a type.
  test('Edit properties opens a property\'s editor and New property', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-edit-properties').click();
    await expect(byTestId(page, 'database-edit-properties-search')).toBeFocused();
    await byTestId(page, 'database-edit-property-p-amount').click();

    await expect(byTestId(page, 'database-view-settings')).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Property name' })).toHaveValue('Amount');
    await page.keyboard.press('Escape');

    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-edit-properties').click();
    await byTestId(page, 'database-edit-properties-new').click();
    const name = page.getByRole('textbox', { name: 'Property name' });

    await expect(name).toBeVisible();
    await expect(name).toHaveValue('');
  });

  // research/27 §7 and research/36 §3.2: Notion's second ArrowDown from the name field lights the first row.
  // The icon and ⓘ buttons beside the field took two more presses, with no visible highlight.
  test('ArrowDown from a property\'s name field reaches the first row on the second press', async ({ page }) => {
    await mount(page, blocks());
    await byTestId(page, 'database-toolbar-settings').click();
    await byTestId(page, 'database-settings-edit-properties').click();
    await byTestId(page, 'database-edit-property-p-amount').click();
    const panel = page.locator('[data-blok-popover-opened="true"]');

    await expect(panel.getByRole('textbox', { name: 'Property name' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(panel.locator('[data-blok-item-name="changeType"]')).toHaveAttribute('data-blok-focused', 'true');
    await page.keyboard.press('Escape');

    await page.getByRole('columnheader', { name: 'Amount', exact: true }).click();
    await panel.getByRole('textbox', { name: 'Property name' }).click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(panel.locator('[data-blok-item-name="editProperty"]')).toHaveAttribute('data-blok-focused', 'true');
  });

  // notion-motion.md Round 80: the Sort picker's checkmark drew the global black, not the row's database ink.
  for (const theme of ['light', 'dark'] as const) {
    test(`a chosen row's checkmark takes its row's ink (${theme})`, async ({ page }) => {
      await mount(page, blocks({ groupBy: 'p-stage' }));
      if (theme === 'dark') {
        await page.evaluate(() => window.blokInstance?.theme.set('dark'));
      }
      await byTestId(page, 'database-toolbar-settings').click();
      await byTestId(page, 'database-settings-group').click();
      await byTestId(page, 'database-group-sort').click();

      const check = page.locator('[data-blok-database-panel-check]').filter({ visible: true }).first();

      await expect(check).toBeVisible();
      const inks = await check.evaluate((element) => ({
        check: getComputedStyle(element).color,
        row: getComputedStyle(element.closest('[data-blok-database-panel-row]') ?? element.parentElement ?? element).color,
      }));

      expect(inks.check).toBe(inks.row);
    });
  }

  test('Cmd/Ctrl+Alt+T folds every group', async ({ page }) => {
    await mount(page, blocks({ groupBy: 'p-stage' }));
    await page.keyboard.press('ControlOrMeta+Alt+KeyT');

    await expect(page.locator('[data-blok-database-table-group]:not([data-collapsed])')).toHaveCount(0);
  });
});
