import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { expectExactUndoE2E, pause, snapshotExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "DB-132 host createRow for a due repeating template (top)",
]);
/**
 * Area DB, part 5, real gestures: timeline and calendar drags, the row page
 * layout builder, the page title, icon and cover, and the Chromium repros of
 * the jsdom reds in test/unit/undo-audit/exact-db-5.test.ts.
 */

type Block = OutputData['blocks'][number];

declare global {
  interface Window {
    BlokDatabase: unknown;
    __offers?: Array<{ createRow: () => string | null }>;
  }
}

interface MountOptions {
  /** Page fields and options beside the blocks. */
  data?: Record<string, unknown>;
  config?: Record<string, unknown>;
  /** Wire templates.onRepeatDue to window.__offers (functions do not survive serialization). */
  repeatHost?: boolean;
}

/** Like mountExact, but with page fields and a function-valued database config. */
const mount = async (page: Page, blocks: Block[], options: MountOptions = {}): Promise<void> => {
  await page.evaluate(async ({ list, data, config, repeatHost }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    window.__offers = [];
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:1100px;margin:40px auto 0';
    document.body.appendChild(holder);
    const tools = repeatHost
      ? { database: { class: window.BlokDatabase, config: { templates: { onRepeatDue: (offer: { createRow: () => string | null }) => window.__offers?.push(offer) } } } }
      : {};
    const blok = new window.Blok({ holder: 'blok', ...config, tools, data: { ...data, blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, data: options.data ?? {}, config: options.config ?? {}, repeatHost: options.repeatHost === true });
  await pause(page);
};

const canUndo = (page: Page): Promise<boolean> => page.evaluate(() => window.blokInstance?.history.canUndo() ?? false);

const savedBlock = (snap: { saved: unknown }, id: string): Record<string, unknown> => {
  const found = (snap.saved as Block[]).find((block) => block.id === id);

  if (found === undefined) throw new Error(`no saved block ${id}`);

  return found.data;
};

const propsOf = (snap: { saved: unknown }, id: string): Record<string, unknown> => savedBlock(snap, id).properties as Record<string, unknown>;

const view = (id: string, type: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ id, name: 'View', type, position: 'a0', sorts: [], filters: [], visibleProperties: [], ...extra });

const row = (id: string, position: string, properties: Record<string, unknown>, extra: Record<string, unknown> = {}): Block =>
  ({ id, type: 'database-row', parent: 'db', data: { position, properties, ...extra } });

const OUT: Block = { id: 'out', type: 'paragraph', data: { text: 'outside' } };

const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();

  if (box === null) throw new Error('no box');

  return box;
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-10-09T12:00:00'));
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

// ─── Chromium repros of the jsdom reds ───

test('DB-132 host createRow for a due repeating template (top)', async ({ page }) => {
  await mount(page, [
    {
      id: 'db', type: 'database',
      data: { title: 'Tasks', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [view('v', 'table', { visibleProperties: ['t'] })], activeViewId: 'v' },
      content: ['r1', 'tpl'],
    },
    row('r1', 'a0', { t: 'Beta' }),
    row('tpl', 'a1', { t: 'Task' }, { template: true, repeat: { frequency: 'daily', start: '2020-01-01T09:00:00.000Z' } }),
    OUT,
  ], { repeatHost: true });
  expect(await page.evaluate(() => window.__offers?.length ?? 0), 'the due template was offered').toBeGreaterThan(0);

  const { after } = await expectExactUndoE2E(page, async () => {
    await page.evaluate(() => {
      window.__offers?.[0].createRow();
    });
  }, { via: 'api' });

  expect(savedBlock(after, 'tpl')).toHaveProperty('repeat.lastRunAt');
});

test('DB-137 toolbar New adds a row with its unique ID; undo closes its page, redo brings the same ID back (top)', async ({ page }) => {
  await mount(page, [
    {
      id: 'db', type: 'database',
      data: {
        title: 'Tasks',
        schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a1' }],
        views: [view('v', 'table', { visibleProperties: ['t', 'uid'] })],
        activeViewId: 'v',
      },
      content: ['r1', 'r2'],
    },
    row('r1', 'a0', { t: 'Beta', uid: 1 }),
    row('r2', 'a1', { t: 'Alpha', uid: 2 }),
    OUT,
  ]);
  const before = await snapshotExact(page);

  await page.getByTestId('database-toolbar-new').click();
  await pause(page);
  const after = await snapshotExact(page);
  const made = (after.saved as Block[]).find((block) => block.type === 'database-row' && block.id !== 'r1' && block.id !== 'r2');

  expect((made?.data as { properties: Record<string, unknown> }).properties.uid).toBe(3);

  // By API: New leaves the row page's title focused, where the keys stay native.
  const history = async (kind: 'undo' | 'redo'): Promise<void> => {
    await page.evaluate((k) => window.blokInstance?.history[k](), kind);
    await pause(page, 300);
  };

  await history('undo');
  expect(await snapshotExact(page), 'undo').toEqual(before);
  expect(await canUndo(page), 'undo: a phantom step remains').toBe(false);
  // The open page is screen state: redo brings the row back with its page closed
  // (database-new-row-undo-closes-page.spec.ts), so only the document is compared.
  await history('redo');
  const redone = await snapshotExact(page);

  expect(redone.saved, 'redo: saved').toEqual(after.saved);
  expect(redone.model, 'redo: model').toEqual(after.model);
  await history('undo');
  expect(await snapshotExact(page), 'undo after redo').toEqual(before);
});

// ─── Timeline and calendar ───

const DEPENDENCY_DB = (extraView: Record<string, unknown> = {}): Block[] => [
  {
    id: 'db', type: 'database',
    data: {
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0' },
        { id: 'when', name: 'When', type: 'date', position: 'a1' },
        { id: 'blocked', name: 'Blocked by', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blocking', role: 'blockedBy' }, dependency: { shift: 'maintain' } },
        { id: 'blocking', name: 'Blocking', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blocked', role: 'blocking' } },
      ],
      views: [view('v1', 'timeline', { timelineBy: 'when', ...extraView })],
      activeViewId: 'v1',
    },
    content: ['a', 'b', 'c'],
  },
  row('a', 'a0', { t: 'Design', when: '2026-10-05/2026-10-07', blocking: [{ id: 'b' }] }),
  row('b', 'a1', { t: 'Build', when: '2026-10-08/2026-10-09', blocked: [{ id: 'a' }] }),
  row('c', 'a2', { t: 'Ship', when: '2026-10-12/2026-10-13' }),
  OUT,
];

const bar = (page: Page, rowId: string): Locator => page.locator(`[data-blok-database-timeline-bar][data-row-id="${rowId}"]`);

test('DB-139 timeline: move a bar and shift the row it blocks, as one step (top)', async ({ page }) => {
  await mount(page, DEPENDENCY_DB());
  const before = await snapshotExact(page);

  const { after } = await expectExactUndoE2E(page, async () => {
    const box = await boxOf(bar(page, 'a'));

    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: box.x + box.width / 2 + 80, y: box.y + box.height / 2 });
  });

  expect(propsOf(after, 'a').when, 'the dragged bar moved').not.toBe(propsOf(before, 'a').when);
  expect(propsOf(after, 'b').when, 'the blocked row shifted').not.toBe(propsOf(before, 'b').when);
});

test('DB-141 timeline: drag from a bar\'s handle onto another bar links them (top)', async ({ page }) => {
  await mount(page, DEPENDENCY_DB({ timelineZoom: 'week' }));
  // Week zoom is 180px a day, so Ship opens past the chart's end.
  await page.locator('[data-blok-database-timeline-scroller]').evaluate((el) => el.scrollBy({ left: 360 }));
  await pause(page);

  const { after } = await expectExactUndoE2E(page, async () => {
    await bar(page, 'b').hover();
    const from = await boxOf(bar(page, 'b').locator('[data-blok-database-timeline-link-handle]'));
    const to = await boxOf(bar(page, 'c'));

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 8, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
  });

  expect(propsOf(after, 'c').blocked).toEqual([{ id: 'b' }]);
});

test('DB-140 calendar: drag an event to another day (top)', async ({ page }) => {
  await mount(page, [
    {
      id: 'db', type: 'database',
      data: { schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'due', name: 'Due', type: 'date', position: 'a1' }], views: [view('v1', 'calendar')], activeViewId: 'v1' },
      content: ['r1', 'r2'],
    },
    row('r1', 'a0', { t: 'Launch', due: '2026-10-09' }),
    row('r2', 'a1', { t: 'Trip', due: '2026-10-12/2026-10-14' }),
    OUT,
  ]);

  const { after } = await expectExactUndoE2E(page, async () => {
    const from = await boxOf(page.locator('[data-blok-database-calendar-event][data-row-id="r1"]'));
    const to = await boxOf(page.locator('[data-blok-database-calendar-day][data-day="2026-10-15"]'));

    await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height / 2 });
  });

  expect(propsOf(after, 'r1').due).toBe('2026-10-15');
});

