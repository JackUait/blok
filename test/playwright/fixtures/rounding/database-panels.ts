import type { Locator, Page } from '@playwright/test';
import { settleMenu } from './database-menus';

type Blocks = Array<Record<string, unknown>>;
type Lever = { pages?: boolean; map?: boolean; forms?: boolean; autofill?: boolean; buttons?: boolean };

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
  { id: 'p-due', name: 'Due', type: 'date', position: 'a4' },
];

const view = (id: string, type: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ id, name: type === 'table' ? 'Table' : type[0].toUpperCase() + type.slice(1), type, position: 'a0', sorts: [], filters: [], visibleProperties: [], ...extra });

/** db-1 with the given views and two rows, plus db-2 to link or move to. */
const blocks = (views: Array<Record<string, unknown>> = [view('v1', 'table')], schema: unknown[] = SCHEMA): Blocks => [
  {
    id: 'db-1',
    type: 'database',
    data: { title: 'Tasks', schema, views, activeViewId: String(views[0].id) },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-todo' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', title: 'Beta', properties: { 'p-title': 'Beta', 'p-stage': 'o-doing' } } },
  {
    id: 'db-2',
    type: 'database',
    data: {
      title: 'Notes',
      schema: [{ id: 'q-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'q-open', name: 'Open', type: 'checkbox', position: 'a1' }],
      views: [view('w1', 'table')],
      activeViewId: 'w1',
    },
    content: [],
  },
];

const mount = async (page: Page, input: Blocks, lever: Lever = {}, width = 900): Promise<void> => {
  await page.evaluate(async ({ input, lever, width }) => {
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
    holder.style.cssText = `max-width:${width}px;margin:200px auto 0`;
    document.body.appendChild(holder);
    const config: Record<string, unknown> = {};

    if (lever.map) config.map = { render: (container: HTMLElement) => container.append('Map') };
    if (lever.forms) config.forms = { onSubmit: () => undefined, workspaceName: 'Personal', link: () => 'https://forms.example.test/f/1' };
    if (lever.autofill) config.ai = { autofill: () => Promise.resolve(null) };
    if (lever.buttons) config.buttons = { onNotify: () => undefined };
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
        ...(lever.pages ? { page: pageTool } : {}),
      },
    });
    await win.blokInstance.isReady;
  }, { input, lever, width });
};

const mountDb = async (page: Page, input: Blocks, lever: Lever = {}): Promise<void> => {
  await mount(page, input, lever);
  await page.locator('[data-blok-database-wrapper]').first().waitFor();
};

const byId = (page: Page, id: string): Locator => page.locator(`[data-blok-testid="${id}"]`);

/** The CellPopover card that holds the panel with this testid. */
const card = async (page: Page, id: string): Promise<Locator> => {
  await byId(page, id).first().waitFor();

  return page.locator(`[data-blok-popover-container]:has([data-blok-testid="${id}"]):visible`).last();
};

const settings = async (page: Page, input: Blocks, lever: Lever = {}): Promise<void> => {
  await mountDb(page, input, lever);
  await byId(page, 'database-toolbar-settings').first().click();
  await byId(page, 'database-view-settings').waitFor();
};

/** Opens View settings, clicks each row in turn, returns the settings card. */
const settingsPage = async (page: Page, input: Blocks, rows: string[], lever: Lever = {}): Promise<Locator> => {
  await settings(page, input, lever);
  for (const row of rows) await byId(page, row).first().click();
  await settleMenu(page);

  return card(page, 'database-view-settings');
};

const SORTED = [view('v1', 'table', { sorts: [{ id: 's1', propertyId: 'p-due', direction: 'asc' }] })];
const sortPanel = async (page: Page): Promise<void> => {
  await mountDb(page, blocks(SORTED));
  await byId(page, 'database-sort-pill').click();
  await byId(page, 'database-sort-panel').waitFor();
};

const filtered = (propertyId: string, operator: string): Blocks => blocks([view('v1', 'table', { filters: [{ id: 'f1', propertyId, operator, value: null }] })]);
const filterRule = async (page: Page, propertyId = 'p-amount', operator = 'equals'): Promise<void> => {
  await mountDb(page, filtered(propertyId, operator));
  await byId(page, 'database-filter-pill-f1').click();
  await byId(page, 'database-filter-popover').waitFor();
};

