import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, type ExactSnapshot } from '../helpers/undo-exactness';

/**
 * Area DB, part 2 (e2e): view, column and property gestures that need a real
 * pointer, a real dialog or a real field. Each must undo to the exact document.
 */

interface B {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const P = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type === 'table' ? 'Table' : type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], ...extra,
});

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 's', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }] } },
  { id: 'n', name: 'Qty', type: 'number', position: 'a2' },
];

const TABLE = (extra: Record<string, unknown> = {}): Record<string, unknown> => view('v', 'table', 'a0', { visibleProperties: ['t', 's', 'n'], ...extra });

const DB = (views: Array<Record<string, unknown>> = [TABLE(), view('v2', 'board', 'a1', { groupBy: 's' })], extra: Record<string, unknown> = {}): B[] => [
  { id: 'db', type: 'database', data: { title: 'Tasks', schema: structuredClone(SCHEMA), views, activeViewId: views[0].id, ...extra }, content: ['r1', 'r2'] },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', n: 2 }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', n: 5 }, position: 'a1' } },
];

const inCtx = (name: 'top' | 'tab', inner: B[]): B[] => {
  if (name === 'top') {
    return [P('c1', 'first'), ...inner, OUT];
  }
  const roots = inner.filter(block => block.parent === undefined).map(block => block.id);

  return [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', ...roots] },
    P('c1', 'first', 'box'),
    ...inner.map(block => (block.parent === undefined ? { ...block, parent: 'box' } : block)),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    OUT,
  ];
};

type Saved = { id?: string; type: string; parent?: string; data: Record<string, unknown> };
type View = Record<string, unknown> & { id: string; name: string; type: string };

const savedOf = (snap: ExactSnapshot): Saved[] => snap.saved as Saved[];
const dataOf = (snap: ExactSnapshot, id: string): Record<string, unknown> => savedOf(snap).find(block => block.id === id)?.data ?? {};
const viewsOf = (snap: ExactSnapshot, id = 'db'): View[] => (dataOf(snap, id).views ?? []) as View[];
const viewOf = (snap: ExactSnapshot, viewId: string, id = 'db'): View | undefined => viewsOf(snap, id).find(v => v.id === viewId);
const schemaOf = (snap: ExactSnapshot, id = 'db'): Array<Record<string, unknown>> => (dataOf(snap, id).schema ?? []) as Array<Record<string, unknown>>;

const tab = (page: Page, viewId: string): Locator => page.locator(`[data-blok-database-tab][data-view-id="${viewId}"]`).first();

/** Ends the open capture so the next gesture is its own step. */
const fence = async (page: Page): Promise<void> => {
  await pause(page);
  await page.evaluate(() => {
    (window.blokInstance as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
  });
};

/** Moves the mouse in steps, so pointer drags pass their thresholds. */
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(from.x + (to.x - from.x) * i / 12, from.y + (to.y - from.y) * i / 12);
  }
  await page.mouse.up();
};

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('no box');
  }

  return found;
};