// ─── Row page layout ───

const LAYOUT_DB: Block[] = [
  {
    id: 'db', type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-due', name: 'Due', type: 'text', position: 'a1' },
        { id: 'p-owner', name: 'Owner', type: 'text', position: 'a2' },
      ],
      views: [view('v1', 'table')],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  row('r1', 'a0', { 'p-title': 'Alpha', 'p-due': 'Friday', 'p-owner': 'Ada' }),
  row('r2', 'a1', { 'p-title': 'Bravo', 'p-due': 'Monday', 'p-owner': 'Bo' }),
  OUT,
];

const peek = (page: Page): Locator => page.locator('[data-blok-database-drawer]');
const builder = (page: Page): Locator => page.getByRole('dialog', { name: 'Customize page layout' });

/** Opens r1's page and lets the layout be born (derived, DB-143) before the gesture under test. */
const openRowWithLayout = async (page: Page): Promise<void> => {
  const tableRow = page.locator('[data-blok-database-table-row][data-row-id="r1"]');

  await tableRow.hover();
  await tableRow.locator('[data-blok-database-table-open]').click();
  await peek(page).hover();
  await peek(page).getByRole('button', { name: 'Customize layout' }).click();
  await builder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(builder(page)).toHaveCount(0);
  await pause(page);
  expect(await canUndo(page), 'opening the page and the layout builder made a step').toBe(false);
};

