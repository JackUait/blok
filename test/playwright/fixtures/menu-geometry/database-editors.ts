/**
 * Database cell editors and panels.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import type { MenuParts } from '../menu-geometry-check';
import type { MenuSurface } from './helpers';

const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };

const OPTIONS = [
  { id: 'o-idea', label: 'Idea', color: 'yellow', position: 'a0' },
  { id: 'o-plan', label: 'Plan', color: 'blue', position: 'a1' },
];

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a2' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a3', config: { options: OPTIONS } },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a4' },
  { id: 'p-person', name: 'Person', type: 'person', position: 'a5' },
  { id: 'p-file', name: 'Files', type: 'files', position: 'a6' },
  { id: 'p-double', name: 'Double', type: 'formula', position: 'a7', formula: { expression: '{{property:p-amount}} * 2' } },
  { id: 'p-next', name: 'Next', type: 'relation', position: 'a8', relation: { targetDatabaseId: 'db-1' } },
  {
    id: 'p-status',
    name: 'Status',
    type: 'status',
    position: 'a9',
    config: { options: [{ id: 'o-todo', label: 'Not started', color: 'default', position: 'a0', groupId: 'toDo' }, { id: 'o-ip', label: 'In progress', color: 'blue', position: 'a1', groupId: 'inProgress' }] },
  },
];

const FILE_URL = 'https://example.com/a.pdf';

// The date editor opens on this month, so its calendar (and the allow below) does not follow today's date.
const DUE = '2026-12-04';

const DATABASE: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: SCHEMA,
      views: [
        { id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] },
        { id: 'v2', name: 'Board', type: 'board', position: 'a1', sorts: [], filters: [], visibleProperties: [] },
      ],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  {
    id: 'r1',
    type: 'database-row',
    parent: 'db-1',
    ...META,
    data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha', 'p-amount': 3, 'p-due': DUE, 'p-file': [{ id: 'f1', name: FILE_URL, url: FILE_URL }] } },
  },
  { id: 'r2', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', title: 'Beta', properties: { 'p-title': 'Beta' } } },
] as OutputBlockData[];

// Alpha links both pages, so its relation picker shows linked rows with their ⋮⋮.
const LINKED: OutputBlockData[] = DATABASE.map((block) => (block.id === 'r1'
  ? { ...block, data: { ...block.data, properties: { ...(block.data as { properties: Record<string, unknown> }).properties, 'p-next': [{ id: 'r1' }, { id: 'r2' }] } } }
  : block));

const mountDatabase = async (page: Page, blocks: OutputBlockData[] = DATABASE): Promise<void> => {
  await page.evaluate(async (input) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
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
    holder.style.cssText = 'max-width:900px;margin:240px auto 0';
    document.body.appendChild(holder);
    const people = { list: () => Promise.resolve([{ id: 'u-ada', name: 'Ada Lovelace' }, { id: 'u-bob', name: 'Bob Stone' }]), me: () => 'u-ada' };

    win.blokInstance = new win.Blok({
      holder,
      data: { blocks: input },
      tools: {
        database: { class: win.BlokDatabase, config: { people } },
        'database-row': { class: win.BlokDatabaseRow },
      },
    });
    await win.blokInstance.isReady;
  }, blocks);
  await page.getByRole('grid').first().waitFor();
};

const cell = (page: Page, row: string, property: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${row}"] [role="gridcell"][data-property-id="${property}"]`);

/** The CellPopover card that holds the given element. */
const cardOf = (page: Page, inner: string): Locator => page.locator(`[data-blok-popover-container]:has(${inner}):visible`).last();

const PANEL_CARD = '[data-blok-database-panel]';

/** A DatabasePanel page: rows, their icon, label and value or chevron, lines, the search box, titles. */
const PANEL: MenuParts = {
  rows: '[data-blok-database-panel-row]',
  icon: ':scope > [data-blok-database-panel-icon]',
  label: ':scope > [data-blok-database-panel-label]',
  trailing: ':scope > :last-child:is([data-blok-database-panel-value], [data-blok-database-panel-chevron], [data-blok-database-panel-check], [data-blok-database-panel-switch])',
  lines: '[data-blok-database-panel-separator]',
  // Only a field that opens the page is 12 from the card's top; under a page title it keeps its sides.
  field: '[data-blok-database-panel] > [data-blok-database-panel-input]:first-child',
  texts: '[data-blok-database-panel-header], [data-blok-database-panel-section], [data-blok-database-panel-note]',
};