/** "db" shows its own rows and a second source "src-b"; "vb" (active) is the only view of src-b. */
const SOURCES: B[] = [
  P('c1', 'first'),
  {
    id: 'db', type: 'database', content: ['r1', 'src-b'],
    data: {
      title: 'Projects',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [view('v1', 'table', 'a0', { visibleProperties: [] }), view('vb', 'table', 'a1', { dataSourceId: 'src-b', visibleProperties: [] })],
      activeViewId: 'vb',
    },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Parent row' }, position: 'a0' } },
  {
    id: 'src-b', type: 'database', parent: 'db', content: ['rb1'],
    data: { title: 'Src B', schema: [{ id: 'bt', name: 'Name', type: 'title', position: 'a0' }], views: [view('bv', 'table', 'a0', { visibleProperties: [] })], activeViewId: 'bv' },
  },
  { id: 'rb1', type: 'database-row', parent: 'src-b', data: { properties: { bt: 'B row' }, position: 'a0' } },
  OUT,
];

const addFormView = async (page: Page): Promise<void> => {
  await page.locator('[data-blok-database-add-view]').first().click();
  await page.locator('[data-blok-database-view-option="form"]').first().click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Start from scratch' })).toBeVisible();
};

test.describe('Area DB part 2 (e2e): view and property gestures undo exactly', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('DB-33 add a Form view and answer Start from scratch: two steps (top)', async ({ page }) => {
    await mountExact(page, inCtx('top', DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await addFormView(page);
      await pause(page);
      await page.getByRole('dialog').getByRole('button', { name: 'Start from scratch' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }, { steps: 2, via: 'api' });

    const form = viewsOf(after).find(v => v.type === 'form');

    expect(JSON.stringify(form?.properties)).toContain('"visible":false');
  });

  test('DB-33 Start from scratch is its own step (top)', async ({ page }) => {
    await mountExact(page, inCtx('top', DB()));
    await addFormView(page);
    await fence(page);

    const { before, after } = await expectExactUndoE2E(page, async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Start from scratch' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }, { freshLoad: false, via: 'api' });

    expect(viewsOf(after).find(v => v.type === 'form')?.properties).not.toEqual(viewsOf(before).find(v => v.type === 'form')?.properties);
  });

  for (const name of ['top', 'tab'] as const) {
    test(`DB-34 rename a view in View settings (${name})`, async ({ page }) => {
      await mountExact(page, inCtx(name, DB()));

      const { after } = await expectExactUndoE2E(page, async () => {
        await tab(page, 'v').dblclick();
        await page.getByRole('menuitem').filter({ hasText: 'Rename' }).click();
        const input = page.getByTestId('database-settings-view-name');

        await input.fill('Everything');
        await input.press('Enter');
        await page.keyboard.press('Escape');
        await expect(input).toBeHidden();
      }, { via: 'api' });

      expect(viewOf(after, 'v')?.name).toBe('Everything');
    });

    test(`DB-35 duplicate a view from the tab menu (${name})`, async ({ page }) => {
      await mountExact(page, inCtx(name, DB()));

      const { after } = await expectExactUndoE2E(page, async () => {
        await tab(page, 'v').dblclick();
        await page.getByRole('menuitem').filter({ hasText: 'Duplicate' }).click();
        await pause(page, 300);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('database-view-settings')).toHaveCount(0);
      }, { via: 'api' });

      expect(viewsOf(after).map(v => v.name)).toContain('Table (1)');
    });

    test(`DB-36 delete a view from the tab menu after the confirm (${name})`, async ({ page }) => {
      await mountExact(page, inCtx(name, DB()));

      const { after } = await expectExactUndoE2E(page, async () => {
        await tab(page, 'v').dblclick();
        await page.getByRole('menuitem').filter({ hasText: 'Delete view' }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete view' }).click();
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        await expect(page.getByRole('menuitem').filter({ hasText: 'Delete view' })).toHaveCount(0);
      }, { via: 'api' });

      expect(viewsOf(after).map(v => v.id)).toEqual(['v2']);
    });
  }

  test('DB-35 duplicate a dashboard view copies its widgets (top)', async ({ page }) => {
    const views = [
      view('dash', 'dashboard', 'a0', { name: 'Dashboard', dashboard: { rows: [{ id: 'dr1', widgets: [{ id: 'w1', viewId: 'wv', width: 12 }] }] } }),
      view('wv', 'table', 'a1', { dashboardViewId: 'dash', visibleProperties: ['t'] }),
      TABLE({ position: 'a2' }),
    ];

    await mountExact(page, inCtx('top', DB(views)));

    const { after } = await expectExactUndoE2E(page, async () => {
      await tab(page, 'dash').dblclick();
      await page.getByRole('menuitem').filter({ hasText: 'Duplicate' }).click();
      await pause(page, 300);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('database-view-settings')).toHaveCount(0);
    }, { via: 'api' });

    expect(viewsOf(after).filter(v => v.type === 'dashboard')).toHaveLength(2);
  });

  test('DB-37 Delete view and data source on the last view of a second source (top)', async ({ page }) => {
    await mountExact(page, SOURCES);

    const { after } = await expectExactUndoE2E(page, async () => {
      await tab(page, 'vb').dblclick();
      await page.getByRole('menuitem').filter({ hasText: 'Delete view' }).click();
      const dialog = page.getByRole('alertdialog');

      await dialog.getByRole('radio').filter({ hasText: 'Delete view and data source' }).click();
      await dialog.getByRole('button', { name: 'Delete view' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    }, { via: 'api' });

    expect(savedOf(after).some(block => block.id === 'src-b')).toBe(false);
    expect(viewsOf(after).map(v => v.id)).toEqual(['v1']);
  });

  for (const name of ['top', 'tab'] as const) {
    test(`DB-44 drag a table column before another (${name})`, async ({ page }) => {
      await mountExact(page, inCtx(name, DB()));
      const from = await box(page.locator('[data-blok-database-table-column-header][data-property-id="n"]').first());
      const to = await box(page.locator('[data-blok-database-table-column-header][data-property-id="s"]').first());

      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + 6, y: to.y + to.height / 2 });
      }, { via: 'api' });

      const order = ((viewOf(after, 'v')?.properties ?? []) as Array<{ id: string }>).map(p => p.id);

      expect(order.indexOf('n')).toBeLessThan(order.indexOf('s'));
    });
  }

  test('DB-45 resize a table column (top)', async ({ page }) => {
    await mountExact(page, inCtx('top', DB()));
    const header = page.locator('[data-blok-database-table-column-header][data-property-id="n"]').first();

    const { after } = await expectExactUndoE2E(page, async () => {
      await header.scrollIntoViewIfNeeded();
      await header.hover();
      const handle = header.locator('[data-blok-database-table-resize]');

      await expect(handle).toBeVisible();
      const grip = await box(handle);

      await drag(page, { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }, { x: grip.x + grip.width / 2 + 80, y: grip.y + grip.height / 2 });
    }, { via: 'api' });

    expect(JSON.stringify(viewOf(after, 'v')?.properties)).toContain('"width"');
  });

  test('DB-61 add a property from the row page (database-row-page)', async ({ page }) => {
    await mountExact(page, inCtx('top', DB([TABLE({ openPagesIn: 'side' }), view('v2', 'board', 'a1', { groupBy: 's' })])));
    const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]').first();

    await row.hover();
    await row.locator('[data-blok-database-table-open]').click();
    const peek = page.locator('[data-blok-database-drawer]');

    await expect(peek).toHaveCSS('transform', 'none');
    await fence(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await peek.locator('[data-blok-database-drawer-add-prop]').click();
      const menu = page.locator('[data-blok-database-property-type-popover]');

      await menu.getByText('Text', { exact: true }).first().click();
      await pause(page, 300);
      await page.keyboard.press('Escape');
    }, { via: 'api', freshLoad: false });

    expect(schemaOf(after).map(p => p.type)).toContain('text');
  });

  const renameIn = async (page: Page): Promise<void> => {
    const input = page.locator('[data-blok-database-property-menu-name-input]').first();

    await expect(input).toBeVisible();
    await input.fill('Count');
    await input.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-database-property-menu-name-input]')).toHaveCount(0);
  };

  for (const name of ['top', 'tab'] as const) {
    test(`DB-63 rename a property in the header menu name field (${name})`, async ({ page }) => {
      await mountExact(page, inCtx(name, DB()));

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-database-table-column-header][data-property-id="n"] [data-blok-database-table-column-button]').first().click();
        await renameIn(page);
      }, { via: 'api' });

      expect(schemaOf(after).find(p => p.id === 'n')?.name).toBe('Count');
    });
  }
});
