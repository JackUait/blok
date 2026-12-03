/**
 * Database menu widths: each menu opens at its width from the menu width table
 * (src/components/utils/popover/menu-width.ts), in English and in a language where the table grows it.
 */
import type { Locator, Page } from '@playwright/test';

import { menuWidth, type MenuWidthId } from '../../../../src/components/utils/popover/menu-width';
import { DATABASE_MENUS } from '../../fixtures/menu-geometry/database-menus';
import { DATABASE_EDITORS } from '../../fixtures/menu-geometry/database-editors';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

type Blocks = Array<Record<string, unknown>>;
type Opener = (page: Page) => Promise<Locator>;

const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };
const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a2', config: { options: [{ id: 'o-todo', label: 'Not started', color: 'gray', position: 'a0' }, { id: 'o-doing', label: 'In progress', color: 'blue', position: 'a1' }] } },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a3' },
  {
    id: 'p-status', name: 'Status', type: 'status', position: 'a4',
    config: { options: [{ id: 's-todo', label: 'Not started', color: 'default', position: 'a0', groupId: 'toDo' }, { id: 's-ip', label: 'In progress', color: 'blue', position: 'a1', groupId: 'inProgress' }] },
  },
];
const ROWS = [
  { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-todo', 'p-due': '2026-12-09' },
  { 'p-title': 'Beta', 'p-amount': 5, 'p-stage': 'o-doing', 'p-due': '2026-12-12' },
];
const view = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'v1', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...extra });
const database = (views: Blocks, rows: Blocks = ROWS, schema: Blocks = SCHEMA, more: Blocks = []): Blocks => [
  { id: 'db-1', type: 'database', data: { title: 'Tasks', schema, views, activeViewId: String(views[0].id) }, content: [...rows.map((_, i) => `r${i + 1}`), ...more.map((b) => String(b.id))] },
  ...rows.map((properties, i) => ({ id: `r${i + 1}`, type: 'database-row', parent: 'db-1', ...META, data: { position: `a${i}`, properties } })),
  ...more,
];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async (input) => {
    type Editor = { destroy?: () => unknown; isReady: Promise<void> };
    const win = window as unknown as {
      Blok: new (config: Record<string, unknown>) => Editor;
      blokInstance?: Editor;
      BlokDatabase: unknown;
      BlokDatabaseRow: unknown;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:200px auto 0';
    document.body.appendChild(holder);
    win.blokInstance = new win.Blok({
      holder,
      data: { blocks: input },
      tools: { database: { class: win.BlokDatabase }, 'database-row': { class: win.BlokDatabaseRow } },
    });
    await win.blokInstance.isReady;
  }, blocks);
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
const opened = (page: Page): Locator => page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();
const custom = (page: Page, cls: string): Locator => page.locator(`[data-blok-popover-custom-class~='${cls}'] [data-blok-popover-container]:visible`).last();
const cardOf = (page: Page, inner: string): Locator => page.locator(`[data-blok-popover-container]:has(${inner}):visible`).last();
const byId = (page: Page, id: string): Locator => page.locator(`[data-blok-testid="${id}"]`);

const openPeek = async (page: Page, row = 'r1'): Promise<Locator> => {
  // A linked view inside a row page tab draws the same rows, hidden.
  const line = page.locator(`[data-blok-database-table-row][data-row-id="${row}"]`).filter({ visible: true }).first();

  await line.hover();
  await line.locator('[data-blok-database-table-open]').click();
  await page.waitForFunction(() => {
    const drawer = document.querySelector<HTMLElement>('[data-blok-database-drawer]');

    return drawer !== null && drawer.hasAttribute('data-open') && drawer.getAnimations().length === 0;
  });

  return page.locator('[data-blok-database-drawer]');
};

