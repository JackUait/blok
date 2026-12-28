import type { Locator, Page } from '@playwright/test';
import { openedPopover } from '../menu-geometry/helpers';

type Blocks = Array<Record<string, unknown>>;
const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };

const STAGE = [
  { id: 'o-todo', label: 'Not started', color: 'gray', position: 'a0' },
  { id: 'o-doing', label: 'In progress', color: 'blue', position: 'a1' },
];
const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a2' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a3', config: { options: STAGE } },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a4' },
  {
    id: 'p-status', name: 'Status', type: 'status', position: 'a5',
    config: { options: [{ id: 's-todo', label: 'Not started', color: 'default', position: 'a0', groupId: 'toDo' }, { id: 's-ip', label: 'In progress', color: 'blue', position: 'a1', groupId: 'inProgress' }] },
  },
  { id: 'p-double', name: 'Double', type: 'formula', position: 'a6', formula: { expression: '{{property:p-amount}} * 2' } },
];
const ROWS = [
  { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-todo', 'p-due': '2026-12-09', 'p-done': true },
  { 'p-title': 'Beta', 'p-amount': 5, 'p-stage': 'o-doing', 'p-due': '2026-12-12' },
  { 'p-title': 'Gamma', 'p-stage': 'o-todo' },
];
export const view = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'v1', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...extra });

export const database = (views: Blocks, rows: Blocks = ROWS, schema: Blocks = SCHEMA, extraData: Record<string, unknown> = {}): Blocks => [
  { id: 'db-1', type: 'database', data: { title: 'Tasks', schema, views, activeViewId: String(views[0].id), ...extraData }, content: rows.map((_, i) => `r${i + 1}`) },
  ...rows.map((properties, i) => ({ id: `r${i + 1}`, type: 'database-row', parent: 'db-1', ...META, data: { position: `a${i}`, title: properties['p-title'], properties } })),
];

