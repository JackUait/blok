import type { Locator, Page } from '@playwright/test';
import { database, mount, openPeek, settleMenu, view } from './database-menus';

type Blocks = Array<Record<string, unknown>>;
type Surface = { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> };

const DB = 'src/tools/database';
const AI = "() => ({ ai: { autofill: () => Promise.resolve('Summary') } })";
const CSV = ['Name,Due,Amount,Site,Done,Stage', 'Alpha,2026-03-04,12,https://example.com,Yes,Todo', 'Bravo,2026-03-05,7.5,https://example.org,No,Doing'].join('\n');
const FORMS = "() => ({ forms: { onSubmit: () => undefined, workspaceName: 'Personal', link: () => 'https://forms.example.test/f/1' } })";

/** The database block's content wrapper, once its views settle. */
const blockOf = async (page: Page, index = 0): Promise<Locator> => {
  await settleMenu(page);

  return page.locator('[data-blok-element-content]:has([data-blok-database-wrapper])').nth(index);
};


const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedAt: Date.UTC(2026, 9, 28, 7, 39) };
const MAP = "() => ({ map: { render: (container) => container.append('Map') } })";
const PLACES = "() => ({ map: { render: (container) => container.append('Map'), renderPlace: (container) => container.append('Mini map'), geocode: () => Promise.resolve([{ id: 'x', name: 'Louvre Museum', address: 'Rue de Rivoli, Paris', lat: 48.86, lon: 2.33 }]), currentLocation: () => Promise.resolve({ name: 'Here', lat: 48.85, lon: 2.35 }) } })";
const IMAGE = '/test/playwright/fixtures/image/shot.png';
const MANY = Array.from({ length: 12 }, (_, i) => ({ id: `o-${i}`, label: `Group ${i}`, color: 'gray', position: `a${i}` }));

/** Every property type the views draw a part for. */
const RICH = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a1', config: { options: MANY } },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a2' },
  { id: 'p-file', name: 'Files', type: 'files', position: 'a3' },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a4' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a5' },
  { id: 'p-where', name: 'Where', type: 'place', position: 'a6' },
  { id: 'p-go', name: 'Go', type: 'button', position: 'a7', button: { label: 'Mark done', buttonActions: [] } },
];
const FILE = [{ id: 'f1', name: 'shot.png', url: IMAGE }, { id: 'f2', name: 'brief.pdf', url: 'https://example.com/brief.pdf' }];

/** Twelve rows in the first group, so a view with a load limit of 10 shows "Load more". */
const richRows = (count = 12): Blocks => Array.from({ length: count }, (_, i) => ({
  'p-title': `Row ${i + 1}`,
  'p-stage': i === count - 1 ? 'o-1' : 'o-0',
  'p-amount': i,
  'p-file': i < 2 ? FILE : undefined,
  'p-due': `2026-12-${String(1 + i).padStart(2, '0')}`,
  'p-done': i % 2 === 0,
  'p-where': { name: 'Eiffel Tower', lat: 48.8584, lon: 2.2945 },
}));
const rich = (...list: Array<Record<string, unknown>>): Blocks => database(views(...list), richRows(), RICH);

/** A database whose row pages show every part: a cover, an icon, heading pins, a details panel, a section, a hidden property, backlinks and comments. */
const PAGE_SCHEMA = [
  {
    id: 'p-title', name: 'Name', type: 'title', position: 'a0',
    pageLayoutSections: [{ id: 's1', name: 'Planning' }],
    pageLayoutPlacements: [
      { id: 'p-amount', place: 'heading' }, { id: 'p-stage', place: 'heading' }, { id: 'p-due', place: 'heading' }, { id: 'p-note', place: 'heading' },
      { id: 'p-owner', place: 'heading' }, { id: 'p-site', place: 'heading' }, { id: 'p-mail', place: 'heading' },
      { id: 'p-done', place: 'panel' }, { id: 'p-file', place: 'section', sectionId: 's1' },
    ],
  },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a2', config: { options: MANY.slice(0, 2) } },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a3' },
  { id: 'p-note', name: 'Note', type: 'text', position: 'a4' },
  { id: 'p-owner', name: 'Owner', type: 'text', position: 'a5' },
  { id: 'p-site', name: 'Site', type: 'url', position: 'a6' },
  { id: 'p-mail', name: 'Mail', type: 'email', position: 'a7' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a8' },
  { id: 'p-file', name: 'Files', type: 'files', position: 'a9' },
  { id: 'p-hidden', name: 'Secret', type: 'text', position: 'b0', pageVisibility: 'hidden' },
  { id: 'p-loose', name: 'Loose', type: 'text', position: 'b1' },
];
const COMMENT = (id: string, parent: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ id, type: 'database-comment', parent, data: { text: 'Looks good', createdAt: Date.UTC(2026, 10, 2), authorId: 'u-ada', authorName: 'Ada Lovelace', ...extra } });
const pageDb = (mode: string): Blocks => {
  const [db, r1, ...rest] = database(views({ name: 'Table', openPagesIn: mode }), [
    { 'p-title': 'Alpha', 'p-amount': 3, 'p-stage': 'o-0', 'p-due': '2026-12-09', 'p-note': 'Ship it', 'p-file': FILE, 'p-hidden': 'x' },
    { 'p-title': 'Beta' },
  ], PAGE_SCHEMA);

  return [
    { id: 'top', type: 'paragraph', data: { text: [{ text: 'See ' }, { embed: { page: { id: 'r1' } } }] } },
    { ...db, content: [...(db.content as string[]), 'c1', 'c2'] },
    { ...r1, data: { ...(r1.data as Record<string, unknown>), cover: IMAGE, icon: '🍎' } },
    ...rest,
    COMMENT('c1', 'r1', { attachments: [{ url: IMAGE, name: 'shot.png' }] }),
    COMMENT('c2', 'r1', { propertyId: 'p-note' }),
  ];
};
/** Opens r1's page in `mode` and opens its details panel when there is one. */
const openPage = async (page: Page, mode: string): Promise<Locator> => {
  await mount(page, pageDb(mode));
  const drawer = await openPeek(page);
  const details = drawer.locator('[data-blok-database-drawer-details-toggle]');

  if (await details.count() > 0 && await details.getAttribute('aria-expanded') === 'false') await details.click();
  await drawer.hover();
  await settleMenu(page);

  return drawer;
};

