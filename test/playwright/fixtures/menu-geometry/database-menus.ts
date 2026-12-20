/**
 * Database menus built on the shared popover.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import type { MenuParts } from '../menu-geometry-check';
import type { MenuSurface } from './helpers';
import { POPOVER, PAGE_PICKER } from './helpers';

const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a2' },
  {
    id: 'p-stage', name: 'Stage', type: 'select', position: 'a3',
    config: { options: [
      { id: 'o-todo', label: 'Not started', color: 'gray', position: 'a0' },
      { id: 'o-doing', label: 'In progress', color: 'blue', position: 'a1' },
    ] },
  },
];

/** A database with a table, a second table and a board grouped by Stage, plus another database to move rows to. */
export const databaseBlocks = (views?: Array<Record<string, unknown>>): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: SCHEMA,
      views: views ?? [
        { id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], calculations: [{ id: 'p-amount', fn: 'sum' }] },
        { id: 'v2', name: 'Second', type: 'table', position: 'a1', sorts: [], filters: [], visibleProperties: [] },
        { id: 'v3', name: 'Board', type: 'board', position: 'a2', groupBy: 'p-stage', sorts: [], filters: [], visibleProperties: [] },
      ],
      activeViewId: views === undefined ? 'v1' : String(views[0].id),
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-todo' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', title: 'Beta', properties: { 'p-title': 'Beta', 'p-stage': 'o-doing' } } },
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

/**
 * Mounts blocks with the database tool. `map` gives it a stub map that draws no canvas;
 * `pages` adds a page tool that takes database rows, so Move to lists a Workspace tree.
 */
const mountWith = async (page: Page, blocks: OutputBlockData[], lever: 'none' | 'map' | 'pages' = 'none'): Promise<void> => {
  await page.evaluate(async ({ input, which }) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      BlokDatabase: unknown;
      BlokDatabaseRow: unknown;
      defaultBlockTools: Record<string, { class: unknown }>;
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
    const config = which === 'map' ? { map: { render: (container: HTMLElement) => container.append('Map') } } : {};
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', icon: { type: 'emoji' as const, value: '🗺️' } },
      { pageId: 'notes', title: 'Meeting notes', icon: { type: 'emoji' as const, value: '📝' } },
    ];
    const pageTool = {
      class: win.defaultBlockTools.page.class,
      config: {
        search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
        resolve: (pageId: string) => pages.find((p) => p.pageId === pageId) ?? null,
        children: (pageId: string | null) => Promise.resolve(pageId === null ? pages : []),
        createFromMention: true,
        databasePages: true,
        create: () => ({ pageId: 'created' }),
      },
    };

    win.blokInstance = new win.Blok({
      holder,
      data: { blocks: input },
      tools: {
        database: { class: win.BlokDatabase, config },
        'database-row': { class: win.BlokDatabaseRow },
        ...(which === 'pages' ? { page: pageTool } : {}),
      },
    });
    await win.blokInstance.isReady;
  }, { input: blocks, which: lever });
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