/** Mounts blocks with the database tool. `config` goes to the database tool; `extra` is evaluated in the page to add to it. */
export const mount = async (page: Page, blocks: Blocks, config: Record<string, unknown> = {}, extra?: string): Promise<void> => {
  await page.evaluate(async ({ input, cfg, extraSrc }) => {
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
    holder.style.cssText = 'max-width:1000px;margin:160px auto 0';
    document.body.appendChild(holder);
    const people = { list: () => Promise.resolve([{ id: 'u-ada', name: 'Ada Lovelace' }, { id: 'u-bob', name: 'Bob Stone' }]), me: () => 'u-ada' };
    // `extraSrc` is a function's source; a data: module runs it without eval.
    const more = extraSrc === undefined
      ? {}
      : (await import(`data:text/javascript,export default ${encodeURIComponent(extraSrc)}`) as { default: () => Record<string, unknown> }).default();

    win.blokInstance = new win.Blok({
      holder,
      data: { blocks: input },
      tools: {
        database: { class: win.BlokDatabase, config: { people, ...cfg, ...more } },
        'database-row': { class: win.BlokDatabaseRow },
      },
    });
    await win.blokInstance.isReady;
  }, { input: blocks, cfg: config, extraSrc: extra });
  if (blocks.some((b) => b.type === 'database')) await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

/** Waits two frames for a menu to start opening, then for every finite animation to end. */
export const settleMenu = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(document.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished));
  });
};
const menu = async (page: Page): Promise<Locator> => {
  await settleMenu(page);

  return openedPopover(page);
};
export const cardOf = (page: Page, inner: string): Locator => page.locator(`[data-blok-popover-container]:has(${inner}):visible`).last();
export const cell = (page: Page, row: string, property: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${row}"] [role="gridcell"][data-property-id="${property}"]`);

export const openPeek = async (page: Page, row = 'r1'): Promise<Locator> => {
  const r = page.locator(`[data-blok-database-table-row][data-row-id="${row}"]`).filter({ visible: true }).first();

  await r.hover();
  await r.locator('[data-blok-database-table-open]').click();
  await page.waitForFunction(() => {
    const drawer = document.querySelector<HTMLElement>('[data-blok-database-drawer]');

    return drawer !== null && drawer.hasAttribute('data-open') && drawer.getAnimations().length === 0;
  });

  return page.locator('[data-blok-database-drawer]');
};

type Surface = { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> };

export const surfaces: Surface[] = [
  {
    id: 'db-calendar-no-date', title: 'Calendar → "No date" list', group: 'Database panels', source: ['src/tools/database/database-no-date.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'calendar', name: 'Calendar', calendarBy: 'p-due' })]));
      await page.getByTestId('database-toolbar-no-date').click();
      await page.locator('[data-blok-database-no-date-row]').first().waitFor();
      await settleMenu(page);

      return cardOf(page, '[data-blok-database-no-date-list]');
    },
  },
  {
    id: 'db-calendar-day', title: 'Calendar on a phone → pages of a day', group: 'Database panels', source: ['src/tools/database/database-calendar-day.ts'],
    open: async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await mount(page, database([view({ type: 'calendar', name: 'Calendar', calendarBy: 'p-due' })]));
      await page.locator('[data-blok-database-calendar-day]').first().click();
      await page.getByTestId('database-calendar-day-pages').waitFor();
      await settleMenu(page);

      return cardOf(page, '[data-blok-testid="database-calendar-day-pages"]');
    },
  },
  {
    id: 'db-timeline-zoom', title: 'Timeline → zoom menu', group: 'Database menus', source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' })]));
      await page.locator('[data-blok-database-timeline-zoom]').click();

      return menu(page);
    },
  },
  {
    id: 'db-board-lane-menu', title: 'Board → sub-group lane menu', group: 'Database menus', source: ['src/tools/database/index.ts', 'src/tools/database/database-board-view.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'board', name: 'Board', groupBy: 'p-stage', subGroupBy: 'p-done' })]));
      const header = page.locator('[data-blok-database-board-lane-header]').first();

      await header.hover();
      await header.locator('[data-blok-database-board-lane-menu]').click();

      return menu(page);
    },
  },
  {
    id: 'db-group-calc-menu', title: 'Board → group count calculation', group: 'Database menus', source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'board', name: 'Board', groupBy: 'p-stage' })]));
      await page.locator('[data-blok-database-column-count]').and(page.getByRole('button')).first().click();

      return menu(page);
    },
  },
  {
    id: 'db-table-group-menu', title: 'Grouped table → section menu', group: 'Database menus', source: ['src/tools/database/index.ts', 'src/tools/database/database-table-view.ts'],
    open: async (page) => {
      await mount(page, database([view({ groupBy: 'p-stage' })]));
      const header = page.locator('[data-blok-database-table-group-header]').first();

      await header.hover();
      await header.locator('[data-blok-database-table-group-menu]').click();

      return menu(page);
    },
  },
  {
    id: 'db-relation-related-to', title: 'Add property → Relation → "Related to"', group: 'Database menus', source: ['src/tools/database/index.ts'],
    open: async (page) => {
      const notes = { id: 'db-2', type: 'database', data: { title: 'Notes', schema: [SCHEMA[0]], views: [view({ id: 'w1' })], activeViewId: 'w1' }, content: [] };

      await mount(page, [...database([view()]), notes]);
      await openPeek(page);
      await page.locator('[data-blok-database-drawer-add-prop]').click();
      await page.locator('[data-blok-database-property-type-option="relation"]').click();
      await page.locator('[data-blok-database-related-to]').waitFor({ state: 'attached' });
      await settleMenu(page);

      return page.locator('[data-blok-database-related-to] [data-blok-popover-container]').last();
    },
  },
  {
    id: 'db-peek-add-property', title: 'Row page → "Add a property" types', group: 'Database menus', source: ['src/tools/database/database-card-drawer.ts', 'src/tools/database/database-property-type-popover.ts'],
    open: async (page) => {
      await mount(page, database([view()]));
      await openPeek(page);
      await page.locator('[data-blok-database-drawer-add-prop]').click();
      await settleMenu(page);

      return page.locator('[data-blok-database-property-type-popover]').last();
    },
  },
  {
    id: 'db-template-submenu', title: 'New ⌄ → template ⋯ submenu', group: 'Database menus', source: ['src/tools/database/database-template-menu.ts', 'src/tools/database/index.ts'],
    open: async (page) => {
      await mount(page, templateDb());
      await openTemplateSub(page);

      return menu(page);
    },
  },
  {
    id: 'db-template-repeat-presets', title: 'Template ⋯ → Repeat presets', group: 'Database menus', source: ['src/tools/database/database-template-menu.ts'],
    open: async (page) => {
      await mount(page, templateDb());
      await openTemplateSub(page);
      await page.locator('[data-blok-item-name="template-tpl-repeat"]').click();
      await page.locator('[data-blok-item-name="template-repeat-weekly"], [data-blok-item-name^="template-repeat-"]').first().waitFor();

      return menu(page);
    },
  },
  {
    id: 'db-template-cadence', title: 'Template → Edit cadence', group: 'Database panels', source: ['src/tools/database/database-template-menu.ts'],
    open: async (page) => {
      await mount(page, templateDb({ frequency: 'weekly', start: '2026-10-05T07:30:00.000Z', timeZone: 'Europe/Berlin' }));
      await openTemplateSub(page);
      await page.locator('[data-blok-item-name="template-tpl-repeat"]').click();
      await page.locator('[data-blok-item-name="template-repeat-cadence"]').waitFor();

      return cardOf(page, '[data-blok-item-name="template-repeat-cadence"]');
    },
  },
];

