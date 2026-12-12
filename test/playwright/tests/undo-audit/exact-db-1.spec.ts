import type { Locator, Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "DB-3 control: exact apart from the navigation marker (top)",
  "DB-3 duplicate a database from the block menu (column)",
  "DB-3 duplicate a database from the block menu (tab)",
  "DB-3 duplicate a database from the block menu (toggle)",
  "DB-3 duplicate a database from the block menu (top)",
  "DB-30 type a held source title in the host database (top)",
  "DB-30 type a held source title, then leave it before undo (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area DB, part 1 (e2e): database gestures that need real typing, a real
 * toolbox, the block menu or a picker. Each must undo to the exact document.
 * Also the Chromium repros of the jsdom reds in exact-db-1.test.ts.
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

const table = (id: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: 'Table', type: 'table', position, filters: [], sorts: [], visibleProperties: [], ...extra,
});

const dbData = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'Tasks',
  schema: [
    { id: 't', name: 'Name', type: 'title', position: 'a0' },
    { id: 's', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }] } },
  ],
  views: [table('v', 'a0', { visibleProperties: ['t', 's'] })],
  activeViewId: 'v',
  ...extra,
});

/** db with two rows, the first holding a body paragraph. */
const DB = (id = 'db', extra: Record<string, unknown> = {}): B[] => [
  { id, type: 'database', data: dbData(extra), content: [`${id}-r1`, `${id}-r2`] },
  { id: `${id}-r1`, type: 'database-row', parent: id, data: { properties: { t: 'One', s: 'o1' }, position: 'a0' }, content: [`${id}-b1`] },
  P(`${id}-b1`, 'row body', `${id}-r1`),
  { id: `${id}-r2`, type: 'database-row', parent: id, data: { properties: { t: 'Two' }, position: 'a1' } },
];

/** A database with only its title property: a Board or Calendar view must make its own property. */
const BARE: B[] = [{
  id: 'db', type: 'database',
  data: { title: 'Bare', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [table('v', 'a0', { visibleProperties: ['t'] })], activeViewId: 'v' },
}];

/** "db" holds a second data source "src-b", shown on the active view with its title. */
const SOURCE_HOST: B[] = [
  {
    id: 'db', type: 'database', content: ['src-b'],
    data: {
      title: 'Projects',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [table('v1', 'a0'), table('vb', 'a1', { dataSourceId: 'src-b' })],
      activeViewId: 'vb',
    },
  },
  {
    id: 'src-b', type: 'database', parent: 'db',
    data: { title: 'Src B', schema: [{ id: 'bt', name: 'Name', type: 'title', position: 'a0' }], views: [table('bv', 'a0')], activeViewId: 'bv' },
  },
  OUT,
];

/** Puts c1 and `inner` (root blocks have no parent) inside the context's container `box`. */
const inCtx = (name: string, inner: B[]): B[] => {
  const roots = inner.filter(block => block.parent === undefined).map(block => block.id);
  const under = inner.map(block => (block.parent === undefined ? { ...block, parent: 'box' } : block));
  const ids = ['c1', ...roots];

  switch (name) {
    case 'top':
      return [P('c1', 'first'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ids }, P('c1', 'first', 'box'), ...under, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ids }, P('c1', 'first', 'box'), ...under, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ids },
        P('c1', 'first', 'box'),
        ...under,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ids },
        P('c1', 'first', 'box'),
        ...under,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${name}`);
  }
};

type Saved = { id?: string; type: string; parent?: string; data: Record<string, unknown> };

const savedOf = (snap: ExactSnapshot): Saved[] => snap.saved as Saved[];
const dataOf = (snap: ExactSnapshot, id: string): Record<string, unknown> => savedOf(snap).find(block => block.id === id)?.data ?? {};

/** As mountExact, with a config built in the page from `setup` (functions cannot cross evaluate). */
const mount = async (page: Page, blocks: B[], setup = '() => ({})'): Promise<void> => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, src }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    // eslint-disable-next-line no-eval -- the config factory is test source, built in the page
    const extra = ((0, eval)(`(${src})`) as (w: Window) => Record<string, unknown>)(window);
    const blok = new window.Blok({ holder: 'blok', ...extra, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
    await (blok as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  }, { list: blocks, src: setup });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

/** Hover the block until its handle shows, click it, and wait for its menu on that block. */
const openTunes = async (page: Page, id: string): Promise<void> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  for (const [fx, fy] of [[0.5, 0.02], [0.1, 0.1], [0.5, 0.5], [0.9, 0.5]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + Math.max(2, Math.min(box.height * fy, box.height - 2)));
    const handle = page.locator(HANDLE);

    if (!(await handle.isVisible())) {
      continue;
    }
    await handle.click();
    await expect(page.locator(TUNES_POPOVER)).toBeVisible();
    if (await page.locator(`[data-blok-id="${id}"][data-blok-selected="true"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  throw new Error(`could not open the block menu for ${id}`);
};