test('DB-142 row page layout: hide a property and Apply (database-row-page)', async ({ page }) => {
  await mount(page, LAYOUT_DB);
  await openRowWithLayout(page);

  // Undo by API: the row page keeps a field focused, where the keys stay native.
  const { before, after } = await expectExactUndoE2E(page, async () => {
    await peek(page).hover();
    await peek(page).getByRole('button', { name: 'Customize layout' }).click();
    await builder(page).locator('[data-blok-database-layout-module="group"]').getByRole('button', { name: 'Action menu for module' }).click();
    await page.getByRole('button', { name: 'Visibility of Due' }).click();
    await page.getByRole('menuitemradio', { name: 'Always hide' }).click();
    await page.keyboard.press('Escape');
    await builder(page).getByRole('button', { name: 'Apply to all pages' }).click();
    await expect(builder(page)).toHaveCount(0);
  }, { via: 'api' });

  expect(JSON.stringify(savedBlock(after, 'db').schema)).not.toBe(JSON.stringify(savedBlock(before, 'db').schema));
});

const draftViewTab = async (page: Page): Promise<void> => {
  await peek(page).hover();
  await peek(page).getByRole('button', { name: 'Customize layout' }).click();
  await builder(page).getByRole('button', { name: 'Tabbed' }).click();
  await builder(page).getByRole('tablist').hover();
  await builder(page).getByRole('button', { name: 'Add tab' }).click();
  await page.getByRole('button', { name: 'Link existing data source' }).click();
  await page.locator('[data-blok-testid="database-layout-source-db"]').click();
  await page.getByRole('textbox', { name: 'View name' }).fill('Roadmap');
  await page.getByTestId('database-layout-add-view').click();
  await expect(builder(page).getByRole('tablist').getByRole('tab', { name: 'Roadmap' })).toHaveAttribute('aria-selected', 'true');
  await pause(page);
};

test('DB-144 layout draft: a view tab made in the draft adds no step, and Cancel leaves the document as it was (database-row-page)', async ({ page }) => {
  await mount(page, LAYOUT_DB);
  await openRowWithLayout(page);
  const before = await snapshotExact(page);

  await draftViewTab(page);
  expect(await canUndo(page), 'the draft view tab made an undo step').toBe(false);
  await builder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(builder(page)).toHaveCount(0);
  await pause(page);
  const after = await snapshotExact(page);

  expect(await canUndo(page), 'Cancel made an undo step').toBe(false);
  expect(after.saved, 'Cancel: saved').toEqual(before.saved);
  expect(after.model, 'Cancel: model').toEqual(before.model);
  expect(after.dom, 'Cancel: dom').toEqual(before.dom);
});