const openSettings = async (page: Page): Promise<Locator> => {
  await mountDatabase(page);
  await page.locator('[data-blok-database-toolbar-settings]').first().click();

  return cardOf(page, PANEL_CARD);
};

const settingsPage = async (page: Page, row: string): Promise<Locator> => {
  const card = await openSettings(page);

  await card.locator('[data-blok-database-panel-row]').filter({ hasText: row }).first().click();

  return card;
};

const openDate = async (page: Page): Promise<void> => {
  await mountDatabase(page);
  await cell(page, 'r1', 'p-due').click();
  await page.locator('[data-blok-database-date-editor]').waitFor();
};

/** A date picker submenu: Date format, Time format, Remind. */
const DATE_MENU: MenuParts = {
  rows: '[data-blok-database-date-setting-option], [data-blok-database-date-remind-option]',
  trailing: ':scope > [data-blok-database-select-option-check], :scope > [data-blok-database-date-remind-check]',
};

export const DATABASE_EDITORS: MenuSurface[] = [
  {
    id: 'db-view-settings',
    source: ['src/tools/database/database-panel.ts', 'src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: openSettings,
    parts: PANEL,
  },
  {
    id: 'db-view-settings-properties',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: {
      mode: 'panel',
      // Notion's Property visibility page: field centre 64, "Shown in" centre 110 (database.css, from notion-live/vs-propvis.png): 24.5.
      // The text box differs by font: 24.5 on macOS, just over 25.0 on CI's Linux (24.4 failed there: |25.0x - 24.4| > 0.6).
      // 24.75 holds both inside the check's 0.6.
      allow: [{ what: '"field" to "Shown in table"', want: 24.75, why: 'Notion property visibility page, search to "Shown in" label' }],
    },
    open: (page) => settingsPage(page, 'Property visibility'),
    // A row leads with a drag handle, then the type glyph: Notion puts the name at 62, not 40.
    parts: {
      rows: '[data-blok-database-panel-list-item]',
      trailing: ':scope [data-blok-database-property-eye]',
      texts: '[data-blok-database-panel-section]',
    },
  },
  {
    id: 'db-view-settings-manage-sources',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Manage data sources'),
    // A source row's ⋯ sits over the row's end, outside it, so the view count is not the row's end.
    parts: { ...PANEL, trailing: ':scope > :last-child:is([data-blok-database-panel-chevron], [data-blok-database-panel-check])' },
  },
  {
    id: 'db-view-settings-edit-properties',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Edit properties'),
    parts: PANEL,
  },
  {
    id: 'db-view-settings-group',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Group'),
    parts: PANEL,
  },
  {
    id: 'db-view-settings-filter',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Filter'),
    parts: PANEL,
  },
  {
    id: 'db-view-settings-sort',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Sort'),
    parts: PANEL,
  },
  {
    id: 'db-view-settings-layout',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    gaps: { mode: 'panel' },
    open: (page) => settingsPage(page, 'Layout'),
    parts: PANEL,
  },
  {
    id: 'db-filter-picker',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByTestId('database-toolbar-filter').click();

      return cardOf(page, PANEL_CARD);
    },
    parts: PANEL,
  },
  {
    id: 'db-sort-picker',
    source: ['src/tools/database/database-view-settings-panel.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByTestId('database-toolbar-sort').click();

      return cardOf(page, PANEL_CARD);
    },
    parts: PANEL,
  },
  {
    id: 'db-select-editor',
    source: ['src/tools/database/cells/select-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-stage').click();

      return cardOf(page, '[data-blok-database-select-editor]');
    },
    parts: {
      rows: '[data-blok-database-select-option], [data-blok-database-select-create]',
      icon: ':scope > [data-blok-database-select-option-handle]',
      label: ':scope > [data-blok-database-select-option-label]',
      trailing: ':scope > [data-blok-database-select-option-menu]',
      texts: '[data-blok-database-select-hint]',
    },
  },
  {
    id: 'db-status-editor',
    source: ['src/tools/database/cells/select-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-status').click();

      return cardOf(page, '[data-blok-database-select-editor="status"]');
    },
    parts: {
      rows: '[data-blok-database-select-option]',
      label: ':scope > [data-blok-database-select-option-label]',
      texts: '[data-blok-database-select-hint], [data-blok-database-status-group-heading]',
    },
  },
  {
    id: 'db-option-menu',
    source: ['src/tools/database/cells/option-editing.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-stage').click();
      const option = page.locator('[data-blok-database-select-option="o-idea"]');

      await option.hover();
      await option.locator('[data-blok-database-select-option-menu]').click();

      return cardOf(page, '[data-blok-database-option-panel]');
    },
    parts: {
      rows: '[data-blok-database-option-color], [data-blok-database-option-delete]',
      trailing: ':scope > [data-blok-database-select-option-check]',
      field: '[data-blok-database-option-name]',
      texts: '[data-blok-database-option-colors-heading]',
    },
  },
  {
    id: 'db-options-editor',
    source: ['src/tools/database/cells/options-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByRole('columnheader', { name: 'Stage' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();

      return cardOf(page, '[data-blok-database-options-editor]');
    },
    parts: {
      rows: '[data-blok-database-options-editor] [data-blok-database-select-option]',
      icon: ':scope > [data-blok-database-select-option-handle]',
      label: ':scope > [data-blok-database-select-option-label]',
      trailing: ':scope > [data-blok-database-select-option-menu]',
      texts: '[data-blok-database-options-heading] > span',
    },
  },
  {
    id: 'db-date-editor',
    source: ['src/tools/database/cells/date-editor.ts'],
    // Its field is a date input, not a search or a name: rules 6 and 7 do not read it.
    gaps: { skipField: true, allow: [{ what: '"3" to line', want: 6, why: 'Notion date editor, calendar to line, measured 2026-12-04' }] },
    open: async (page) => {
      await mountDatabase(page);
      await openDate(page);

      return cardOf(page, '[data-blok-database-date-editor]');
    },
    // Clear sits under a line drawn by its own ::before, so it is not a neighbour plate 1px away.
    parts: {
      rows: '[data-blok-database-date-options] > :is([data-blok-database-date-end-toggle], [data-blok-database-date-setting], [data-blok-database-date-time-toggle], [data-blok-database-date-remind])',
      trailing: ':scope > :is([data-blok-database-switch-track], [data-blok-database-date-remind-chevron])',
    },
  },
  {
    id: 'db-date-format-menu',
    source: ['src/tools/database/cells/date-editor.ts'],
    open: async (page) => {
      await openDate(page);
      await page.locator('[data-blok-database-date-setting="dateFormat"]').click();

      return page.locator('[data-blok-database-date-setting-menu="dateFormat"]');
    },
    parts: DATE_MENU,
  },
  {
    id: 'db-date-remind-menu',
    source: ['src/tools/database/cells/date-editor.ts'],
    open: async (page) => {
      await openDate(page);
      await page.locator('[data-blok-database-date-remind]').click();

      return page.locator('[data-blok-database-date-remind-menu]');
    },
    parts: DATE_MENU,
  },
  {
    id: 'db-date-zone-menu',
    source: ['src/tools/database/cells/date-editor.ts'],
    open: async (page) => {
      await openDate(page);
      await page.locator('[data-blok-database-date-time-toggle]').click();
      await page.locator('[data-blok-database-date-setting="timeZone"]').click();

      return page.locator('[data-blok-database-date-zone-menu]');
    },
    parts: {
      rows: '[data-blok-database-date-setting-option]',
      trailing: ':scope > [data-blok-database-select-option-check]',
      field: '[data-blok-database-date-zone-search]',
      texts: '[data-blok-database-date-zone-heading]',
      multiline: true,
    },
  },
  {
    id: 'db-file-actions',
    source: ['src/tools/database/cells/files-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-file').click();
      const row = page.locator('[data-blok-database-file-row]').first();

      await row.hover();
      await row.locator('[data-blok-database-file-menu]').click();

      return page.locator('[data-blok-database-file-actions]');
    },
    parts: {
      rows: '[role="menuitem"]',
      icon: ':scope > span:first-child:has(svg)',
    },
  },
  {
    id: 'db-relation-editor',
    source: ['src/tools/database/cells/relation-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-next').click();

      return cardOf(page, '[data-blok-database-relation-editor]');
    },
    parts: {
      rows: '[data-blok-database-relation-option], [data-blok-database-relation-create]',
      icon: ':scope > [data-blok-database-page-icon-placeholder]',
      label: ':scope > [data-blok-database-relation-option-title]',
      trailing: ':scope > [data-blok-database-relation-toggle]',
      lines: '[data-blok-database-relation-divider]',
      field: '[data-blok-database-relation-search-bar]',
      texts: '[data-blok-database-relation-heading]',
    },
  },
  {
    // Linked pages lead with a ⋮⋮ (dnd lab db-relation-value-reorder): its box is on 12, the label (after two boxes) is not checked.
    id: 'db-relation-editor-linked',
    source: ['src/tools/database/cells/relation-editor.ts'],
    open: async (page) => {
      await mountDatabase(page, LINKED);
      // The cell's free end: a click on a page chip would open the page.
      const target = cell(page, 'r1', 'p-next');
      const size = await target.boundingBox();

      await target.click({ position: { x: (size?.width ?? 12) - 6, y: (size?.height ?? 12) / 2 } });

      return cardOf(page, '[data-blok-database-relation-editor]');
    },
    parts: {
      rows: '[data-blok-database-relation-option], [data-blok-database-relation-create]',
      icon: ':scope > :is([data-blok-database-relation-handle], [data-blok-database-page-icon-placeholder]:first-child)',
      trailing: ':scope > [data-blok-database-relation-toggle]',
      lines: '[data-blok-database-relation-divider]',
      field: '[data-blok-database-relation-search-bar]',
      texts: '[data-blok-database-relation-heading]',
    },
  },
  {
    id: 'db-person-editor',
    source: ['src/tools/database/cells/person-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-person').click();

      return cardOf(page, '[data-blok-database-person-editor]');
    },
    parts: {
      rows: '[data-blok-database-person-option]',
      icon: ':scope > :is([data-blok-database-person-initial], [data-blok-database-person-avatar])',
      texts: '[data-blok-database-select-hint]',
    },
  },
  {
    id: 'db-files-editor',
    source: ['src/tools/database/cells/files-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-file').click();

      return cardOf(page, '[data-blok-database-files-editor]');
    },
    // A file row leads with its grip, then the file's glyph, so only the add row's label sits on 40.
    parts: {
      rows: '[data-blok-database-file-row], [data-blok-database-files-download], [data-blok-database-files-add]',
      icon: ':scope > :is([data-blok-database-file-grip], span[aria-hidden])',
      trailing: ':scope > [data-blok-database-file-menu]',
    },
  },
  {
    id: 'db-property-type-picker',
    source: ['src/tools/database/database-property-type-popover.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByRole('button', { name: 'Add property' }).click();

      return page.locator('[data-blok-database-property-type-popover]');
    },
    // Two columns of types: the first column's edges carry the check.
    parts: {
      rows: '[data-blok-database-property-type-option]',
      icon: ':scope > [data-blok-database-property-type-option-icon]',
      label: ':scope > span:not([data-blok-database-property-type-help])',
      lines: '[data-blok-database-property-type-rule]',
      texts: '[data-blok-database-property-type-heading] > span',
      columns: true,
    },
  },
  {
    id: 'db-formula-editor',
    source: ['src/tools/database/database-formula-editor.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await page.getByRole('columnheader', { name: 'Double' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.getByRole('menuitem', { name: 'Edit formula' }).click();

      return page.locator('[data-blok-database-formula-reference]');
    },
    parts: {
      rows: '[data-blok-database-formula-reference-item]',
      icon: ':scope > [data-blok-database-formula-reference-icon]',
      label: ':scope > span:not([data-blok-database-formula-reference-icon], [data-blok-database-formula-reference-return])',
      trailing: ':scope > [data-blok-database-formula-reference-return]',
      texts: '[data-blok-database-formula-reference-label]',
    },
  },
  {
    id: 'db-comment-mention-menu',
    source: ['src/tools/database/database-comment-mention-menu.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-title').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Comment/ }).click();
      await page.keyboard.type('@');

      return page.locator('[data-blok-database-comment-mention-menu]');
    },
    parts: {
      rows: '[data-blok-database-comment-mention-option]',
      icon: ':scope > :is([data-blok-database-comment-mention-icon], [data-blok-database-comment-avatar])',
      label: ':scope > [data-blok-database-comment-mention-title]',
      texts: '[data-blok-database-comment-mention-section]',
    },
  },
  {
    id: 'db-comment-thread-menu',
    source: ['src/tools/database/database-comments-panel.ts'],
    open: async (page) => {
      await mountDatabase(page);
      await cell(page, 'r1', 'p-title').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Comment/ }).click();
      const box = page.getByRole('textbox', { name: 'Add a comment…' });

      await box.fill('Looks good');
      await page.keyboard.press('Enter');
      const item = page.getByRole('listitem').filter({ hasText: 'Looks good' });

      await item.hover();
      await item.getByRole('button', { name: 'More actions' }).click();

      return page.locator('[data-blok-database-comment-menu]');
    },
    parts: {
      rows: '[role="menuitem"]',
    },
  },
];