const COLOR = [view('v1', 'table', { colorRules: [{ id: 'c1', propertyId: 'p-stage', operator: 'equals', value: null, color: 'match' }] })];

const RULE = { propertyId: 'p-amount', operator: 'equals', value: null };

const linkedSource = (): Blocks => [
  ...blocks(),
  { id: 'p0', type: 'paragraph', data: { text: '' } },
];

const linkedBlock = (): Blocks => [
  ...blocks(),
  {
    id: 'linked-1',
    type: 'database',
    data: { source: { databaseId: 'db-1' }, schema: [{ id: 'stub', name: 'Name', type: 'title', position: 'a0' }], views: [view('lv', 'table')], activeViewId: 'lv' },
  },
];

const FORM_SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-email', name: 'Email', type: 'email', position: 'a1' },
];
const form = (): Blocks => [
  {
    id: 'db-1',
    type: 'database',
    data: { schema: FORM_SCHEMA, views: [view('v1', 'form', { name: 'Form' })], activeViewId: 'v1' },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'HQ', 'p-email': 'hq@example.com' } } },
];
const formQuestion = (page: Page, id: string): Locator => page.locator(`[data-blok-database-form-question="${id}"]`);

const BUTTON = (): Blocks => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        {
          id: 'p-bulk', name: 'Bulk', type: 'button', position: 'a1',
          button: { label: 'Mark seen', buttonActions: [{ id: 'b', type: 'editPages', target: { type: 'database', databaseId: 'db-2' }, edits: [{ id: 'e1', propertyId: 'q-open', value: true }] }] },
        },
      ],
      views: [view('v1', 'table')],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
  ...blocks().slice(3),
];

const MAP_SCHEMA = [...SCHEMA, { id: 'p-where', name: 'Where', type: 'place', position: 'a5' }];
const MAP = [view('v1', 'map', { name: 'Map' })];

const VS = 'src/tools/database/database-view-settings-panel.ts';

type Surface = { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> };