const tune = (page: Page, name: string): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="${name}"]`);

const own = (page: Page, id: string, selector: string): Locator =>
  page.locator(`[data-blok-id="${id}"] ${selector}`).first();

/** Calls a tool's own handler, as its UI does. Used only where the defect is in undo, not in reaching the handler. */
const toolCall = (page: Page, id: string, method: string, ...args: unknown[]): Promise<void> => page.evaluate(async ({ blockId, name, list }) => {
  const blok = window.blokInstance as unknown as {
    module: { blockManager: { getBlockById: (i: string) => { toolInstance: Record<string, (...a: unknown[]) => unknown> } | undefined } };
  };
  const tool = blok.module.blockManager.getBlockById(blockId)?.toolInstance;

  if (tool === undefined) {
    throw new Error(`no tool ${blockId}`);
  }
  await tool[name](...list);
}, { blockId: id, name: method, list: args });

/** A real press on the block's own title row, then the handler in the same task's wake. */
const pressThen = async (page: Page, id: string, method: string, ...args: unknown[]): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).first().dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true });
  await toolCall(page, id, method, ...args);
  await page.locator(`[data-blok-id="${id}"]`).first().dispatchEvent('pointerup', { button: 0, pointerType: 'mouse', isPrimary: true });
};

/**
 * Evidence for a harness proposal, not a replacement for expectExactUndoE2E:
 * the same undo / redo / undo checks with the keyboard-navigation marker
 * (data-blok-navigation-focused, blockSelection.ts) left out of the DOM layer.
 */
const NAV = 'data-blok-navigation-focused';
const withoutNav = (snap: ExactSnapshot): ExactSnapshot => ({
  ...snap,
  dom: (snap.dom as Array<{ attrs: Record<string, string> }>).map(holder => ({
    ...holder,
    attrs: Object.fromEntries(Object.entries(holder.attrs).filter(([name]) => name !== NAV)),
  })),
});
const exactBesidesNav = async (page: Page, gesture: () => Promise<void>): Promise<ExactSnapshot> => {
  const history = (kind: 'undo' | 'redo'): Promise<void> => page.evaluate(async (k) => {
    window.blokInstance?.history[k]();
    await new Promise(r => setTimeout(r, 300));
  }, kind);
  const before = withoutNav(await snapshotExact(page));

  await gesture();
  await pause(page);
  const after = withoutNav(await snapshotExact(page));

  await history('undo');
  expect(withoutNav(await snapshotExact(page)), 'undo').toEqual(before);
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);
  await history('redo');
  expect(withoutNav(await snapshotExact(page)), 'redo').toEqual(after);
  await history('undo');
  expect(withoutNav(await snapshotExact(page)), 'undo after redo').toEqual(before);

  return after;
};

/** Types `query` in the empty paragraph `id` and picks the toolbox row `item`. */
const fromToolbox = async (page: Page, id: string, query: string, item: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.keyboard.type(query);
  const row = page.getByTestId('toolbox-popover').locator(`[data-blok-item-name="${item}"]:visible`);

  await expect(row).toHaveCount(1);
  await row.click();
};

const closeNewDatabasePanel = async (page: Page): Promise<void> => {
  const panel = page.getByTestId('database-new-database-panel');

  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
};

test.describe('Area DB part 1 (e2e): database gestures undo exactly', () => {
  for (const name of ['top', 'toggle', 'column']) {
    test(`DB-1 insert a database from the toolbox (${name})`, async ({ page }) => {
      const blocks = inCtx(name, [P('p0', '')]);

      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        await fromToolbox(page, 'p0', '/database', 'database');
        await closeNewDatabasePanel(page);
      }, { via: 'api' });

      expect(savedOf(after).filter(block => block.type === 'database')).toHaveLength(1);
    });
  }

  for (const name of ['top', 'toggle', 'column', 'tab']) {
    test(`DB-3 duplicate a database from the block menu (${name})`, async ({ page }) => {
      await mount(page, inCtx(name, DB()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'db');
        // A database with rows gets a two-row submenu (blockSettings.ts duplicateItem).
        await tune(page, 'duplicate').click();
        await page.locator('[data-blok-item-name="duplicate-with-content"]:visible').click();
        await expect.poll(() => page.locator('[data-blok-element][data-blok-id] [data-blok-database-title]').count()).toBe(2);
      });

      expect(savedOf(after).filter(block => block.type === 'database')).toHaveLength(2);
      expect(savedOf(after).filter(block => block.type === 'database-row')).toHaveLength(4);
    });
  }

  test('DB-3 duplicate a database without its content (top)', async ({ page }) => {
    await mount(page, inCtx('top', DB()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await openTunes(page, 'db');
      await tune(page, 'duplicate').click();
      await page.locator('[data-blok-item-name="duplicate-without-content"]:visible').click();
      await expect.poll(() => page.locator('[data-blok-element][data-blok-id] [data-blok-database-title]').count()).toBe(2);
    });

    expect(savedOf(after).filter(block => block.type === 'database')).toHaveLength(2);
    expect(savedOf(after).filter(block => block.type === 'database-row')).toHaveLength(2);
  });

  test('DB-4 paste a copied database into a toggle (toggle)', async ({ page }) => {
    await mount(page, inCtx('toggle', [P('tgt', 'Target'), ...DB()]));
    const clip = await page.evaluate(() => {
      const store: Record<string, string> = {};
      const dt = new DataTransfer();
      const setData = dt.setData.bind(dt);

      dt.setData = (format: string, value: string): void => {
        store[format] = value;
        setData(format, value);
      };
      (window.blokInstance as unknown as { blocks: { copy: (e: ClipboardEvent, i: string[]) => void } }).blocks
        .copy(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: dt }), ['db']);

      return store;
    });
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="tgt"] [contenteditable="true"]').first().click();
      await page.keyboard.press('End');
      await page.evaluate((data) => {
        const dt = new DataTransfer();

        for (const [type, value] of Object.entries(data)) {
          dt.setData(type, value);
        }
        (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      }, clip);
      await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.filter(b => b.type === 'database').length)).toBe(2);
    });

    expect(savedOf(after).filter(block => block.type === 'database-row')).toHaveLength(4);
  });

  for (const name of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`DB-7 type in the database title (${name})`, async ({ page }) => {
      await mount(page, inCtx(name, DB()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'db', '[data-blok-database-title]').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' now');
      });

      expect(dataOf(after, 'db').title).toBe('Tasks now');
    });
  }

  test('DB-8 full-page database: Add description, then type in it (top)', async ({ page }) => {
    await mount(page, DB('db', { fullPage: true }), '() => ({ pageTitle: true })');
    const { after } = await expectExactUndoE2E(page, async () => {
      const action = page.locator('[data-blok-page-header-action="database-description"]');

      await action.dispatchEvent('click');
      await expect(own(page, 'db', '[data-blok-database-description]')).toBeFocused();
      await page.keyboard.type('Hello');
    });

    expect(dataOf(after, 'db').description).toBe('Hello');
  });

  for (const name of ['top', 'column', 'toggle']) {
    test(`DB-10 Edit icon: pick an emoji (${name})`, async ({ page }) => {
      await mount(page, inCtx(name, DB()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'db');
        await tune(page, 'database-edit-icon').click();
        const emoji = page.locator('[data-blok-emoji-picker] [data-emoji-native]').first();

        await expect(emoji).toBeVisible();
        await emoji.click();
        await expect(page.locator('[data-blok-emoji-picker]')).toBeHidden();
      });

      expect(typeof dataOf(after, 'db').emoji).toBe('string');
    });
  }

  test('DB-10 Edit icon: pick an emoji, undo through the API (top)', async ({ page }) => {
    await mount(page, inCtx('top', DB()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await openTunes(page, 'db');
      await tune(page, 'database-edit-icon').click();
      const emoji = page.locator('[data-blok-emoji-picker] [data-emoji-native]').first();

      await expect(emoji).toBeVisible();
      await emoji.click();
      await expect(page.locator('[data-blok-emoji-picker]')).toBeHidden();
    }, { via: 'api' });

    expect(typeof dataOf(after, 'db').emoji).toBe('string');
  });

  test('DB-3 control: exact apart from the navigation marker (top)', async ({ page }) => {
    await mount(page, inCtx('top', DB()));
    const duplicated = await exactBesidesNav(page, async () => {
      await openTunes(page, 'db');
      await tune(page, 'duplicate').click();
      await page.locator('[data-blok-item-name="duplicate-with-content"]:visible').click();
      await expect.poll(() => page.locator('[data-blok-element][data-blok-id] [data-blok-database-title]').count()).toBe(2);
    });

    expect(savedOf(duplicated).filter(block => block.type === 'database')).toHaveLength(2);
  });

  test('DB-10 control: exact apart from the navigation marker (top)', async ({ page }) => {
    await mount(page, inCtx('top', DB()));
    const iconed = await exactBesidesNav(page, async () => {
      await openTunes(page, 'db');
      await tune(page, 'database-edit-icon').click();
      await page.locator('[data-blok-emoji-picker] [data-emoji-native]').first().click();
      await expect(page.locator('[data-blok-emoji-picker]')).toBeHidden();
    });

    expect(typeof dataOf(iconed, 'db').emoji).toBe('string');
  });

  test('DB-10 Edit icon: Remove an emoji (top)', async ({ page }) => {
    await mount(page, inCtx('top', DB('db', { emoji: '🚀' })));
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await openTunes(page, 'db');
      await tune(page, 'database-edit-icon').click();
      const remove = page.locator('[data-blok-emoji-picker] [data-emoji-picker-remove]');

      await expect(remove).toBeVisible();
      await remove.click();
    });

    expect(dataOf(before, 'db').emoji).toBe('🚀');
    expect(dataOf(after, 'db')).not.toHaveProperty('emoji');
  });

  test('DB-14 starter: Tasks Tracker Customize builds schema, views and rows in one step (top)', async ({ page }) => {
    await mount(page, [P('c1', 'first'), P('p0', ''), OUT]);
    await fromToolbox(page, 'p0', '/database', 'database');
    await expect(page.getByTestId('database-new-database-panel')).toBeVisible();
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'Tasks Tracker' }).click();
      const dialog = page.getByRole('dialog', { name: 'Customize Tasks Tracker' });

      await dialog.getByRole('button', { name: 'Get started' }).click();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Improve website copy')).toBeVisible();
    }, { via: 'api', freshLoad: false });

    expect(JSON.stringify(after.saved)).toContain('Tasks Tracker');
  });

  test('DB-15 starter: Undo Task database drops only the designation (top)', async ({ page }) => {
    await mount(page, [P('c1', 'first'), P('p0', ''), OUT]);
    await fromToolbox(page, 'p0', '/database', 'database');
    await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'Tasks Tracker' }).click();
    const dialog = page.getByRole('dialog', { name: 'Customize Tasks Tracker' });

    await dialog.getByRole('button', { name: 'Get started' }).click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    await pause(page);
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await page.getByTestId('database-toolbar-settings').click();
      await page.getByTestId('database-settings-undo-starter').click();
      const confirm = page.getByRole('alertdialog', { name: 'Undo Task Database?' });

      await confirm.getByRole('button', { name: 'Remove' }).click();
      await expect(confirm).toBeHidden();
      await page.keyboard.press('Escape');
    }, { via: 'api', freshLoad: false });

    const db = (snap: ExactSnapshot): Record<string, unknown> => savedOf(snap).filter(block => block.type === 'database')[0]?.data ?? {};

    expect(db(before).starter).toBe('tasks');
    expect(db(after)).not.toHaveProperty('starter');
  });

  test('DB-17 a new timeline from the toolbox gets three sample cards in the insert step (top)', async ({ page }) => {
    await mount(page, [P('c1', 'first'), P('p0', ''), OUT]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await fromToolbox(page, 'p0', '/timeline', 'timelineView');
      await closeNewDatabasePanel(page);
    }, { via: 'api' });

    expect(savedOf(after).filter(block => block.type === 'database-row')).toHaveLength(3);
  });

  test('DB-30 type a held source title in the host database (top)', async ({ page }) => {
    await mount(page, SOURCE_HOST);
    const { after } = await expectExactUndoE2E(page, async () => {
      const title = own(page, 'db', '[data-blok-database-source-title][data-database-id="src-b"]');

      await title.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' two');
    });

    expect(dataOf(after, 'src-b').title).toBe('Src B two');
  });

  test('DB-30 type a held source title, then leave it before undo (top)', async ({ page }) => {
    await mount(page, SOURCE_HOST);
    const { after } = await expectExactUndoE2E(page, async () => {
      const title = own(page, 'db', '[data-blok-database-source-title][data-database-id="src-b"]');

      await title.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' two');
      await pause(page);
      await page.locator('[data-blok-id="out"] [contenteditable="true"]').first().click();
    }, { via: 'api' });

    expect(dataOf(after, 'src-b').title).toBe('Src B two');
  });

  for (const name of ['top', 'column', 'tab']) {
    test(`DB-31 add a List view from the tab bar (${name})`, async ({ page }) => {
      await mount(page, inCtx(name, DB()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'db', '[data-blok-database-add-view]').click();
        await page.locator('[data-blok-database-view-option="list"]').click();
        await page.keyboard.press('Escape');
      });

      expect((dataOf(after, 'db').views as Array<{ type: string }>).map(view => view.type)).toContain('list');
    });
  }

  for (const type of ['board', 'calendar']) {
    test(`DB-32 add a ${type} view that creates the property it needs (top)`, async ({ page }) => {
      await mount(page, inCtx('top', BARE));
      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'db', '[data-blok-database-add-view]').click();
        await page.locator(`[data-blok-database-view-option="${type}"]`).click();
        await page.keyboard.press('Escape');
      });
      const data = dataOf(after, 'db');

      expect((data.views as Array<{ type: string }>).map(view => view.type)).toContain(type);
      expect((data.schema as unknown[]).length).toBe(2);
    });
  }
});

test.describe('Area DB part 1 (e2e): Chromium repros of jsdom reds', () => {
  test('DB-24 linked view picker: New empty database named after the search (top)', async ({ page }) => {
    await mount(page, [P('c1', 'first'), ...DB('src'), P('p0', ''), OUT]);
    await fromToolbox(page, 'p0', '/linked', 'linkedDatabase');
    const search = page.getByPlaceholder('Add or link data source…');

    await expect(search).toBeVisible();
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await search.fill('Reading list');
      await page.getByTestId('database-linked-new-named').click();
      await expect(page.getByTestId('database-linked-new-named')).toBeHidden();
    }, { via: 'api', freshLoad: false });

    expect(JSON.stringify(after.saved)).toContain('Reading list');
  });

  test('DB-23 linked view picker: link to a database in another document (top)', async ({ page }) => {
    const setup = `(w) => ({ tools: { database: { class: w.defaultBlockTools.database.class, config: { linkedSources: {
      search: async () => [],
      resolve: async () => ({ title: 'Remote', schema: [{ id: 'rt', name: 'Name', type: 'title', position: 'a0' }], views: [{ id: 'rv', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }], rows: [{ id: 'rr1', properties: { rt: 'Far row' }, position: 'a0' }] }),
    } } } } })`;

    await mount(page, [P('c1', 'first'), P('p0', ''), OUT], setup);
    await fromToolbox(page, 'p0', '/linked', 'linkedDatabase');
    await expect(page.getByPlaceholder('Add or link data source…')).toBeVisible();
    await page.keyboard.press('Escape');
    await pause(page);
    const id = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.find(b => b.type === 'database')?.id ?? '');
    const { after } = await expectExactUndoE2E(page, async () => {
      await pressThen(page, id, 'linkToRemote', 'doc-2', { id: 'rdb', title: 'Remote', parent: 'Elsewhere', documentId: 'doc-2' });
      await expect(page.getByText('Far row')).toBeVisible();
    }, { via: 'api', freshLoad: false });

    expect(JSON.stringify(after.saved)).toMatch(/doc-2/);
  });

  for (const name of ['top', 'tab']) {
    test(`DB-25 New data source adds a child database and a view of it (${name})`, async ({ page }) => {
      await mount(page, inCtx(name, DB()));
      const { after } = await expectExactUndoE2E(page, () => pressThen(page, 'db', 'addDataSource'), { via: 'api' });

      expect(savedOf(after).filter(block => block.parent === 'db' && block.type === 'database')).toHaveLength(1);
    });
  }

  const LINKED: B[] = [
    ...DB(),
    { id: 'linked', type: 'database', data: { title: '', source: { databaseId: 'db' }, schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [table('lv', 'a0')], activeViewId: 'lv' } },
    OUT,
  ];

  test('DB-28 rename a property in a linked view writes the source (top)', async ({ page }) => {
    await mount(page, LINKED);
    const { after } = await expectExactUndoE2E(page, () => pressThen(page, 'linked', 'renameProperty', 's', 'Stage'), { via: 'api' });

    expect(JSON.stringify(dataOf(after, 'db').schema)).toContain('Stage');
  });

  test('DB-29 restoreProperty from a linked view (top)', async ({ page }) => {
    await mount(page, LINKED);
    await pressThen(page, 'linked', 'deleteProperty', 's');
    await pause(page);
    const { after } = await expectExactUndoE2E(page, () => pressThen(page, 'linked', 'restoreProperty', 's'), { via: 'api', freshLoad: false });

    expect((dataOf(after, 'db').schema as Array<{ id: string }>).map(p => p.id)).toContain('s');
  });

  test('DB-29 delete a property from a linked view (top)', async ({ page }) => {
    await mount(page, LINKED);
    const { after } = await expectExactUndoE2E(page, () => pressThen(page, 'linked', 'deleteProperty', 's'), { via: 'api' });

    expect((dataOf(after, 'db').schema as Array<{ id: string }>).map(p => p.id)).not.toContain('s');
  });
});