const templateDb = (): Blocks => database([view()], [{ 'p-title': 'Alpha' }], SCHEMA, [
  { id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a9', properties: { 'p-title': 'Standup' }, template: true } },
]);
const openTemplateSub = async (page: Page): Promise<void> => {
  await page.getByTestId('database-toolbar-new-menu').click();
  await page.locator('[data-blok-item-name="template-tpl"]').getByTestId('popover-item-more').click();
  await page.locator('[data-blok-item-name="template-tpl-repeat"]').waitFor();
};
const tableSelect = async (page: Page): Promise<void> => {
  await mount(page, database([view()]));
  const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]');

  await row.hover();
  await row.locator('[data-blok-database-table-row-checkbox]').click();
  await page.locator('[data-blok-database-table-selection-bar]').waitFor();
};
const openOptionsEditor = async (page: Page, propertyId: string): Promise<void> => {
  await mount(page, database([view()]));
  await page.locator(`[data-blok-database-table-column-header][data-property-id="${propertyId}"]`).first().click();
  await page.locator('[data-blok-popover-opened="true"] [data-blok-item-name="editProperty"]').click();
  await page.locator('[data-blok-database-options-editor]').waitFor();
};
const sortPanel = async (page: Page): Promise<void> => {
  await mount(page, database([view({ sorts: [{ id: 's1', propertyId: 'p-due', direction: 'asc' }] })]));
  await byId(page, 'database-sort-pill').click();
  await byId(page, 'database-sort-panel').waitFor();
};
const tabbedBlocks = (): Blocks => [
  {
    id: 'db-1', type: 'database',
    data: {
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0', pageLayoutStructure: 'tabbed', pageLayoutTabsId: 'lt' }],
      views: [view({ name: 'Table' })], activeViewId: 'v1',
    },
    content: ['r1', 'r2', 'lt'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'p-title': 'Bravo' } } },
  { id: 'lt', type: 'tabs', parent: 'db-1', data: {}, content: ['tc', 'tv'] },
  { id: 'tc', type: 'tab', parent: 'lt', data: { title: '' } },
  { id: 'tv', type: 'tab', parent: 'lt', data: { title: 'Roadmap' }, content: ['lv'] },
  {
    id: 'lv', type: 'database', parent: 'tv',
    data: { title: '', schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }], views: [{ id: 'lvv', name: 'Roadmap', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }], activeViewId: 'lvv', source: { databaseId: 'db-1' } },
  },
];
const BACKLINK_BLOCKS: Blocks = [
  { id: 'top', type: 'paragraph', data: { text: [{ text: 'See ' }, { embed: { page: { id: 'r1' } } }] } },
  { id: 'db-1', type: 'database', data: { title: 'Tasks', schema: [SCHEMA[0]], views: [view()], activeViewId: 'v1' }, content: ['r1'] },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
];

/** Openers that read no translated words, so they work in any language. */
const OPENERS: Partial<Record<MenuWidthId, Opener>> = {
  'database-row-menu': async (page) => {
    await mount(page, database([view()]));
    const row = page.locator('[data-row-id="r1"]').first();

    await row.hover();
    await row.locator('[data-blok-database-table-row-handle]').click();

    return custom(page, 'blok-database-card-menu');
  },
  'database-board-card-menu': async (page) => {
    await mount(page, database([view({ type: 'board', groupBy: 'p-stage' })]));
    const card = page.locator('[data-blok-database-card]').first();

    await card.hover();
    await card.locator('[data-blok-database-card-menu]').click();

    return custom(page, 'blok-database-card-menu');
  },
  'database-column-menu': async (page) => {
    await mount(page, database([view()]));
    await page.locator('[data-blok-database-table-column-header][data-property-id="p-amount"]').first().click();

    return custom(page, 'blok-database-column-menu');
  },
  'database-view-tab-menu': async (page) => {
    await mount(page, database([view(), view({ id: 'v2', position: 'a1' })]));
    await page.locator('[data-blok-database-tab][data-view-id="v1"]').click();

    return custom(page, 'blok-database-column-menu');
  },
  'database-title-menu': async (page) => {
    await mount(page, database([view()]));
    await page.locator('[data-blok-database-title]').first().hover();
    await page.locator('[data-blok-database-title-more]').first().click();

    return custom(page, 'blok-database-title-menu');
  },
  'database-group-menu': async (page) => {
    await mount(page, database([view({ type: 'board', groupBy: 'p-stage' })]));
    const column = page.locator('[data-blok-database-column][data-option-id="o-doing"]');

    await column.locator('[data-blok-database-column-header]').hover();
    await column.locator('[data-blok-database-column-menu]').click();

    return custom(page, 'blok-database-group-menu');
  },
  'db-table-group-menu': async (page) => {
    await mount(page, database([view({ groupBy: 'p-stage' })]));
    const header = page.locator('[data-blok-database-table-group-header]').first();

    await header.hover();
    await header.locator('[data-blok-database-table-group-menu]').click();

    return opened(page);
  },
  'database-lock-menu': async (page) => {
    await mount(page, database([view()], ROWS, [{ ...SCHEMA[0], databaseLocked: true }, SCHEMA[1]]));
    await page.getByTestId('database-toolbar-locked').first().click();

    return custom(page, 'blok-database-lock-menu');
  },
  'database-peek-mode-menu': async (page) => {
    await mount(page, database([view()]));
    await openPeek(page);
    await page.locator('[data-blok-database-peek-mode]').click();

    return custom(page, 'blok-database-peek-mode-menu');
  },
  'database-peek-property-menu': async (page) => {
    await mount(page, database([view()]));
    await openPeek(page);
    await page.locator('[data-blok-database-drawer-prop-label]').filter({ hasText: 'Amount' }).first().click();

    return custom(page, 'blok-database-row-page-menu');
  },
  'database-peek-edit-property': async (page) => {
    await mount(page, database([view()]));
    await openPeek(page);
    await page.locator('[data-blok-database-drawer-prop-label]').filter({ hasText: 'Amount' }).first().click();
    await page.locator('[data-blok-popover-opened] [data-blok-item-name="editProperty"]').last().click();

    return custom(page, 'blok-database-property-panel');
  },
  'db-peek-row-tab-menu': async (page) => {
    await mount(page, tabbedBlocks());
    await openPeek(page, 'r2');
    // The row page's own tab, not the tabs block pill or the linked view's tab.
    const roadmap = page.locator('[data-blok-database-drawer] button[role="tab"][data-tab-id="tv"]:not([data-blok-tabs-pill])');

    await roadmap.click();
    await roadmap.click();
    await page.locator('[data-blok-popover-opened] [data-blok-popover-item]').first().waitFor();

    return opened(page);
  },
  'db-property-type-picker': async (page) => {
    await mount(page, database([view()]));
    await page.locator('[data-blok-database-table-add-property]').first().click();

    return page.locator('[data-blok-database-property-type-popover]');
  },
  'db-sort-direction-flyout': async (page) => {
    await sortPanel(page);
    await byId(page, 'database-sort-direction-s1').click();

    return cardOf(page, '[data-blok-testid="database-sort-direction-picker"]');
  },
  'db-template-submenu': async (page) => {
    await mount(page, templateDb());
    await openTemplateSub(page);

    return opened(page);
  },
};