const LIST: Surface[] = [
  {
    id: 'db-sort-editor', title: 'Database → sort pill → sort editor', group: 'Database panels', source: ['src/tools/database/database-sort-panel.ts'],
    open: async (page) => { await sortPanel(page); return card(page, 'database-sort-panel'); },
  },
  {
    id: 'db-sort-add-picker', title: 'Sort editor → Add sort', group: 'Database panels', source: ['src/tools/database/database-sort-panel.ts'],
    open: async (page) => { await sortPanel(page); await byId(page, 'database-sort-add').click(); return card(page, 'database-sort-add-picker'); },
  },
  {
    id: 'db-sort-property-flyout', title: 'Sort editor → property list', group: 'Database menus', source: ['src/tools/database/database-sort-flyouts.ts'],
    open: async (page) => { await sortPanel(page); await byId(page, 'database-sort-property-s1').click(); return card(page, 'database-sort-property-picker'); },
  },
  {
    id: 'db-sort-direction-flyout', title: 'Sort editor → direction list', group: 'Database menus', source: ['src/tools/database/database-sort-flyouts.ts'],
    open: async (page) => { await sortPanel(page); await byId(page, 'database-sort-direction-s1').click(); return card(page, 'database-sort-direction-picker'); },
  },
  {
    id: 'db-filter-rule', title: 'Database → filter pill → rule', group: 'Database panels', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => { await filterRule(page); return card(page, 'database-filter-popover'); },
  },
  {
    id: 'db-filter-operator-flyout', title: 'Filter rule → operator list', group: 'Database menus', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => { await filterRule(page); await byId(page, 'database-filter-operator').click(); return card(page, 'database-filter-operator-picker'); },
  },
  {
    id: 'db-filter-more-flyout', title: 'Filter rule → ⋯ menu', group: 'Database menus', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => { await filterRule(page); await byId(page, 'database-filter-more').click(); return card(page, 'database-filter-more-menu'); },
  },
  {
    id: 'db-filter-side-flyout', title: 'Date filter rule → Start / End date', group: 'Database menus', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => { await filterRule(page, 'p-due', 'equals'); await byId(page, 'database-filter-side').click(); return card(page, 'database-filter-side-picker'); },
  },
  {
    id: 'db-filter-date-presets', title: 'Date filter rule → date presets', group: 'Database menus', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => { await filterRule(page, 'p-due', 'equals'); await byId(page, 'database-filter-date-presets').click(); return card(page, 'database-filter-date-menu'); },
  },
  {
    id: 'db-filter-value-flyout', title: 'Conditional color rule → value list', group: 'Database menus', source: ['src/tools/database/database-filter-chip.ts'],
    open: async (page) => {
      await settingsPage(page, blocks(COLOR), ['database-settings-color']);
      await byId(page, 'database-color-value-c1').click();
      return card(page, 'database-filter-value-picker');
    },
  },
  {
    id: 'db-advanced-filter', title: 'Database → advanced filter pill', group: 'Database panels', source: [VS],
    open: async (page) => {
      await mountDb(page, blocks([view('v1', 'table', { filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'f1', ...RULE }, { id: 'f2', ...RULE }] } })]));
      await byId(page, 'database-advanced-pill').click();
      return card(page, 'database-advanced-filter');
    },
  },
  {
    id: 'db-button-filter-list', title: 'Button property → Edit pages in → filter list', group: 'Database panels', source: [VS, 'src/tools/database/index.ts'],
    open: async (page) => {
      await mountDb(page, BUTTON(), { buttons: true });
      await page.getByRole('columnheader').and(page.locator('[data-property-id="p-bulk"]')).click();
      await page.getByRole('menuitem', { name: 'Edit automation' }).click();
      await page.getByRole('menuitem', { name: 'Edit pages in…' }).click();
      await page.getByRole('menuitem', { name: 'All pages' }).click();
      return card(page, 'database-button-filter');
    },
  },
  {
    id: 'db-linked-source-picker', title: '/linked → choose a data source', group: 'Database panels', source: ['src/tools/database/database-linked-picker.ts'],
    open: async (page) => {
      await mount(page, linkedSource());
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/linked');
      await page.keyboard.press('Enter');
      return card(page, 'database-linked-picker');
    },
  },
  {
    id: 'db-linked-add-view', title: 'Linked view → add view → Link to existing data source', group: 'Database panels', source: ['src/tools/database/database-linked-picker.ts'],
    open: async (page) => {
      await mountDb(page, linkedBlock());
      await page.locator('[data-blok-database-add-view]').nth(2).click({ force: true });
      await page.locator('[data-blok-database-view-option="board"]').click();
      return card(page, 'database-linked-add-view');
    },
  },
  {
    id: 'db-new-source-panel', title: 'Add view → New data source', group: 'Database panels', source: ['src/tools/database/database-new-source-panel.ts'],
    open: async (page) => {
      await mountDb(page, blocks());
      await page.locator('[data-blok-database-add-view]').first().click({ force: true });
      await page.locator('[data-blok-database-view-new-source]').click();
      return card(page, 'database-new-source-panel');
    },
  },
  {
    id: 'db-new-database-panel', title: '/board → New database', group: 'Database panels', source: ['src/tools/database/database-new-source-panel.ts'],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }], {}, 1100);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/board');
      await page.keyboard.press('Enter');
      return card(page, 'database-new-database-panel');
    },
  },
  {
    id: 'db-form-share', title: 'Form → Share form', group: 'Database panels', source: ['src/tools/database/database-form-share.ts'],
    open: async (page) => {
      await mountDb(page, form(), { forms: true });
      await page.getByRole('button', { name: 'Share form' }).click();
      return card(page, 'database-form-share');
    },
  },
  {
    id: 'db-form-select-type', title: 'Form → add question → Select type', group: 'Database panels', source: ['src/tools/database/database-form-view.ts'],
    open: async (page) => {
      await mountDb(page, form(), { forms: true });
      const q = formQuestion(page, 'p-email');
      await q.hover();
      await q.locator('[data-blok-database-form-gap]').hover({ position: { x: 60, y: 12 } });
      await q.getByTestId('database-form-insert-question').click();
      return card(page, 'database-form-select-type');
    },
  },
  {
    id: 'db-form-question-options', title: 'Form question → ⋯ Question options', group: 'Database panels', source: ['src/tools/database/database-form-view.ts'],
    open: async (page) => {
      await mountDb(page, form(), { forms: true });
      await formQuestion(page, 'p-email').getByTestId('database-form-question-menu').click();
      return card(page, 'database-form-question-settings');
    },
  },
  {
    id: 'db-settings-automations', title: 'View settings → Automations', group: 'Database panels', source: ['src/tools/database/database-automations-panel.ts'],
    open: (page) => settingsPage(page, blocks(), ['database-settings-automations']),
  },
  {
    id: 'db-settings-automation-editor', title: 'View settings → Automations → New automation', group: 'Database panels', source: ['src/tools/database/database-automations-panel.ts'],
    open: (page) => settingsPage(page, blocks(), ['database-settings-automations', 'database-automation-new']),
  },
  {
    id: 'db-settings-color', title: 'View settings → Conditional color', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(COLOR), ['database-settings-color']),
  },
  {
    id: 'db-settings-subgroup', title: 'View settings → Sub-group', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks([view('v1', 'board', { groupBy: 'p-stage' })]), ['database-settings-subgroup']),
  },
  {
    id: 'db-settings-source', title: 'View settings → Source', group: 'Database panels', source: [VS],
    open: async (page) => {
      await mountDb(page, blocks());
      await page.locator('[data-blok-database-add-view]').first().click({ force: true });
      await page.locator('[data-blok-database-view-new-source]').click();
      await byId(page, 'database-new-source-empty').click();
      await byId(page, 'database-new-source-panel').waitFor({ state: 'hidden' });
      await byId(page, 'database-toolbar-settings').first().click();
      await byId(page, 'database-settings-source').click();
      await settleMenu(page);
      return card(page, 'database-view-settings');
    },
  },
  {
    id: 'db-settings-link-source', title: 'View settings → Manage data sources → Link', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-manage-sources', 'database-manage-sources-link']),
  },
  {
    id: 'db-settings-autofill', title: 'View settings → AI Autofill', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-autofill'], { autofill: true }),
  },
  {
    id: 'db-settings-turn-into', title: 'View settings → Turn into', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-turn-into']),
  },
  {
    id: 'db-settings-more', title: 'View settings → More settings', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-more']),
  },
  {
    id: 'db-settings-subitems', title: 'View settings → More → Sub-items', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-more', 'database-settings-subitems']),
  },
  {
    id: 'db-settings-dependencies', title: 'View settings → More → Dependencies', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-more', 'database-settings-dependencies']),
  },
  {
    id: 'db-settings-open-pages', title: 'View settings → Layout → Open pages in', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-layout', 'database-settings-open-pages']),
  },
  {
    id: 'db-settings-load-limit', title: 'View settings → Layout → Load limit', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-layout', 'database-settings-load-limit']),
  },
  {
    id: 'db-settings-map-by', title: 'Map view settings → Layout → Map by', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(MAP, MAP_SCHEMA), ['database-settings-layout', 'database-settings-map-by'], { map: true }),
  },
  {
    id: 'db-settings-map-height', title: 'Map view settings → Map height', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(MAP, MAP_SCHEMA), ['database-settings-map-height'], { map: true }),
  },
  {
    id: 'db-settings-advanced-filter', title: 'View settings → Filter → Add advanced filter', group: 'Database panels', source: [VS],
    open: (page) => settingsPage(page, blocks(), ['database-settings-filter', 'database-filter-advanced']),
  },
  {
    id: 'db-linked-new-view', title: 'Linked view → add view → New view', group: 'Database panels', source: ['src/tools/database/database-linked-picker.ts'],
    open: async (page) => {
      await mountDb(page, linkedBlock());
      await page.locator('[data-blok-database-add-view]').nth(2).click({ force: true });
      await page.locator('[data-blok-database-view-option="board"]').click();
      await byId(page, 'database-linked-source-db-1').click();
      await page.getByText('Views on Tasks').waitFor();
      return card(page, 'database-linked-add-view');
    },
  },
  {
    id: 'db-settings-layout-choices', title: 'Calendar view settings → Layout → Show calendar by', group: 'Database panels', source: [VS, 'src/tools/database/database-layout-items.ts'],
    open: (page) => settingsPage(page, blocks([view('v1', 'calendar', { name: 'Calendar' })]), ['database-settings-layout', 'database-calendar-show-by']),
  },
];

/** The pointer leaves the card, so no row keeps a hover plate in the rest shot. */
export const surfaces: Surface[] = LIST.map((s) => ({
  ...s,
  open: async (page) => {
    const found = await s.open(page);

    await page.mouse.move(2, 998);

    return found;
  },
}));