/** The popover card holding the element with this testid. */
const cardWith = async (page: Page, testId: string): Promise<Locator> => {
  await page.getByTestId(testId).first().waitFor();
  await settleMenu(page);

  return page.locator(`[data-blok-popover-container]:has([data-blok-testid="${testId}"]):visible`).last();
};
/** Opens View settings and clicks each row in turn. */
const settingsAt = async (page: Page, input: Blocks, rows: string[]): Promise<Locator> => {
  await mount(page, input);
  await page.getByTestId('database-toolbar-settings').first().click();
  for (const row of rows) await page.getByTestId(row).first().click();

  return cardWith(page, 'database-view-settings');
};
const filterOn = async (page: Page, propertyId: string, operator: string, value: unknown): Promise<Locator> => {
  await mount(page, database(views({ name: 'Table', filters: [{ id: 'f1', propertyId, operator, value }] })));
  await page.getByTestId('database-filter-pill-f1').click();

  return cardWith(page, 'database-filter-popover');
};
const RULE = { propertyId: 'p-amount', operator: 'equals', value: null };

const views = (...list: Array<Record<string, unknown>>): Blocks => list.map((v, i) => view({ id: `v${i + 1}`, position: `a${i}`, ...v }));


/** Hovers one database toolbox entry so the preview card draws its picture. */
const previewOf = (item: string): Surface => ({
  id: `db-st-preview-${item}`, title: `Toolbox → ${item} preview card`, group: 'Floating cards and toolbars', source: [`${DB}/preview.ts`],
  open: async (page) => {
    await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }]);
    const paragraph = page.locator('[data-blok-id="p0"] [contenteditable]');

    await paragraph.click();
    await paragraph.type('/');
    await page.getByTestId('toolbox-popover').locator(`[data-blok-item-name="${item}"]:visible`).first().hover();
    const card = page.getByTestId('toolbox-preview');

    await card.locator('[data-blok-preview]').first().waitFor();
    await settleMenu(page);
    // The drawings loop forever; the law waits for every animation to end, so stop the loops where they stand.
    await page.evaluate(() => document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations === Infinity).forEach((animation) => animation.cancel()));

    return card;
  },
});