/** The rest, opened as the lab did; some read English words. */
const ENGLISH_OPENERS: Partial<Record<MenuWidthId, Opener>> = {
  'db-timeline-zoom': async (page) => {
    await mount(page, database([view({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' })]));
    await page.locator('[data-blok-database-timeline-zoom]').click();

    return opened(page);
  },
  'db-relation-related-to': async (page) => {
    await mount(page, [...database([view()]), { id: 'db-2', type: 'database', data: { title: 'Notes', schema: [SCHEMA[0]], views: [view({ id: 'w1' })], activeViewId: 'w1' }, content: [] }]);
    await openPeek(page);
    await page.locator('[data-blok-database-drawer-add-prop]').click();
    await page.locator('[data-blok-database-property-type-option="relation"]').click();

    return page.locator('[data-blok-database-related-to] [data-blok-popover-container]').last();
  },
  'db-peek-add-property': async (page) => {
    await mount(page, database([view()]));
    await openPeek(page);
    await page.locator('[data-blok-database-drawer-add-prop]').click();

    return page.locator('[data-blok-database-property-type-popover]').last();
  },
  'db-template-repeat-presets': async (page) => {
    await mount(page, templateDb());
    await openTemplateSub(page);
    await page.locator('[data-blok-item-name="template-tpl-repeat"]').click();
    await page.locator('[data-blok-item-name="template-repeat-week"]').waitFor();

    return opened(page);
  },
  'db-template-cadence': async (page) => {
    await mount(page, templateDb());
    await openTemplateSub(page);
    await page.locator('[data-blok-item-name="template-tpl-repeat"]').click();
    await page.locator('[data-blok-item-name="template-repeat-week"]').click();
    await page.locator('[data-blok-item-name="template-repeat-cadence"]').waitFor();

    return cardOf(page, '[data-blok-item-name="template-repeat-cadence"]');
  },
  'db-selection-more': async (page) => {
    await tableSelect(page);
    await page.locator('[data-blok-database-table-selection-more]').click();

    return opened(page);
  },
  'db-selection-bulk-edit': async (page) => {
    await tableSelect(page);
    await page.keyboard.press('ControlOrMeta+/');

    return opened(page);
  },
  'db-table-load-limit': async (page) => {
    await mount(page, database([view({ loadLimit: 10 })], Array.from({ length: 12 }, (_, i) => ({ 'p-title': `Row ${i + 1}` }))));
    await page.locator('[data-blok-database-table-load-limit-menu]').click();

    return opened(page);
  },
  'db-peek-backlinks': async (page) => {
    await mount(page, BACKLINK_BLOCKS);
    await openPeek(page);
    await page.locator('[data-blok-database-drawer-title]').hover();
    await page.locator('[data-blok-database-drawer-backlinks]').click();

    return opened(page);
  },
  'db-options-flyout': async (page) => {
    await openOptionsEditor(page, 'p-stage');
    const option = page.locator('[data-blok-database-options-editor] [data-blok-database-select-option]').first();

    await option.hover();
    await option.locator('[data-blok-database-select-option-menu]').click();

    return custom(page, 'blok-database-row-option-menu');
  },
  'db-status-group-menu': async (page) => {
    await openOptionsEditor(page, 'p-status');
    const option = page.locator('[data-blok-database-options-editor] [data-blok-database-select-option]').first();

    await option.hover();
    await option.locator('[data-blok-database-select-option-menu]').click();
    await page.locator('[data-blok-database-option-group]').first().click();

    return custom(page, 'blok-database-option-group-menu');
  },
  'db-sort-add-picker': async (page) => {
    await sortPanel(page);
    await byId(page, 'database-sort-add').click();

    return cardOf(page, '[data-blok-testid="database-sort-add-picker"]');
  },
  'db-sort-property-flyout': async (page) => {
    await sortPanel(page);
    await byId(page, 'database-sort-property-s1').click();

    return cardOf(page, '[data-blok-testid="database-sort-property-picker"]');
  },
};

const LANE: MenuWidthId[] = [
  'database-board-card-menu', 'database-calc-menu', 'database-column-menu', 'database-dashboard-add-widget', 'database-group-menu',
  'database-lock-menu', 'database-map-no-place', 'database-move-to', 'database-move-to-pages', 'database-peek-edit-property',
  'database-peek-mode-menu', 'database-peek-page-actions', 'database-peek-property-menu', 'database-pinned-group-more',
  'database-rollup-setup', 'database-row-menu', 'database-templates-menu', 'database-title-menu', 'database-view-overflow',
  'database-view-tab-menu', 'db-option-menu', 'db-options-editor', 'db-options-flyout', 'db-peek-add-property', 'db-peek-backlinks',
  'db-peek-row-tab-menu', 'db-property-type-picker', 'db-relation-related-to', 'db-selection-bulk-edit', 'db-selection-more',
  'db-sort-add-picker', 'db-sort-direction-flyout', 'db-sort-picker', 'db-sort-property-flyout', 'db-status-group-menu',
  'db-table-group-menu', 'db-table-load-limit', 'db-template-cadence', 'db-template-repeat-presets', 'db-template-submenu',
  'db-timeline-zoom',
];

const REGISTRY = new Map([...DATABASE_MENUS, ...DATABASE_EDITORS].map((surface) => [surface.id, surface.open]));

/** A locale per menu where the table grows it past English. */
const GROWN: Array<[MenuWidthId, string]> = [
  ['database-row-menu', 'nl'], ['database-board-card-menu', 'nl'], ['database-column-menu', 'hy'], ['database-view-tab-menu', 'ru'],
  ['database-title-menu', 'hy'], ['database-group-menu', 'hy'], ['db-table-group-menu', 'hy'], ['database-lock-menu', 'ru'],
  ['database-peek-mode-menu', 'hy'], ['database-peek-property-menu', 'hy'], ['database-peek-edit-property', 'ru'],
  ['db-peek-row-tab-menu', 'ro'], ['db-property-type-picker', 'ru'], ['db-sort-direction-flyout', 'bg'], ['db-template-submenu', 'ru'],
];

/** Every editor made from now on starts in `locale`. */
const useLocale = (page: Page, locale: string): Promise<void> => page.evaluate((loc) => {
  type BlokClass = new (config: Record<string, unknown>) => Record<string, unknown>;
  const win = window as unknown as { Blok: BlokClass; __menuWidthLocale?: string; __menuWidthRealBlok?: BlokClass };

  win.__menuWidthLocale = loc;
  if (win.__menuWidthRealBlok !== undefined) return;
  const Real = win.Blok;

  win.__menuWidthRealBlok = Real;
  win.Blok = class extends Real {
    constructor(config: Record<string, unknown>) {
      const i18n = typeof config.i18n === 'object' && config.i18n !== null ? config.i18n : {};

      super({ ...config, i18n: { ...i18n, locale: win.__menuWidthLocale } });
    }
  };
}, locale);

const widthOf = async (page: Page, card: Locator): Promise<number> => {
  await expect(card).toBeVisible();
  await settle(page);

  return card.evaluate((el) => el.getBoundingClientRect().width);
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof (window as unknown as { Blok?: unknown }).Blok === 'function');
});

for (const id of LANE) {
  test(`${id} opens at its table width in en`, async ({ page }) => {
    const open = REGISTRY.get(id) ?? ENGLISH_OPENERS[id] ?? OPENERS[id];

    if (open === undefined) throw new Error(`no opener for ${id}`);
    await useLocale(page, 'en');

    expect(await widthOf(page, await open(page))).toBeCloseTo(menuWidth(id, 'en'), 0);
  });
}

for (const [id, locale] of GROWN) {
  test(`${id} opens at its table width in ${locale}`, async ({ page }) => {
    const open = OPENERS[id];

    if (open === undefined) throw new Error(`no opener for ${id}`);
    expect(menuWidth(id, locale)).toBeGreaterThan(menuWidth(id, 'en'));
    await useLocale(page, locale);

    expect(await widthOf(page, await open(page))).toBeCloseTo(menuWidth(id, locale), 0);
  });
}