export const mountDatabase = async (page: Page, views?: Array<Record<string, unknown>>, lever: 'none' | 'pages' = 'none'): Promise<void> => {
  await mountWith(page, databaseBlocks(views), lever);
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

/** The open card of a database menu, by its popover class. */
const dbMenu = (page: Page, custom: string): Locator =>
  page.locator(`[data-blok-popover-opened] [data-blok-popover-custom-class~='${custom}'] [data-blok-popover-container]:visible, [data-blok-popover-custom-class~='${custom}'][data-blok-popover-opened] [data-blok-popover-container]:visible`).last();

/** The shared rows, plus the database's own headings, footers and notes. */
const DB_POPOVER: MenuParts = {
  ...POPOVER,
  texts: [
    POPOVER.texts,
    '[data-blok-database-row-menu-heading]',
    '[data-blok-database-row-menu-footer-label]',
    '[data-blok-database-row-menu-footer-time]',
    '[data-blok-database-property-menu-note]',
    '[data-blok-database-template-header]',
    '[data-blok-database-template-description]',
  ].join(', '),
};

const hoverRow = async (page: Page): Promise<Locator> => {
  const row = page.locator('[data-row-id="r1"]').first();

  await row.hover();

  return row;
};

const openRowMenu = async (page: Page, lever: 'none' | 'pages' = 'none'): Promise<Locator> => {
  await mountDatabase(page, undefined, lever);
  await (await hoverRow(page)).locator('[data-blok-database-table-row-handle]').click();

  return dbMenu(page, 'blok-database-card-menu');
};

const openPeek = async (page: Page, blocks: OutputBlockData[] = databaseBlocks()): Promise<void> => {
  await mountWith(page, blocks);
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
  await (await hoverRow(page)).locator('[data-blok-database-table-open]').click();
  await page.waitForFunction(() => {
    const drawer = document.querySelector<HTMLElement>('[data-blok-database-drawer]');

    return drawer !== null && drawer.hasAttribute('data-open') && drawer.getAnimations().length === 0;
  });
};

const openPeekPropertyMenu = async (page: Page, property: string, blocks?: OutputBlockData[]): Promise<void> => {
  await openPeek(page, blocks);
  await page.locator('[data-blok-database-drawer-prop-label]').filter({ hasText: property }).first().click();
};

/** The default blocks with a Status property added, for its row page Edit property. */
const withStatus = (): OutputBlockData[] => databaseBlocks().map((block) => block.id !== 'db-1' ? block : {
  ...block,
  data: {
    ...block.data,
    schema: [...SCHEMA, {
      id: 'p-status', name: 'Status', type: 'status', position: 'a4',
      config: { options: [{ id: 's-todo', label: 'Not started', color: 'default', position: 'a0', groupId: 'toDo' }] },
    }],
  },
});

/** The row page's Edit property panel: the shared rows, plus the options list's own rows and labels. */
const EDIT_OPTIONS: MenuParts = {
  ...DB_POPOVER,
  rows: `${DB_POPOVER.rows}, [data-blok-database-options-editor] [data-blok-database-select-option]`,
  icon: `${DB_POPOVER.icon}, :scope > [data-blok-database-select-option-handle]`,
  label: `${DB_POPOVER.label}, :scope > [data-blok-database-select-option-label]`,
  trailing: `${DB_POPOVER.trailing}, :scope > [data-blok-database-select-option-menu]`,
  texts: `${DB_POPOVER.texts}, [data-blok-database-options-heading] > span`,
};

/** The row page's Edit property panel for a property. */
const openPeekEditProperty = async (page: Page, property: string, blocks?: OutputBlockData[]): Promise<Locator> => {
  await openPeekPropertyMenu(page, property, blocks);
  await page.getByRole('menuitem', { name: 'Edit property' }).last().click();

  return dbMenu(page, 'blok-database-property-panel');
};

const showBoard = async (page: Page): Promise<void> => {
  await mountDatabase(page);
  await page.locator('[data-blok-database-tab][data-view-id="v3"]').click();
  await page.locator('[data-blok-database-column]').first().waitFor();
};

/** One database with the given schema, views and row properties. */
const oneDatabase = (schema: Array<Record<string, unknown>>, views: Array<Record<string, unknown>>, rows: Array<Record<string, unknown>>): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: { title: 'Tasks', schema, views, activeViewId: String(views[0].id) },
    content: rows.map((_, i) => `r${i + 1}`),
  },
  ...rows.map((properties, i) => ({ id: `r${i + 1}`, type: 'database-row', parent: 'db-1', ...META, data: { position: `a${i}`, properties } })),
] as OutputBlockData[];

const TABLE_VIEW = { id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] };

const TWELVE_VIEWS = Array.from({ length: 12 }, (_, i) => ({
  id: `view-${i}`, name: `Board ${i}`, type: 'board', position: `a${i}`, groupBy: 'p-stage', sorts: [], filters: [], visibleProperties: [],
}));

/**
 * The view tab overflow list: its own rows, `[role=option]`. A view row leads with a drag handle and then the
 * view's icon, so the handle's box is on 12 and the label (after two boxes) is not checked.
 */