export const surfaces: Surface[] = [
  ...['database', 'tableView', 'board', 'mapView', 'galleryView', 'listView', 'feedView', 'calendarView', 'timelineView', 'databaseForm', 'linkedDatabase'].map(previewOf),
  {
    id: 'db-st-board', title: 'Board view, a card hovered', group: 'Block states', source: [`${DB}/database-board-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'board', name: 'Board', groupBy: 'p-status' })));
      await page.locator('[data-blok-database-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-gallery', title: 'Gallery view, a card hovered', group: 'Block states', source: [`${DB}/database-gallery-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'gallery', name: 'Gallery' })));
      await page.locator('[data-blok-database-gallery-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-list', title: 'List view, a row hovered', group: 'Block states', source: [`${DB}/database-list-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'list', name: 'List', visibleProperties: ['p-stage', 'p-due'] })));
      await page.locator('[data-blok-database-list-row]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-calendar', title: 'Calendar view', group: 'Block states', source: [`${DB}/database-calendar-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'calendar', name: 'Calendar', calendarBy: 'p-due' })));
      await page.locator('[data-blok-database-calendar-event]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-timeline', title: 'Timeline view', group: 'Block states', source: [`${DB}/database-timeline-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' })));
      await page.locator('[data-blok-database-timeline-bar]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-feed', title: 'Feed view', group: 'Block states', source: [`${DB}/database-feed-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'feed', name: 'Feed' })));
      await page.locator('[data-blok-database-feed-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-form', title: 'Form view builder', group: 'Block states', source: [`${DB}/database-form-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'form', name: 'Form' })), {}, FORMS);

      return blockOf(page);
    },
  },
  {
    id: 'db-st-chart', title: 'Chart view', group: 'Block states', source: [`${DB}/database-chart-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'chart', name: 'Chart', groupBy: 'p-stage', subGroupBy: 'p-done' })));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-map', title: 'Map view', group: 'Block states', source: [`${DB}/database-map-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'map', name: 'Map' })));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-dashboard', title: 'Dashboard view', group: 'Block states', source: [`${DB}/database-dashboard-view.ts`],
    open: async (page) => {
      await mount(page, database(views(
        { type: 'dashboard', name: 'Dashboard', dashboard: { rows: [{ widgets: [{ viewId: 'v2' }, { viewId: 'v3' }] }] } },
        { type: 'table', name: 'Table' },
        { type: 'chart', name: 'Chart', groupBy: 'p-stage' },
      )));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-board-full', title: 'Board: twelve groups, a pinned group, load more, card properties', group: 'Block states', source: [`${DB}/database-board-view.ts`, `${DB}/index.ts`],
    open: async (page) => {
      await mount(page, rich({ type: 'board', name: 'Board', groupBy: 'p-stage', loadLimit: 10, pinnedGroups: [{ id: 'o-5' }], visibleProperties: ['p-amount', 'p-file', 'p-go', 'p-done'] }));
      await page.locator('[data-blok-database-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-board-lanes', title: 'Board with sub-group lanes', group: 'Block states', source: [`${DB}/database-board-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'board', name: 'Board', groupBy: 'p-stage', subGroupBy: 'p-done' })));
      await page.locator('[data-blok-database-board-lane-header]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-grouped', title: 'Grouped table: a row hovered, a cell picked, calculations', group: 'Block states', source: [`${DB}/database-table-view.ts`, `${DB}/database-table-grid.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table', groupBy: 'p-stage', groupSettings: { hideEmptyGroups: true }, visibleProperties: ['p-amount', 'p-file', 'p-go'], calculations: [{ id: 'p-amount', fn: 'sum' }] }), richRows(4), RICH));
      const row = page.locator('[data-blok-database-table-row]').first();

      await row.hover();
      await row.getByRole('gridcell').nth(1).click();
      await page.locator('[data-blok-database-table-group-header]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-locked', title: 'Locked table with an icon and a filter', group: 'Block states', source: [`${DB}/database-view-controls.ts`, `${DB}/index.ts`],
    open: async (page) => {
      const schema = RICH.map((p) => (p.type === 'title' ? { ...p, databaseLocked: true } : p));

      await mount(page, database(views({ name: 'Table', filters: [{ id: 'f1', propertyId: 'p-stage', operator: 'is', value: ['o-0'] }] }), richRows(3), schema, { emoji: '🚀' }));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-no-match', title: 'Table whose filter matches nothing', group: 'Block states', source: [`${DB}/database-table-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table', filters: [{ id: 'f1', propertyId: 'p-title', operator: 'contains', value: 'zzz' }] })));
      await page.locator('[data-blok-database-table-edit-filters]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-search', title: 'Table searched for a word no row has', group: 'Block states', source: [`${DB}/database-view-controls.ts`, `${DB}/database-tab-bar.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' }, { type: 'board', name: 'Board', groupBy: 'p-stage' })));
      await page.getByTestId('database-toolbar-search').click();
      await page.keyboard.type('zzz');
      await page.locator('[data-blok-database-table-clear-search]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-subitems', title: 'Table with sub-items', group: 'Block states', source: [`${DB}/database-table-view.ts`],
    open: async (page) => {
      const schema = [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-parent', name: 'Parent item', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db-1', limit: 1, twoWay: true, syncedPropertyId: 'p-subs', role: 'parentItem' } },
        { id: 'p-subs', name: 'Sub-items', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db-1', twoWay: true, syncedPropertyId: 'p-parent', role: 'subItems' } },
      ];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'Launch', 'p-subs': [{ id: 'r2' }] }, { 'p-title': 'Write copy', 'p-parent': [{ id: 'r1' }] }], schema));
      await page.locator('[data-blok-database-subitem-toggle]').first().click();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-tabs-many', title: 'Many views: the tab bar folds to "More"', group: 'Block states', source: [`${DB}/database-tab-bar.ts`],
    open: async (page) => {
      await mount(page, database(views(...['Table', 'Roadmap', 'Backlog', 'This week', 'Done', 'Archive', 'Ideas', 'Bugs'].map((name) => ({ name })))));
      await page.locator('[data-blok-database-tab-more]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-list-full', title: 'List: direct title edit, image files, groups, load more', group: 'Block states', source: [`${DB}/database-list-view.ts`],
    open: async (page) => {
      await mount(page, rich({ type: 'list', name: 'List', directTitleEdit: true, loadLimit: 10, visibleProperties: ['p-file', 'p-amount'] }));
      await page.locator('[data-blok-database-list-row]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-list-grouped', title: 'Grouped list', group: 'Block states', source: [`${DB}/database-list-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'list', name: 'List', groupBy: 'p-stage' })));
      await page.locator('[data-blok-database-list-group-header]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-gallery-more', title: 'Gallery with load more', group: 'Block states', source: [`${DB}/database-gallery-view.ts`],
    open: async (page) => {
      await mount(page, rich({ type: 'gallery', name: 'Gallery', loadLimit: 10, visibleProperties: ['p-file', 'p-go'] }));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-feed-full', title: 'Feed with an image, a long body and load more', group: 'Block states', source: [`${DB}/database-feed-view.ts`],
    open: async (page) => {
      const rows = richRows(12).map((r) => ({ ...r, 'p-file': FILE }));

      await mount(page, database(views({ type: 'feed', name: 'Feed', loadLimit: 10, cardPreview: 'property:p-file' }), rows, RICH));
      await page.locator('[data-blok-database-feed-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-feed-empty', title: 'Empty feed', group: 'Block states', source: [`${DB}/database-feed-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'feed', name: 'Feed' }), []));

      return blockOf(page);
    },
  },
  {
    id: 'db-st-map-full', title: 'Map view with a map renderer', group: 'Block states', source: [`${DB}/database-map-view.ts`],
    open: async (page) => {
      await mount(page, rich({ type: 'map', name: 'Map', mapBy: 'p-where' }), {}, MAP);
      await page.locator('[data-blok-database-map-canvas]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-page-side', title: 'Row page in side peek: cover, icon, pins, details, comments', group: 'Database panels', source: [`${DB}/database-card-drawer.ts`, `${DB}/database-comments-panel.ts`],
    open: (page) => openPage(page, 'side'),
  },
  {
    id: 'db-st-page-center', title: 'Row page in center peek: cover, icon, pins, details, comments', group: 'Dialogs', source: [`${DB}/database-card-drawer.ts`],
    open: (page) => openPage(page, 'center'),
  },
  {
    id: 'db-st-page-full', title: 'Row page full page: cover, icon, pins, details, comments', group: 'Database panels', source: [`${DB}/database-card-drawer.ts`],
    open: (page) => openPage(page, 'full'),
  },
  {
    id: 'db-st-page-template', title: 'Editing a repeating template', group: 'Dialogs', source: [`${DB}/database-card-drawer.ts`, `${DB}/database-template-menu.ts`],
    open: async (page) => {
      const [db, r1] = database(views({ name: 'Table' }), [{ 'p-title': 'Alpha' }, { 'p-title': 'Standup' }]);
      const tpl = { id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', properties: { 'p-title': 'Standup' }, template: true, repeat: { frequency: 'weekly', start: '2026-10-05T07:30:00.000Z', timeZone: 'Europe/Berlin' } } };

      await mount(page, [{ ...db, content: ['r1', 'tpl'] }, r1, tpl]);
      await page.getByTestId('database-toolbar-new-menu').click();
      await page.getByRole('menuitem', { name: 'Standup' }).getByTestId('popover-item-more').click();
      await page.locator('[data-blok-item-name="template-tpl-edit"]').click();
      await page.locator('[data-blok-database-template-banner]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-database-drawer]');
    },
  },
  {
    id: 'db-st-page-pick-template', title: 'Empty row page: pick a template', group: 'Database panels', source: ['src/tools/database-row/index.ts'],
    open: async (page) => {
      const [db, r1] = database(views({ name: 'Table' }), [{ 'p-title': 'Alpha' }, { 'p-title': 'Standup' }]);
      const tpl = { id: 'tpl', type: 'database-row', parent: 'db-1', ...META, data: { position: 'a1', properties: { 'p-title': 'Standup' }, template: true } };

      await mount(page, [{ ...db, content: ['r1', 'tpl'] }, r1, tpl]);
      const drawer = await openPeek(page);

      await page.locator('[data-blok-database-row-pick]').first().waitFor();

      return drawer;
    },
  },
  {
    id: 'db-st-layout-builder', title: 'Customize layout dialog', group: 'Dialogs', source: [`${DB}/page-layout-builder.ts`],
    open: async (page) => {
      await mount(page, pageDb('side'));
      const peek = await openPeek(page);

      await peek.hover();
      await peek.getByRole('button', { name: 'Customize layout' }).click();
      const dialog = page.getByRole('dialog', { name: 'Customize page layout' });

      await dialog.waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-filter-relative', title: 'Date filter "is relative to today"', group: 'Database panels', source: [`${DB}/database-filter-chip.ts`],
    open: (page) => filterOn(page, 'p-due', 'relative_to_today', null),
  },
  {
    id: 'db-st-filter-between', title: 'Date filter "is between"', group: 'Database panels', source: [`${DB}/database-filter-chip.ts`],
    open: (page) => filterOn(page, 'p-due', 'is_between', '2026-12-01/2026-12-09'),
  },
  {
    id: 'db-st-filter-date', title: 'Date filter with a typed day that is not a date', group: 'Database panels', source: [`${DB}/database-filter-chip.ts`],
    open: async (page) => {
      const card = await filterOn(page, 'p-due', 'equals', '2026-12-09');
      const input = card.locator('[data-blok-database-chip-date-input]').first();

      await input.fill('not a day');
      await input.press('Enter');
      await page.locator('[data-blok-database-chip-date-error]').waitFor();

      return card;
    },
  },
  {
    id: 'db-st-filter-date-error', title: 'Date filter → "not a date" note', group: 'Floating cards and toolbars', source: [`${DB}/database-filter-chip.ts`],
    open: async (page) => {
      const card = await filterOn(page, 'p-due', 'equals', '2026-12-09');
      const input = card.locator('[data-blok-database-chip-date-input]').first();

      await input.fill('not a day');
      await input.press('Enter');
      const note = page.locator('[data-blok-database-chip-date-error]');

      await note.waitFor();
      await settleMenu(page);

      return note;
    },
  },
  {
    id: 'db-st-filter-group', title: 'Advanced filter with a nested group', group: 'Database panels', source: [`${DB}/database-view-settings-panel.ts`],
    open: async (page) => {
      const tree = { id: 'root', conjunction: 'and', filterRules: [{ id: 'f1', ...RULE }, { id: 'g1', conjunction: 'or', filterRules: [{ id: 'f2', ...RULE }, { id: 'f3', ...RULE }] }] };

      await mount(page, database(views({ name: 'Table', filterTree: tree })));
      await page.getByTestId('database-advanced-pill').click();

      return cardWith(page, 'database-advanced-filter');
    },
  },
  {
    id: 'db-st-filter-personal', title: 'A filter added on a locked view: Reset and Save', group: 'Block states', source: [`${DB}/database-view-controls.ts`],
    open: async (page) => {
      const schema = RICH.map((p) => (p.type === 'title' ? { ...p, databaseLocked: true } : p));

      await mount(page, database(views({ name: 'Table' }), richRows(3), schema));
      await page.getByTestId('database-toolbar-filter').click();
      await page.locator('[data-blok-database-panel-row]').filter({ hasText: 'Amount' }).first().click();
      await page.keyboard.press('Escape');
      await page.locator('[data-blok-database-filter-actions]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-color-rules', title: 'View settings → Conditional color with a number rule', group: 'Database panels', source: [`${DB}/database-view-settings-panel.ts`],
    open: (page) => settingsAt(page, database(views({ name: 'Table', colorRules: [{ id: 'c1', propertyId: 'p-amount', operator: 'equals', value: 3, color: 'red' }] })), ['database-settings-color']),
  },
  {
    id: 'db-st-color-swatches', title: 'Conditional color → Page background swatches', group: 'Database panels', source: [`${DB}/database-view-settings-panel.ts`],
    open: async (page) => {
      await settingsAt(page, database(views({ name: 'Table', colorRules: [{ id: 'c1', propertyId: 'p-amount', operator: 'equals', value: 3, color: 'red' }] })), ['database-settings-color']);
      await page.getByTestId('database-color-background-c1').click();

      return cardWith(page, 'database-color-pick-red');
    },
  },
  {
    id: 'db-st-card-layout', title: 'Board view settings → Layout → card layout', group: 'Database panels', source: [`${DB}/database-view-settings-panel.ts`],
    open: (page) => settingsAt(page, database(views({ type: 'board', name: 'Board', groupBy: 'p-stage' })), ['database-settings-layout']),
  },
  {
    id: 'db-st-csv-file', title: 'CSV import with a file chosen, before mapping', group: 'Dialogs', source: [`${DB}/database-csv-import-dialog.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })), { helpLinks: { imports: 'https://example.com/imports' } });
      await page.getByTestId('database-toolbar-settings').click();
      await page.getByTestId('database-settings-more').click();
      await page.getByTestId('database-settings-csv-import').click();
      const dialog = page.getByRole('dialog');

      await dialog.locator('[data-blok-database-csv-input]').setInputFiles({ name: 'tasks.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
      await dialog.locator('[data-blok-database-csv-file]').waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-csv-merge', title: 'Merge with CSV', group: 'Dialogs', source: [`${DB}/database-csv-import-dialog.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })));
      await page.getByTestId('database-toolbar-settings').click();
      await page.getByTestId('database-settings-more').click();
      await page.getByTestId('database-settings-csv-merge').click();
      const dialog = page.getByRole('dialog');

      await dialog.getByTestId('database-csv-location').waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-csv-pills', title: 'CSV import mapped, a column made a select', group: 'Dialogs', source: [`${DB}/database-csv-import-dialog.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })));
      await page.getByTestId('database-toolbar-settings').click();
      await page.getByTestId('database-settings-more').click();
      await page.getByTestId('database-settings-csv-import').click();
      const dialog = page.getByRole('dialog');

      await dialog.locator('[data-blok-database-csv-input]').setInputFiles({ name: 'tasks.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
      await dialog.getByTestId('database-csv-map').click();
      await dialog.getByTestId('database-csv-type').nth(5).click();
      await page.locator('[data-blok-item-name="database-csv-type-new"]').click();
      await page.locator('[data-blok-item-name="database-csv-type-new-select"]').click();
      await dialog.locator('[data-blok-database-csv-pill]').first().waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-group-modal', title: 'Board → a pinned group opened', group: 'Dialogs', source: [`${DB}/database-pinned-group-modal.ts`],
    open: async (page) => {
      await mount(page, rich({ type: 'board', name: 'Board', groupBy: 'p-stage', pinnedGroups: [{ id: 'o-0' }] }));
      await page.locator('[data-blok-database-pinned-group-open]').first().click();
      const panel = page.locator('[data-blok-database-group-modal-panel]');

      await panel.waitFor();
      await settleMenu(page);

      return panel;
    },
  },
  {
    id: 'db-st-confirm-choice', title: 'Delete the last view → choose what goes', group: 'Dialogs', source: [`${DB}/database-confirm-dialog.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })));
      await page.locator('[data-blok-database-add-view]').first().click({ force: true });
      await page.locator('[data-blok-database-view-new-source]').click();
      await page.getByTestId('database-new-source-empty').click();
      await page.getByTestId('database-new-source-panel').waitFor({ state: 'hidden' });
      await page.locator('[data-blok-database-tab][data-active]').click();
      await page.locator('[data-blok-item-name="database-view-delete"]').click();
      const dialog = page.locator('[data-blok-database-confirm-dialog]');

      await page.locator('[data-blok-database-confirm-choice]').first().waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-dependencies', title: 'Timeline → first link → Dependencies', group: 'Dialogs', source: ['src/tools/database/database-dependencies-dialog.ts', 'src/tools/database/database-confirm-dialog.ts'],
    open: async (page) => {
      const day = new Date().toISOString().slice(0, 10);

      await mount(page, database(views({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' }), [{ 'p-title': 'Alpha', 'p-due': day }, { 'p-title': 'Bravo', 'p-due': day }], RICH));
      const bars = page.locator('[data-blok-database-timeline-bar]');

      await bars.nth(0).hover();
      const from = await bars.nth(0).locator('[data-blok-database-timeline-link-handle]').boundingBox();
      const to = await bars.nth(1).boundingBox();

      if (from === null || to === null) throw new Error('no layout');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
      await page.mouse.up();
      const dialog = page.locator('[data-blok-database-confirm-dialog]');

      await dialog.waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-form-preview', title: 'Form → Preview', group: 'Dialogs', source: [`${DB}/index.ts`, `${DB}/database-form-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'form', name: 'Form' })), {}, FORMS);
      await page.getByTestId('database-toolbar-preview-form').click();
      const surface = page.getByTestId('database-form-preview');

      await surface.waitFor();
      await settleMenu(page);

      return surface;
    },
  },
  {
    id: 'db-st-autofill-types', title: 'Add property with AI: the autofill rows', group: 'Database menus', source: [`${DB}/database-property-type-popover.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })), {}, AI);
      await page.getByRole('button', { name: 'Add property' }).click();
      await page.locator('[data-blok-database-property-autofill-option]').first().waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-database-property-type-popover]').last();
    },
  },
  {
    id: 'db-st-autofill-setup', title: 'AI autofill setup', group: 'Dialogs', source: [`${DB}/database-autofill-setup.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' })), {}, AI);
      await page.getByRole('button', { name: 'Add property' }).click();
      await page.locator('[data-blok-database-property-autofill-option="summary"]').click();
      const setup = page.locator('[data-blok-database-autofill-setup]');

      await setup.waitFor();
      await settleMenu(page);

      return setup;
    },
  },
  {
    id: 'db-st-docked-settings', title: 'Full-page database → View settings docked under the toolbar', group: 'Database panels', source: [`${DB}/cells/cell-popover.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table' }), undefined, undefined, { fullPage: true, title: '' }));
      await page.getByTestId('database-toolbar-settings').first().click();
      const card = page.locator('[data-blok-popover-custom-class~="blok-database-docked-page"]').locator('[data-blok-popover-container]').first();

      await card.waitFor();
      await settleMenu(page);

      return card;
    },
  },
  {
    id: 'db-st-select-create', title: 'Multi-select cell editor: chips and "Create"', group: 'Database panels', source: [`${DB}/cells/select-editor.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-tags', name: 'Tags', type: 'multiSelect', position: 'a1', config: { options: MANY.slice(0, 3) } }];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'Alpha', 'p-tags': ['o-0', 'o-1'] }], schema));
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-tags"]').click();
      await page.locator('[data-blok-database-select-editor]').waitFor();
      await page.keyboard.type('Brand new');
      await page.locator('[data-blok-database-select-create]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-select-editor]):visible').last();
    },
  },
  {
    id: 'db-st-status-options', title: 'Edit property → Status options with an empty group', group: 'Database panels', source: [`${DB}/cells/options-editor.ts`],
    open: async (page) => {
      await mount(page, database([view()]));
      await page.getByRole('columnheader', { name: 'Status' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.locator('[data-blok-database-options-add-row]').first().waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-options-add-row]):visible').last();
    },
  },
  {
    id: 'db-st-files-panel', title: 'Files cell → upload and link panel', group: 'Database panels', source: [`${DB}/cells/files-editor.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table', visibleProperties: ['p-file'] }), richRows(3), RICH));
      await page.locator('[data-blok-database-table-row][data-row-id="r3"] [role="gridcell"][data-property-id="p-file"]').click();
      const panel = page.locator('[data-blok-database-files-panel]').last();

      await panel.waitFor();
      await settleMenu(page);

      return panel;
    },
  },
  {
    id: 'db-st-formula-editor', title: 'Edit formula', group: 'Database panels', source: [`${DB}/database-formula-editor.ts`],
    open: async (page) => {
      await mount(page, database([view()]));
      await page.getByRole('columnheader', { name: 'Double' }).click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.getByRole('menuitem', { name: 'Edit formula' }).click();
      const editor = page.locator('[data-blok-database-formula-editor]');

      await editor.waitFor();
      await editor.locator('[data-blok-field]').first().click();
      await page.keyboard.type(' + 1');
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-formula-editor]):visible').last();
    },
  },
  {
    id: 'db-st-linked-picker', title: '/linked: the block before a source is picked', group: 'Block states', source: [`${DB}/index.ts`],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }, ...database(views({ name: 'Table' }))]);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/linked');
      await page.keyboard.press('Enter');
      const block = page.locator('[data-blok-element-content]:has([data-blok-database-source-picker])');

      await block.waitFor();
      await page.keyboard.press('Escape');
      await settleMenu(page);

      return block;
    },
  },
  {
    id: 'db-st-source-missing', title: 'Linked view whose source is gone', group: 'Block states', source: [`${DB}/index.ts`],
    open: async (page) => {
      await mount(page, [{
        id: 'lv', type: 'database',
        data: { title: '', source: { databaseId: 'gone' }, schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }], views: [view({ id: 'lvv', name: 'Table' })], activeViewId: 'lvv' },
      }]);
      await page.locator('[data-blok-database-source-missing]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-new-database-ai', title: '/database with AI: the prompt box', group: 'Database panels', source: [`${DB}/database-new-source-panel.ts`],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }], {}, "() => ({ ai: { setupDatabase: () => new Promise(() => undefined) } })");
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/database');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="database"]:visible').click();

      return cardWith(page, 'database-new-database-panel');
    },
  },
  {
    id: 'db-st-starter-customize', title: '/database → Tasks Tracker → Customize', group: 'Dialogs', source: [`${DB}/database-starter-modal.ts`],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }]);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/database');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="database"]:visible').click();
      await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'Tasks Tracker' }).click();
      const dialog = page.getByRole('dialog', { name: 'Customize Tasks Tracker' });

      await dialog.waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-table-comments', title: 'Table with a commented cell, a load limit and group counts', group: 'Block states', source: [`${DB}/database-table-view.ts`, `${DB}/database-comment-badge.ts`],
    open: async (page) => {
      const [db, ...rows] = database(views({ name: 'Table', loadLimit: 10, groupBy: 'p-done', hideGroupAggregation: false, calculations: [{ id: 'p-amount', fn: 'sum' }] }), richRows(14), RICH);

      await mount(page, [{ ...db, content: [...(db.content as string[]), 'c1'] }, ...rows, COMMENT('c1', 'r1', { propertyId: 'p-title' })]);
      await page.locator('[data-blok-database-table-row]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-calendar-range', title: 'Calendar: a range across weeks, a picked event, file chips', group: 'Block states', source: [`${DB}/database-calendar-view.ts`],
    open: async (page) => {
      const rows = [{ 'p-title': 'Trip', 'p-due': '2026-12-05/2026-12-09', 'p-file': FILE }, { 'p-title': 'Call', 'p-due': '2026-12-15' }];

      await mount(page, database(views({ type: 'calendar', name: 'Calendar', calendarBy: 'p-due', visibleProperties: ['p-file'] }), rows, RICH));
      await page.locator('[data-blok-database-calendar-event]').last().click({ modifiers: ['Shift'] });

      return blockOf(page);
    },
  },
  {
    id: 'db-st-gallery-cover', title: 'Gallery cards showing page covers', group: 'Block states', source: [`${DB}/database-gallery-view.ts`, `${DB}/database-card-preview.ts`],
    open: async (page) => {
      const [db, ...rows] = database(views({ type: 'gallery', name: 'Gallery', cardPreview: 'cover' }), richRows(2), RICH);

      await mount(page, [db, ...rows.map((r) => ({ ...r, data: { ...(r.data as Record<string, unknown>), cover: IMAGE } }))]);

      return blockOf(page);
    },
  },
  {
    id: 'db-st-feed-comments', title: 'Feed with comments and a long body', group: 'Block states', source: [`${DB}/database-feed-view.ts`, `${DB}/database-comments.ts`],
    open: async (page) => {
      const [db, r1, r2] = database(views({ type: 'feed', name: 'Feed' }), [{ 'p-title': 'Alpha' }, { 'p-title': 'Beta' }]);
      const body = Array.from({ length: 30 }, (_, i) => ({ id: `b${i}`, type: 'paragraph', parent: 'r1', data: { text: `Line ${i + 1} of a long body that runs past the preview.` } }));

      await mount(page, [
        { ...db, content: [...(db.content as string[]), 'c1'] },
        { ...r1, content: [...body.map((b) => b.id), 'img'] },
        r2,
        ...body,
        { id: 'img', type: 'image', parent: 'r1', data: { url: IMAGE } },
        COMMENT('c1', 'r1'),
      ]);
      await page.locator('[data-blok-database-feed-see-more]').first().waitFor();
      await page.locator('[data-blok-database-feed-card]').first().hover();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-layout-tabbed', title: 'Customize layout of a tabbed page', group: 'Dialogs', source: [`${DB}/page-layout-builder.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0', pageLayoutStructure: 'tabbed', pageLayoutTabsId: 'lt', pageLayoutSections: [{ id: 's1', name: 'Planning' }], pageLayoutPlacements: [{ id: 'p-due', place: 'section', sectionId: 's1' }] }, { id: 'p-due', name: 'Due', type: 'text', position: 'a1' }];

      await mount(page, [
        { id: 'db-1', type: 'database', data: { schema, views: [view({ name: 'Table' })], activeViewId: 'v1' }, content: ['r1', 'lt'] },
        { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-due': 'Friday' } } },
        { id: 'lt', type: 'tabs', parent: 'db-1', data: {}, content: ['tc', 'tv'] },
        { id: 'tc', type: 'tab', parent: 'lt', data: { title: '' } },
        { id: 'tv', type: 'tab', parent: 'lt', data: { title: 'Roadmap' } },
      ]);
      const peek = await openPeek(page);

      await peek.hover();
      await peek.getByRole('button', { name: 'Customize layout' }).click();
      const dialog = page.getByRole('dialog', { name: 'Customize page layout' });

      await dialog.waitFor();
      await settleMenu(page);

      return dialog;
    },
  },
  {
    id: 'db-st-form-builder-full', title: 'Form builder: an icon, a dropdown question and a new question slot', group: 'Block states', source: [`${DB}/database-form-view.ts`],
    open: async (page) => {
      const props = [{ id: 'p-title', visible: true }, { id: 'p-stage', visible: true, showOptionsAs: 'dropdown' }, { id: 'p-done', visible: true }];

      await mount(page, database(views({ type: 'form', name: 'Form', properties: props, form: { title: 'Tell us', icon: { type: 'emoji', value: '📝' } } })), {}, FORMS);
      const add = page.locator('[data-blok-database-form-insert-box]').first();

      await add.click({ force: true });
      await page.locator('[data-blok-database-form-slot]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-date-help', title: 'Date cell picker with the reminders help link', group: 'Database panels', source: [`${DB}/cells/date-editor.ts`],
    open: async (page) => {
      await mount(page, database([view()]), { helpLinks: { reminders: 'https://example.com/reminders' } });
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-due"]').click();
      await page.locator('[data-blok-database-date-help]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-date-help]):visible').last();
    },
  },
  {
    id: 'db-st-place-editor', title: 'Place cell editor with a map', group: 'Database panels', source: [`${DB}/cells/place-editor.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table', visibleProperties: ['p-where'] }), richRows(2), RICH), {}, PLACES);
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-where"]').click();
      await page.locator('[data-blok-database-place-view]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-place-view]):visible').last();
    },
  },
  {
    id: 'db-st-place-search', title: 'Place cell editor searching', group: 'Database panels', source: [`${DB}/cells/index.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-where', name: 'Where', type: 'place', position: 'a1' }];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'Alpha' }], schema), {}, PLACES);
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-where"]').click();
      await page.keyboard.type('Louvre');
      await page.locator('[data-blok-database-place-result]').first().waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-database-place-result]):visible').last();
    },
  },
  {
    id: 'db-st-timeline-drag', title: 'Timeline: a clipped bar, and a bar mid-resize', group: 'Block states', source: [`${DB}/database-timeline-view.ts`],
    open: async (page) => {
      const rows = [{ 'p-title': 'Long', 'p-due': '2025-06-01/2026-12-05' }, { 'p-title': 'Short', 'p-due': '2026-12-03/2026-12-06' }];

      // The timeline opens on today: pin it next to the bars, or they scroll out of view as the date moves on.
      await page.clock.setFixedTime(new Date(2026, 11, 4, 12));
      await mount(page, database(views({ type: 'timeline', name: 'Timeline', timelineBy: 'p-due' }), rows, RICH));
      const bar = page.locator('[data-blok-database-timeline-bar]').last();

      await bar.hover();
      const handle = bar.locator('[data-blok-database-timeline-resize="start"]');
      const box = await handle.boundingBox();

      if (box !== null) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x - 40, box.y + box.height / 2, { steps: 4 });
      }
      await page.locator('[data-blok-database-timeline-edge-readout]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-calendar-drag', title: 'Calendar: an event mid-move', group: 'Block states', source: [`${DB}/database-calendar-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ type: 'calendar', name: 'Calendar', calendarBy: 'p-due' }), [{ 'p-title': 'Call', 'p-due': '2026-12-15' }], RICH));
      const box = await page.locator('[data-blok-database-calendar-event]').first().boundingBox();

      if (box !== null) {
        await page.mouse.move(box.x + 20, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 });
      }
      await page.locator('[data-blok-database-calendar-ghost]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-cover-reposition', title: 'Row page cover in Reposition mode', group: 'Database panels', source: [`${DB}/database-card-drawer.ts`],
    open: async (page) => {
      const drawer = await openPage(page, 'side');

      await drawer.locator('[data-blok-database-drawer-cover]').hover();
      await drawer.locator('[data-blok-database-drawer-reposition-cover]').click();
      await drawer.locator('[data-blok-database-drawer-cover-hint]').waitFor();

      return drawer;
    },
  },
  {
    id: 'db-st-gauge-menu', title: 'Row page → a number bar property → Edit property', group: 'Database menus', source: [`${DB}/database-property-menu.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-bar', name: 'Done', type: 'number', position: 'a1', number: { showAs: 'bar', color: 'green', divideBy: 100 } }];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'Alpha', 'p-bar': 40 }], schema));
      const drawer = await openPeek(page);

      await drawer.locator('[data-blok-database-drawer-prop-label][data-property-id="p-bar"]').click();
      await page.locator('[data-blok-popover-opened="true"]').getByRole('menuitem', { name: 'Edit property' }).click();
      await page.locator('[data-blok-popover-opened="true"] [data-blok-item-name="showNumber"]').waitFor();
      await settleMenu(page);

      return page.locator('[data-blok-popover-container]:has([data-blok-item-name="showNumber"]):visible').last();
    },
  },
  {
    id: 'db-st-table-more', title: 'Table past its load limit', group: 'Block states', source: [`${DB}/database-table-view.ts`],
    open: async (page) => {
      await mount(page, database(views({ name: 'Table', loadLimit: 10 }), richRows(14), RICH));
      await page.locator('[data-blok-database-table-load-limit-menu]').waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-table-autofill', title: 'Table with an AI autofill property, a filled cell hovered', group: 'Block states', source: [`${DB}/database-table-view.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-sum', name: 'Summary', type: 'text', position: 'a1', autofill: { mode: 'summary' } }];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'Alpha', 'p-sum': 'A short summary' }, { 'p-title': 'Beta' }], schema), {}, AI);
      const cell = page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-sum"]');

      await cell.hover();
      await page.locator('[data-blok-database-table-autofill]').first().waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-board-preview', title: 'Board cards showing page covers', group: 'Block states', source: [`${DB}/database-board-view.ts`, `${DB}/database-card-preview.ts`],
    open: async (page) => {
      const [db, ...rows] = database(views({ type: 'board', name: 'Board', groupBy: 'p-stage', cardPreview: 'cover' }), richRows(2), RICH);

      await mount(page, [db, ...rows.map((r) => ({ ...r, data: { ...(r.data as Record<string, unknown>), cover: IMAGE } }))]);
      await page.locator('[data-blok-database-card-preview]').first().waitFor();

      return blockOf(page);
    },
  },
  {
    id: 'db-st-place-hover-map', title: 'Place → hover card with a small map', group: 'Floating cards and toolbars', source: [`${DB}/cells/display.ts`],
    open: async (page) => {
      const schema = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-where', name: 'Where', type: 'place', position: 'a1' }];

      await mount(page, database(views({ name: 'Table' }), [{ 'p-title': 'HQ', 'p-where': { name: 'Head office', address: '10 Downing St, London', lat: 51.5, lon: -0.12 } }], schema), {}, PLACES);
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-where"]').hover();
      const card = page.locator('[data-blok-database-place-card]');

      await card.waitFor();
      await settleMenu(page);

      return card;
    },
  },
  {
    id: 'db-st-peek-side', title: 'Row page, side peek', group: 'Database panels', source: [`${DB}/database-card-drawer.ts`],
    open: async (page) => {
      await mount(page, database(views({ openPagesIn: 'side' })));

      return openPeek(page);
    },
  },
  {
    id: 'db-st-peek-center', title: 'Row page, center peek', group: 'Dialogs', source: [`${DB}/database-card-drawer.ts`],
    open: async (page) => {
      await mount(page, database(views({ openPagesIn: 'center' })));

      return openPeek(page);
    },
  },
  {
    id: 'db-st-peek-full', title: 'Row page, full page', group: 'Database panels', source: [`${DB}/database-card-drawer.ts`],
    open: async (page) => {
      await mount(page, database(views({ openPagesIn: 'full' })));

      return openPeek(page);
    },
  },
];