test('DB-144 layout draft: undoing the first Apply of a made view tab leaves it a draft (database-row-page)', async ({ page }) => {
  await mount(page, LAYOUT_DB);
  await openRowWithLayout(page);
  const before = await snapshotExact(page);

  await draftViewTab(page);
  await builder(page).getByRole('button', { name: 'Apply to all pages' }).click();
  await expect(builder(page)).toHaveCount(0);
  await pause(page);
  const after = await snapshotExact(page);

  expect(JSON.stringify(savedBlock(after, 'db').schema)).toContain('tabbed');
  await page.evaluate(() => window.blokInstance?.history.undo());
  await pause(page);
  const undone = await snapshotExact(page);
  const beforeIds = new Set((before.saved as Block[]).map((block) => block.id));
  const left = (undone.saved as Block[]).filter((block) => !beforeIds.has(block.id));

  // Designed (src/tools/database/index.ts writePageLayout): undo puts the draft mark back,
  // so an undone first Apply leaves the made tabs as a draft, not a stray block.
  expect(savedBlock(undone, 'db').schema, 'undo: the layout is back').toEqual(savedBlock(before, 'db').schema);
  expect(left.length, 'the made tabs stay').toBeGreaterThan(0);
  expect(left.every((block) => (block.data as { draft?: unknown }).draft !== undefined), 'every block left is a draft').toBe(true);
  const leftIds = new Set(left.map((block) => block.id));
  const holders = undone.dom as Array<{ id: string; hidden: boolean }>;
  // Rendered boxes, not the holder's own display: the draft's holder is not display:none.
  const shown = await page.evaluate((ids) => ids.filter((id) => {
    const holder = document.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
    const box = holder?.getBoundingClientRect();

    return holder !== null && holder !== undefined && holder.checkVisibility() && box !== undefined && box.width > 0 && box.height > 0;
  }), [...leftIds].filter((id): id is string => typeof id === 'string'));

  expect(shown, 'undo: a draft left behind shows').toEqual([]);
  expect(holders.filter((holder) => !leftIds.has(holder.id)), 'undo: dom outside the draft').toEqual(before.dom);
  expect(await canUndo(page), 'undo: a phantom step remains').toBe(false);
  await page.evaluate(() => window.blokInstance?.history.redo());
  await pause(page);
  const redone = await snapshotExact(page);

  expect(redone.saved, 'redo: saved').toEqual(after.saved);
  expect(redone.model, 'redo: model').toEqual(after.model);
});

// ─── Page title, icon and cover ───

const TITLE_DOC: Block[] = [{ id: 'c1', type: 'paragraph', data: { text: 'first' } }, OUT];
const titleEl = (page: Page): Locator => page.getByTestId('page-header-title');

test('DB-145 type in the page title (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, { data: { title: 'Plans' }, config: { pageTitle: true } });

  const { after } = await expectExactUndoE2E(page, async () => {
    await titleEl(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' now');
  });

  expect((after.model as { page: Record<string, unknown> }).page.title).toBe('Plans now');
});

test('DB-148 paste into the page title (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, { data: { title: 'Plans' }, config: { pageTitle: true } });

  const { after } = await expectExactUndoE2E(page, async () => {
    await titleEl(page).click();
    await page.keyboard.press('End');
    await titleEl(page).evaluate((el) => {
      const data = new DataTransfer();

      data.setData('text/plain', ' for\nspring');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
  });

  expect((after.model as { page: Record<string, unknown> }).page.title).toBe('Plans for spring');
});

test('DB-149 Add icon (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, { data: { title: 'Plans' }, config: { pageTitle: true } });

  const { after } = await expectExactUndoE2E(page, async () => {
    await page.getByTestId('page-header').hover();
    await page.getByTestId('page-header-add-icon').click();
    await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();
    await page.keyboard.press('Escape');
    await titleEl(page).click();
  });

  expect((after.model as { page: Record<string, unknown> }).page).toHaveProperty('icon');
});

test('DB-149 change the icon from the picker (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, { data: { title: 'Plans', icon: { type: 'emoji', value: '🌿' } }, config: { pageTitle: true } });

  const { after } = await expectExactUndoE2E(page, async () => {
    await page.getByTestId('page-header-icon').click();
    await page.locator('[data-emoji-native="👉"]').first().click();
    await titleEl(page).click();
  });

  expect((after.model as { page: Record<string, unknown> }).page).toHaveProperty('icon.value', '👉');
});

test('DB-149 remove the icon from the picker (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, { data: { title: 'Plans', icon: { type: 'emoji', value: '🌿' } }, config: { pageTitle: true } });

  const { after } = await expectExactUndoE2E(page, async () => {
    await page.getByTestId('page-header-icon').click();
    await page.locator('[data-emoji-picker-remove]').click();
    await titleEl(page).click();
  });

  expect((after.model as { page: Record<string, unknown> }).page).not.toHaveProperty('icon');
});

test('DB-151 cover: Reposition, drag, Save position (top)', async ({ page }) => {
  await mount(page, TITLE_DOC, {
    data: { title: 'Plans', cover: { type: 'image', url: 'https://example.com/cover.png' } },
    config: { pageTitle: { cover: true } },
  });

  const { after } = await expectExactUndoE2E(page, async () => {
    await page.getByTestId('page-cover').hover();
    await page.getByTestId('page-cover-reposition').click();
    const strip = await boxOf(page.getByTestId('page-cover'));

    await drag(page, { x: strip.x + strip.width / 3, y: strip.y + strip.height / 2 }, { x: strip.x + strip.width / 3, y: strip.y + strip.height / 2 - 60 });
    await page.getByTestId('page-cover-save-position').click();
    await titleEl(page).click();
  });

  expect((after.model as { page: Record<string, unknown> }).page).toHaveProperty('cover.position');
});