function templateDb(repeat?: Record<string, unknown>): Blocks {
  return [
    {
      id: 'db-1', type: 'database',
      data: { title: 'Tasks', schema: [SCHEMA[0], SCHEMA[1]], views: [view()], activeViewId: 'v1' },
      content: ['r1', 'tpl'],
    },
    { id: 'r1', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
    { id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', properties: { 'p-title': 'Standup' }, template: true, ...(repeat === undefined ? {} : { repeat }) } },
  ];
}

async function openTemplateSub(page: Page): Promise<void> {
  await page.getByTestId('database-toolbar-new-menu').click();
  await page.getByRole('menuitem', { name: 'Standup' }).getByTestId('popover-item-more').click();
  await page.locator('[data-blok-item-name="template-tpl-repeat"]').waitFor();
  await settleMenu(page);
}

const customClass = (page: Page, cls: string): Locator =>
  page.locator(`[data-blok-popover-custom-class~='${cls}'] [data-blok-popover-container]:visible`).last();

const openBuilder = async (page: Page): Promise<Locator> => {
  await mount(page, database([view()]));
  const peek = await openPeek(page);

  await peek.hover();
  await peek.getByRole('button', { name: 'Customize layout' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customize page layout' });

  await dialog.waitFor();
  await settleMenu(page);

  return dialog;
};
const panelCard = (page: Page, testId: string): Locator =>
  page.locator(`[data-blok-popover-container]:has([data-blok-testid="${testId}"]):visible, [data-blok-popover-container][data-blok-testid="${testId}"]:visible`).last();

const BACKLINK_BLOCKS: Blocks = [
  { id: 'top', type: 'paragraph', data: { text: [{ text: 'See ' }, { embed: { page: { id: 'r1' } } }] } },
  {
    id: 'db-1', type: 'database',
    data: { title: 'Tasks', schema: [SCHEMA[0]], views: [view()], activeViewId: 'v1' },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', data: { position: 'a1', title: 'Bravo', properties: { 'p-title': 'Bravo' } }, content: ['b2'] },
  { id: 'b2', type: 'paragraph', parent: 'r2', data: { text: [{ text: 'Bravo body ' }, { embed: { page: { id: 'r1' } } }] } },
];

const tabbedBlocks = (): Blocks => [
  {
    id: 'db-1', type: 'database',
    data: {
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0', pageLayoutStructure: 'tabbed', pageLayoutTabsId: 'lt' }, { id: 'p-due', name: 'Due', type: 'text', position: 'a1' }],
      views: [view({ name: 'Table' })], activeViewId: 'v1',
    },
    content: ['r1', 'r2', 'lt'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-due': 'Friday' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'p-title': 'Bravo', 'p-due': 'Monday' } } },
  { id: 'lt', type: 'tabs', parent: 'db-1', data: {}, content: ['tc', 'tv'] },
  { id: 'tc', type: 'tab', parent: 'lt', data: { title: '' } },
  { id: 'tv', type: 'tab', parent: 'lt', data: { title: 'Roadmap' }, content: ['lv'] },
  {
    id: 'lv', type: 'database', parent: 'tv',
    data: { title: '', schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }], views: [{ id: 'lvv', name: 'Roadmap', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }], activeViewId: 'lvv', source: { databaseId: 'db-1' } },
  },
];

const openDate = async (page: Page): Promise<void> => {
  await mount(page, database([view()]));
  await cell(page, 'r1', 'p-due').click();
  await page.locator('[data-blok-database-date-editor]').waitFor();
};

const openOptionsEditor = async (page: Page, column: string): Promise<void> => {
  await mount(page, database([view()]));
  await page.getByRole('columnheader', { name: column }).click();
  await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
  await page.locator('[data-blok-database-options-editor]').waitFor();
  const option = page.locator('[data-blok-database-options-editor] [data-blok-database-select-option]').first();

  await option.hover();
  await option.locator('[data-blok-database-select-option-menu]').click();
  await settleMenu(page);
};

const tableSelect = async (page: Page): Promise<void> => {
  await mount(page, database([view()]));
  const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]');

  await row.hover();
  await row.locator('[data-blok-database-table-row-checkbox]').click();
  await page.locator('[data-blok-database-table-selection-bar]').waitFor();
};

const CSV = ['Name,Due,Amount,Site,Done,Stage', 'Alpha,2026-03-04,12,https://example.com,Yes,Todo', 'Bravo,2026-03-05,7.5,https://example.org,No,Doing'].join('\n');
const openCsv = async (page: Page, map: boolean): Promise<Locator> => {
  await mount(page, database([view()]));
  await page.getByTestId('database-toolbar-settings').click();
  await page.getByTestId('database-settings-more').click();
  await page.getByTestId('database-settings-csv-import').click();
  const dialog = page.getByRole('dialog');

  if (map) {
    await dialog.locator('[data-blok-database-csv-input]').setInputFiles({ name: 'tasks.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
    await dialog.getByTestId('database-csv-map').click();
    await dialog.getByTestId('database-csv-type').first().waitFor();
  }
  await settleMenu(page);

  return dialog;
};

const AI = "() => ({ ai: { autofill: () => Promise.resolve('Summary') } })";

surfaces.push(
  {
    id: 'db-layout-heading-menu', title: 'Customize layout → Heading module ⋯', group: 'Database panels', source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      const dialog = await openBuilder(page);

      await dialog.locator('[data-blok-database-layout-module="heading"]').getByRole('button', { name: 'Action menu for module' }).click();
      await settleMenu(page);

      return panelCard(page, 'database-layout-heading-menu');
    },
  },
  {
    id: 'db-layout-group-menu', title: 'Customize layout → Property group ⋯', group: 'Database panels', source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      const dialog = await openBuilder(page);

      await dialog.locator('[data-blok-database-layout-module="group"]').getByRole('button', { name: 'Action menu for module' }).click();
      await settleMenu(page);

      return panelCard(page, 'database-layout-group-menu');
    },
  },
  {
    id: 'db-layout-add-module', title: 'Customize layout → "+" Add page module', group: 'Database panels', source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      const dialog = await openBuilder(page);

      await dialog.getByRole('button', { name: 'Add page module' }).click();
      await settleMenu(page);

      return panelCard(page, 'database-layout-add-module-menu');
    },
  },
  {
    id: 'db-layout-preview', title: 'Customize layout → Preview page picker', group: 'Database menus', source: ['src/tools/database/page-layout-builder.ts'],
    open: async (page) => {
      const dialog = await openBuilder(page);

      await dialog.locator('[data-blok-database-layout-preview]').click();

      return menu(page);
    },
  },
  {
    id: 'db-selection-more', title: 'Table selection bar → ⋯', group: 'Database menus', source: ['src/tools/database/database-table-view.ts', 'src/tools/database/index.ts'],
    open: async (page) => {
      await tableSelect(page);
      await page.locator('[data-blok-database-table-selection-more]').click();

      return menu(page);
    },
  },
  {
    id: 'db-selection-bulk-edit', title: 'Table selection → ⌘/ property list', group: 'Database menus', source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await tableSelect(page);
      await page.keyboard.press('ControlOrMeta+/');

      return menu(page);
    },
  },
  {
    id: 'db-board-selection-menu', title: 'Board selection → ⌘/ actions', group: 'Database menus', source: ['src/tools/database/index.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'board', name: 'Board', groupBy: 'p-stage' })]));
      await page.locator('[data-blok-database-card][data-row-id="r1"]').click({ modifiers: ['ControlOrMeta'] });
      await page.keyboard.press('ControlOrMeta+/');

      return menu(page);
    },
  },
  {
    id: 'db-table-load-limit', title: 'Table "Load more" → load limit ⋯', group: 'Database menus', source: ['src/tools/database/database-table-view.ts'],
    open: async (page) => {
      const rows = Array.from({ length: 12 }, (_, i) => ({ 'p-title': `Row ${i + 1}` }));

      await mount(page, database([view({ loadLimit: 10 })], rows));
      await page.locator('[data-blok-database-table-load-limit-menu]').click();

      return menu(page);
    },
  },
  {
    id: 'db-peek-backlinks', title: 'Row page → backlinks list', group: 'Database menus', source: ['src/tools/database/database-card-drawer.ts'],
    open: async (page) => {
      await mount(page, BACKLINK_BLOCKS);
      await openPeek(page);
      await page.locator('[data-blok-database-drawer-title]').hover();
      await page.locator('[data-blok-database-drawer]').getByRole('button', { name: /backlink/ }).click();
      await page.getByText('Linked to this page').waitFor();

      return menu(page);
    },
  },
  {
    id: 'db-peek-row-tab-menu', title: 'Row page → view tab menu', group: 'Database menus', source: ['src/tools/database/database-card-drawer.ts'],
    open: async (page) => {
      await mount(page, tabbedBlocks());
      await openPeek(page, 'r2');
      const roadmap = page.locator('[data-blok-database-drawer]').getByRole('tab', { name: 'Roadmap' });

      await roadmap.click();
      await roadmap.click();
      await page.getByRole('menuitem', { name: 'Copy link to view' }).waitFor();

      return menu(page);
    },
  },
  {
    id: 'db-options-flyout', title: 'Edit property → option ⋯ flyout', group: 'Database panels', source: ['src/tools/database/cells/options-editor.ts'],
    open: async (page) => {
      await openOptionsEditor(page, 'Stage');

      return customClass(page, 'blok-database-row-option-menu');
    },
  },
  {
    id: 'db-status-group-menu', title: 'Status option flyout → Group ›', group: 'Database panels', source: ['src/tools/database/cells/options-editor.ts'],
    open: async (page) => {
      await openOptionsEditor(page, 'Status');
      await page.locator('[data-blok-database-option-group]').first().click();
      await settleMenu(page);

      return customClass(page, 'blok-database-option-group-menu');
    },
  },
  {
    id: 'db-date-time-format', title: 'Date picker → Time format', group: 'Database menus', source: ['src/tools/database/cells/date-editor.ts'],
    open: async (page) => {
      await openDate(page);
      await page.locator('[data-blok-database-date-time-toggle]').click();
      await page.locator('[data-blok-database-date-setting="timeFormat"]').click();
      await settleMenu(page);

      return page.locator('[data-blok-database-date-setting-menu="timeFormat"]');
    },
  },
  {
    id: 'db-formula-preview-picker', title: 'Formula editor → preview row picker', group: 'Database menus', source: ['src/tools/database/database-formula-editor.ts'],
    open: async (page) => {
      await mount(page, database([view()]));
      await page.getByRole('columnheader', { name: 'Double' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.getByRole('menuitem', { name: 'Edit formula' }).click();
      await page.locator('[data-blok-database-formula-preview-row]').click();
      await settleMenu(page);

      return page.locator('[data-blok-database-formula-preview-picker]');
    },
  },
  {
    id: 'db-cell-comment', title: 'Cell → Comment popover', group: 'Database panels', source: ['src/tools/database/database-comments.ts'],
    open: async (page) => {
      await mount(page, database([view()]));
      await cell(page, 'r1', 'p-title').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Comment/ }).click();
      await page.getByRole('textbox', { name: 'Add a comment…' }).waitFor();

      return menu(page);
    },
  },
  {
    id: 'db-csv-type-picker', title: 'CSV import → column type picker', group: 'Database menus', source: ['src/tools/database/database-csv-import-dialog.ts'],
    open: async (page) => {
      const dialog = await openCsv(page, true);

      await dialog.getByTestId('database-csv-type').nth(5).click();

      return menu(page);
    },
  },
  {
    id: 'db-autofill-summarize-menu', title: 'AI autofill setup → Summarize menu', group: 'Database menus', source: ['src/tools/database/database-autofill-setup.ts'],
    open: async (page) => {
      await mount(page, database([view()]), {}, AI);
      await page.getByRole('button', { name: 'Add property' }).click();
      await page.locator('[data-blok-database-property-autofill-option="summary"]').click();
      const setup = page.locator('[data-blok-database-autofill-setup]');

      await setup.waitFor();
      await setup.locator('[data-blok-database-autofill-action]').filter({ hasText: 'Summarize' }).click();

      return menu(page);
    },
  },
  {
    id: 'db-delete-confirm', title: 'Delete database → confirm', group: 'Dialogs', source: ['src/tools/database/database-confirm-dialog.ts'],
    open: async (page) => {
      await mount(page, database([view()]));
      await page.locator('[data-blok-database-title]').hover();
      await page.getByTestId('settings-toggler').first().click();
      await page.getByTestId('block-tunes-popover').locator('[data-blok-item-name="delete"]').click();
      await page.getByRole('alertdialog').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-database-confirm-dialog]');
    },
  },
  {
    id: 'db-csv-import-dialog', title: 'CSV import dialog', group: 'Dialogs', source: ['src/tools/database/database-csv-import-dialog.ts'],
    open: (page) => openCsv(page, true),
  },
  {
    id: 'db-template-gallery', title: 'New database → More templates gallery', group: 'Dialogs', source: ['src/tools/database/database-template-gallery.ts'],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }]);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/database');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="database"]:visible').click();
      await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'More templates' }).click();
      const gallery = page.getByRole('dialog', { name: 'More templates' });

      await gallery.waitFor();
      await settleMenu(page);

      return gallery;
    },
  },
  {
    id: 'db-chart-drilldown', title: 'Chart → drill-down', group: 'Dialogs', source: ['src/tools/database/database-chart-drilldown.ts'],
    open: async (page) => {
      await mount(page, database([view({ type: 'chart', name: 'Chart', groupBy: 'p-stage' })]));
      await page.locator('[data-blok-database-chart-hit][data-key="o-todo"]').first().click();
      await settleMenu(page);

      return page.locator('[data-blok-database-drilldown-panel]');
    },
  },
  {
    id: 'db-person-hover-card', title: 'Person → hover card', group: 'Floating cards and toolbars', source: ['src/tools/database/cells/display.ts'],
    open: async (page) => {
      const schema = [SCHEMA[0], { id: 'p-person', name: 'Person', type: 'person', position: 'a1' }];

      await mount(page, database([view()], [{ 'p-title': 'Alpha', 'p-person': ['u-bob'] }], schema));
      await page.locator('[data-blok-database-person-chip]').first().hover();
      await page.locator('[data-blok-database-person-card]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-database-person-card]');
    },
  },
  {
    id: 'db-place-hover-card', title: 'Place → hover card', group: 'Floating cards and toolbars', source: ['src/tools/database/cells/display.ts'],
    open: async (page) => {
      const schema = [SCHEMA[0], { id: 'p-where', name: 'Where', type: 'place', position: 'a1' }];

      await mount(page, database([view()], [{ 'p-title': 'HQ', 'p-where': { name: 'Head office', address: '10 Downing St, London', lat: 51.5, lon: -0.12 } }], schema));
      await cell(page, 'r1', 'p-where').hover();
      await page.locator('[data-blok-database-place-card]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-database-place-card]');
    },
  },
  {
    id: 'db-selection-bar', title: 'Database selection bar', group: 'Floating cards and toolbars', source: ['src/tools/database/database-selection-bar.ts', 'src/tools/database/database-table-view.ts'],
    open: async (page) => {
      await tableSelect(page);
      await settleMenu(page);

      return page.locator('[data-blok-database-table-selection-bar]');
    },
  },
);