const OVERFLOW: MenuParts = {
  rows: '[role="option"]',
  icon: ':scope > :is([data-blok-database-tab-overflow-handle], [data-blok-database-tab-overflow-new] > span:first-child)',
  trailing: ':scope > [data-blok-database-tab-overflow-menu]',
  lines: '[data-blok-database-tab-overflow-separator]',
  field: '[data-blok-field="search"]',
};

/**
 * The add view menu: a grid of 62px tiles, four across, then "New data source" as a plain row.
 * The heading is the list's first child, so `4n + 2` is the tiles' first column.
 */
const ADD_VIEW: MenuParts = {
  rows: '[data-blok-item-name="database-view-tile"]:nth-child(4n + 2) > button, [data-blok-database-view-new-source]',
  icon: ':scope[data-blok-database-view-new-source] > [data-blok-database-view-option-icon]',
  label: ':scope[data-blok-database-view-new-source] > [data-blok-database-view-option-label]',
  lines: POPOVER.lines,
  texts: '[data-blok-database-view-popover-heading]',
  columns: true,
  multiline: true,
};

export const DATABASE_MENUS: MenuSurface[] = [
  {
    id: 'database-column-menu',
    source: ['src/tools/database/database-table-menus.ts', 'src/tools/database/database-property-menu.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByRole('columnheader', { name: 'Amount' }).click();

      return dbMenu(page, 'blok-database-column-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-row-menu',
    source: ['src/tools/database/database-table-menus.ts'],
    open: openRowMenu,
    parts: DB_POPOVER,
  },
  {
    id: 'database-view-tab-menu',
    source: ['src/tools/database/database-tab-bar.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.locator('[data-blok-database-tab][data-view-id="v1"]').click();

      return dbMenu(page, 'blok-database-column-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-peek-page-actions',
    source: ['src/tools/database/database-card-drawer.ts'],
    open: async (page) => {
      await openPeek(page);
      await page.locator('[data-blok-database-peek-actions]').click();

      return dbMenu(page, 'blok-database-page-actions-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-peek-property-menu',
    source: ['src/tools/database/database-card-drawer.ts'],
    open: async (page) => {
      await openPeekPropertyMenu(page, 'Amount');

      return page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-peek-edit-property',
    source: ['src/tools/database/database-card-drawer.ts', 'src/tools/database/database-property-menu.ts'],
    open: (page) => openPeekEditProperty(page, 'Amount'),
    parts: DB_POPOVER,
  },
  {
    // Select's options list: a line under Sort, then the "Options" group.
    id: 'database-peek-edit-select',
    source: ['src/tools/database/database-property-menu.ts'],
    open: (page) => openPeekEditProperty(page, 'Stage'),
    parts: EDIT_OPTIONS,
  },
  {
    // Status's options list: its groups start "To-do" under a line.
    id: 'database-peek-edit-status',
    source: ['src/tools/database/database-property-menu.ts'],
    open: (page) => openPeekEditProperty(page, 'Status', withStatus()),
    parts: EDIT_OPTIONS,
  },
  {
    id: 'database-add-view-menu',
    source: ['src/tools/database/database-view-popover.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.locator('[data-blok-database-add-view]').first().click({ force: true });

      return dbMenu(page, 'blok-database-add-view-menu');
    },
    parts: ADD_VIEW,
  },
  {
    id: 'database-templates-menu',
    source: ['src/tools/database/index.ts', 'src/tools/database/database-template-menu.ts'],
    open: async (page) => {
      // One template, so the list has a row with a "…" to measure.
      const blocks = databaseBlocks();

      blocks[0].content = [...(blocks[0].content ?? []), 'tpl'];
      blocks.push({ id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a2', properties: { 'p-title': 'Standup' }, template: true } });
      await mountWith(page, blocks, 'none');
      await page.locator('[data-blok-database-wrapper]').first().waitFor();
      await page.getByTestId('database-toolbar-new-menu').first().click();
      await page.locator('[data-blok-item-name="template-add"]').waitFor();

      return page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();
    },
    parts: DB_POPOVER,
  },
  {
    // Two templates are sortable, so each leads with a ⋮⋮ and Empty with its room (dnd lab db-template-reorder):
    // that box is on 12, the label (after two boxes) is not checked.
    id: 'database-templates-menu-sortable',
    source: ['src/tools/database/index.ts', 'src/tools/database/database-template-menu.ts'],
    open: async (page) => {
      const blocks = databaseBlocks();

      blocks[0].content = [...(blocks[0].content ?? []), 'tpl', 'tpl2'];
      blocks.push({ id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a2', properties: { 'p-title': 'Standup' }, template: true } });
      blocks.push({ id: 'tpl2', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a3', properties: { 'p-title': 'Retro' }, template: true } });
      await mountWith(page, blocks, 'none');
      await page.locator('[data-blok-database-wrapper]').first().waitFor();
      await page.getByTestId('database-toolbar-new-menu').first().click();
      await page.locator('[data-blok-item-name="template-add"]').waitFor();

      return page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();
    },
    parts: {
      rows: DB_POPOVER.rows,
      icon: `:scope > :is([data-blok-popover-item-handle], [data-blok-popover-item-handle-space]), ${DB_POPOVER.icon ?? ''}:first-child`,
      ...(DB_POPOVER.trailing === undefined ? {} : { trailing: DB_POPOVER.trailing }),
      ...(DB_POPOVER.lines === undefined ? {} : { lines: DB_POPOVER.lines }),
      ...(DB_POPOVER.field === undefined ? {} : { field: DB_POPOVER.field }),
      ...(DB_POPOVER.texts === undefined ? {} : { texts: DB_POPOVER.texts }),
    },
  },
  {
    id: 'database-board-card-menu',
    source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await showBoard(page);
      const card = page.locator('[data-blok-database-card]').first();

      await card.hover();
      await card.locator('[data-blok-database-card-menu]').click();

      return dbMenu(page, 'blok-database-card-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-group-menu',
    source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await showBoard(page);
      const column = page.locator('[data-blok-database-column][data-option-id="o-doing"]');

      await column.locator('[data-blok-database-column-header]').hover();
      await column.getByRole('button', { name: 'More group options' }).click();

      return dbMenu(page, 'blok-database-group-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-calc-menu',
    source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.locator('[data-blok-database-table-calc][data-property-id="p-amount"] [data-blok-database-table-calc-box]').first().click();

      return dbMenu(page, 'blok-database-calc-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-view-overflow',
    source: ['src/tools/database/database-tab-bar.ts', 'src/components/utils/overflow-list.ts'],
    open: async (page) => {
      await mountDatabase(page, TWELVE_VIEWS);
      await page.locator('[data-blok-database-tab-more]').click();

      return page.locator('[data-blok-database-tab-overflow-dropdown]');
    },
    parts: OVERFLOW,
  },
  {
    id: 'database-title-menu',
    source: ['src/tools/database/database-tab-bar.ts'],
    open: async (page) => {
      await mountDatabase(page);
      const title = page.locator('[data-blok-database-title]').first();

      await title.hover();
      await page.locator('[data-blok-database-title-more]').first().click();

      return dbMenu(page, 'blok-database-title-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-lock-menu',
    source: ['src/tools/database/database-view-controls.ts'],
    open: async (page) => {
      await mountWith(page, oneDatabase([{ ...SCHEMA[0], databaseLocked: true }, SCHEMA[1]], [TABLE_VIEW], [{ 'p-title': 'Alpha' }]));
      await page.getByTestId('database-toolbar-locked').first().click();

      return dbMenu(page, 'blok-database-lock-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-peek-mode-menu',
    source: ['src/tools/database/database-card-drawer.ts'],
    open: async (page) => {
      await openPeek(page);
      await page.getByRole('button', { name: 'Open pages in' }).click();

      return dbMenu(page, 'blok-database-peek-mode-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-rollup-setup',
    source: ['src/tools/database/database-rollup-setup.ts'],
    open: async (page) => {
      await mountWith(page, oneDatabase([
        SCHEMA[0],
        SCHEMA[1],
        { id: 'p-next', name: 'Next', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-prev' } },
        { id: 'p-prev', name: 'Prev', type: 'relation', position: 'a4', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-next' } },
        { id: 'p-total', name: 'Total', type: 'rollup', position: 'a5', rollup: { relationPropertyId: 'p-next', targetPropertyId: 'p-amount', function: 'sum' } },
      ], [TABLE_VIEW], [{ 'p-title': 'Alpha', 'p-amount': 1 }]));
      await page.locator('[data-row-id="r1"] [role="gridcell"][data-property-id="p-total"]').click();

      return dbMenu(page, 'blok-database-rollup-setup');
    },
    parts: { ...DB_POPOVER, texts: `${DB_POPOVER.texts}, [data-blok-database-rollup-setup-label]` },
  },
  {
    id: 'database-dashboard-add-widget',
    source: ['src/tools/database/database-dashboard-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByRole('button', { name: 'Add view' }).first().click({ force: true });
      await page.locator('[data-blok-database-view-option="dashboard"]').click();
      await page.getByTestId('database-dashboard-add-widget').click();

      return page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-pinned-group-more',
    source: ['src/tools/database/database-pinned-group-modal.ts'],
    open: async (page) => {
      await mountDatabase(page, [
        { id: 'v3', name: 'Board', type: 'board', position: 'a0', groupBy: 'p-stage', pinnedGroups: [{ id: 'o-todo' }], sorts: [], filters: [], visibleProperties: [] },
      ]);
      await page.locator('[data-blok-database-pinned-group-open][data-option-id="o-todo"]').click();
      await page.locator('[data-blok-database-group-modal-more]').click();

      return dbMenu(page, 'blok-database-column-menu');
    },
    parts: DB_POPOVER,
  },
  {
    id: 'database-layout-reset-menu',
    source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      await openPeek(page);
      const peek = page.locator('[data-blok-database-drawer]');

      await peek.hover();
      await peek.getByRole('button', { name: 'Customize layout' }).click();
      await page.getByRole('dialog', { name: 'Customize page layout' }).getByRole('button', { name: 'More save options' }).click();

      return dbMenu(page, 'blok-database-layout-reset-menu');
    },
    parts: { ...DB_POPOVER, multiline: true },
  },
  {
    id: 'database-map-no-place',
    source: ['src/tools/database/database-map-view.ts'],
    open: async (page) => {
      await mountWith(page, oneDatabase(
        [SCHEMA[0], { id: 'p-where', name: 'Where', type: 'place', position: 'a1' }],
        [{ ...TABLE_VIEW, type: 'map', name: 'Map' }],
        [{ 'p-title': 'HQ', 'p-where': { name: 'Head office', lat: 51.5, lon: -0.12 } }, { 'p-title': 'Nowhere' }]
      ), 'map');
      await page.getByRole('button', { name: 'No place (1)' }).click();

      return page.locator('[data-blok-popover-custom-class~="blok-database-map-no-place-menu"] [data-blok-popover-container]').last();
    },
    parts: {
      rows: '[data-blok-database-map-no-place-row]',
      icon: ':scope > :is([data-blok-database-page-icon], [data-blok-database-page-icon-placeholder])',
      label: ':scope > [data-blok-database-map-no-place-title]',
      field: '[data-blok-database-map-no-place-search]',
    },
  },
  {
    id: 'database-move-to',
    source: ['src/tools/database/database-move-picker.ts'],
    open: async (page) => {
      await openRowMenu(page);
      await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
      await page.getByTestId('page-picker-option').first().waitFor();

      return dbMenu(page, 'blok-database-move-menu');
    },
    parts: PAGE_PICKER,
  },
  {
    id: 'database-move-to-pages',
    source: ['src/tools/database/database-move-picker.ts'],
    open: async (page) => {
      await openRowMenu(page, 'pages');
      await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
      await page.locator('[data-blok-page-picker-tree-row]').first().waitFor();

      return dbMenu(page, 'blok-database-move-menu');
    },
    // A Workspace row leads with its chevron box; the page icon and label follow it, so only the box is checked.
    parts: { ...PAGE_PICKER, icon: ':scope > [data-blok-testid="page-picker-tree-chevron"], :scope > [data-blok-testid="page-picker-option-icon"]', label: ':scope:not([data-blok-page-picker-tree-row]) > div' },
  },
];
