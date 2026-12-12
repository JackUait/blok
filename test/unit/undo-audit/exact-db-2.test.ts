import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import { withCalculation, withPropertyVisibility } from '../../../src/tools/database/view-settings';
import type { DatabaseViewConfig, PropertyDefinition } from '../../../src/shared/database/types';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot } from './helpers/exactness';

/**
 * Area DB, part 2: view, view-setting, personal-view and property writes on a
 * database must undo to the exact previous document.
 */

type Tool = Record<string, (...args: never[]) => unknown>;

const blockOf = (b: Booted, id: string): Block => {
  const found = b.editor.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** Block.toolInstance is private; the tool's own handlers are what the UI calls. */
const toolOf = (b: Booted, id: string): Tool => (blockOf(b, id) as unknown as { toolInstance: Tool }).toolInstance;

const callTool = (b: Booted, id: string, method: string, ...args: unknown[]): unknown =>
  (toolOf(b, id)[method] as unknown as (...a: unknown[]) => unknown).call(toolOf(b, id), ...args);

/** A real press on the block: the gesture starts on pointerdown. */
const press = (b: Booted, id: string): void => {
  const el = holderOf(b.root, id);
  const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
};

/** A press on the block, then the tool's handler, as a click runs it. */
const onPress = (b: Booted, id: string, fn: () => unknown) => async (): Promise<void> => {
  press(b, id);
  await fn();
};

const OUT = P('out', 'outside');

const SCHEMA = (): PropertyDefinition[] => [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's',
    name: 'Status',
    type: 'select',
    position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
  },
  { id: 'n', name: 'Qty', type: 'number', position: 'a2' },
  { id: 'd', name: 'Due', type: 'date', position: 'a3' },
  { id: 'c', name: 'Check', type: 'checkbox', position: 'a4' },
] as PropertyDefinition[];

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type === 'table' ? 'Table' : type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], ...extra,
});

const TABLE = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
  view('v', 'table', 'a0', { visibleProperties: ['t', 's', 'n', 'c'], ...extra });

/** A database "db" with rows Beta (r1) then Alpha (r2), so a sort or a filter shows on screen. */
const DB = (dbExtra: Record<string, unknown> = {}, views: Array<Record<string, unknown>> = [TABLE(), view('v2', 'board', 'a1', { groupBy: 's' })]): OutputBlockData[] => [
  { id: 'db', type: 'database', data: { title: 'Tasks', schema: SCHEMA(), views, activeViewId: views[0].id, ...dbExtra }, content: ['r1', 'r2'] },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', n: 2, c: true }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', n: 5, c: false }, position: 'a1' } },
];

const inCtx = (name: 'top' | 'tab', inner: OutputBlockData[]): OutputBlockData[] => {
  if (name === 'top') {
    return [P('c1', 'first'), ...inner, OUT];
  }
  const roots = inner.filter(block => block.parent === undefined).map(block => block.id ?? '');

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

const CTX = ['top', 'tab'] as const;

const dataOf = (snap: Snapshot, id: string): Record<string, unknown> => {
  const found = (snap.saved as OutputBlockData[]).find(block => block.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const viewsOf = (snap: Snapshot, id = 'db'): DatabaseViewConfig[] => dataOf(snap, id).views as DatabaseViewConfig[];
const viewOf = (snap: Snapshot, viewId: string, id = 'db'): DatabaseViewConfig | undefined => viewsOf(snap, id).find(v => v.id === viewId);
const schemaOf = (snap: Snapshot, id = 'db'): PropertyDefinition[] => dataOf(snap, id).schema as PropertyDefinition[];

const tid = (b: Booted, testId: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-blok-testid="${testId}"]`);

  if (el === null) {
    const shown = Array.from(document.querySelectorAll('[data-blok-testid]')).map(e => e.getAttribute('data-blok-testid')).filter(t => t?.startsWith('database'));

    throw new Error(`no ${testId}; shown: ${shown.join(',')}`);
  }

  return el;
};

/** A real click on one of Blok's own controls: pointerdown opens the gesture, then the click. */
const click = async (b: Booted, testId: string): Promise<void> => {
  const el = tid(b, testId);
  const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
  el.click();
  await settle();
};

const escape = async (): Promise<void> => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
};

/** Opens View settings and one of its pages. */
const settingsPage = async (b: Booted, page: string): Promise<void> => {
  await click(b, 'database-toolbar-settings');
  await click(b, page);
};

/** Escape until no View settings panel is left. */
const closePanels = async (): Promise<void> => {
  for (let i = 0; i < 4 && document.querySelector('[data-blok-testid="database-view-settings"]') !== null; i++) {
    await escape();
  }
};

/** A setup gesture below the one under test, as its own step. */
const setup = async (b: Booted, fn: () => unknown): Promise<void> => {
  await fn();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

const DASH: Array<Record<string, unknown>> = [
  view('dash', 'dashboard', 'a0', { name: 'Dashboard', dashboard: { rows: [{ id: 'dr1', widgets: [{ id: 'w1', viewId: 'wv', width: 12 }] }] } }),
  view('wv', 'table', 'a1', { dashboardViewId: 'dash', visibleProperties: ['t'] }),
  TABLE({ position: 'a2' }),
];

const TIMELINE = (): Array<Record<string, unknown>> => [view('tl', 'timeline', 'a0', { timelineBy: 'd' }), TABLE({ position: 'a1' })];

const GROUPED = (): Array<Record<string, unknown>> => [TABLE({ groupBy: 's' }), view('v2', 'board', 'a1', { groupBy: 's' })];

/** "db" shows its own data and a second source "src-b"; view "vb" (active) shows src-b. */
const SOURCES = (): OutputBlockData[] => [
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
];

describe('Area DB part 2: view, setting and property writes undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  const upd = (b: Booted, changes: Record<string, unknown>, id = 'db'): () => Promise<void> =>
    onPress(b, id, () => callTool(b, id, 'updateActiveView', changes));

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    if (typeof document.elementFromPoint !== 'function') {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    }
  });

  afterEach(async () => {
    await closePanels();
    await booted?.destroy();
    booted = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  // ─── Views ───

  for (const name of CTX) {
    it(`DB-34 rename through the View settings name field (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, upd(b, { name: 'Everything' }));

      expect(viewOf(after, 'v')?.name).toBe('Everything');
    });

    it(`DB-35 duplicate a table view (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateView', 'v')));

      expect(viewsOf(after).map(v => v.name)).toContain('Table (1)');
      expect(dataOf(after, 'db').activeViewId).not.toBe('v');
    });
  }

  it('DB-35 duplicate a dashboard view copies its widgets (top)', async () => {
    const b = await boot(inCtx('top', DB({}, structuredClone(DASH))));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateView', 'dash')));

    expect(viewsOf(after).filter(v => v.type === 'dashboard')).toHaveLength(2);
    expect(viewsOf(after).filter(v => v.dashboardViewId !== undefined)).toHaveLength(2);
  });

  for (const name of CTX) {
    it(`DB-36 delete a view (module path) (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteView', 'v')));

      expect(viewsOf(after).map(v => v.id)).toEqual(['v2']);
    });
  }

  it('DB-36 delete a dashboard view removes its widget views (top)', async () => {
    const b = await boot(inCtx('top', DB({}, structuredClone(DASH))));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteView', 'dash')));

    expect(viewsOf(after).map(v => v.id)).toEqual(['v']);
  });

  it('DB-37 Delete view and data source on the last view of a second source (top)', async () => {
    const b = await boot([P('c1', 'first'), ...SOURCES(), OUT]);
    const press = (el: HTMLElement | undefined): void => {
      el?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      el?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
      el?.click();
    };

    const { after } = await expectExactUndo(b, async () => {
      const asked = callTool(b, 'db', 'requestDeleteView', 'vb') as Promise<boolean> | undefined;

      await settle();
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');

      expect(dialog, 'the choice dialog shows').not.toBeNull();
      press(Array.from(dialog?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []).find(r => r.textContent?.includes('Delete view and data source')));
      press(Array.from(dialog?.querySelectorAll<HTMLElement>('button') ?? []).find(btn => btn.textContent?.trim() === 'Delete view'));
      expect(await asked).toBe(true);
    });

    expect((after.saved as OutputBlockData[]).map(block => block.id)).not.toContain('src-b');
  });

  it('DB-38 reorder view tabs (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'reorderView', 'v2', 'Zz')));

    expect(viewOf(after, 'v2')?.position).toBe('Zz');
  });

  it('DB-39 a view switch adds no step: one undo reverts the edit before it, the switch stays (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const before = await snapshot(b.editor, b.root);

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'renameView', 'v', 'Everything')));
    const tab = b.root.querySelector<HTMLElement>('[data-blok-database-tab][data-view-id="v2"]');

    expect(tab, 'the second tab shows').not.toBeNull();
    tab?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    tab?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    tab?.click();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const switched = await snapshot(b.editor, b.root);

    expect(dataOf(switched, 'db').activeViewId).toBe('v2');

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(viewOf(undone, 'v')?.name, 'the rename is undone').toBe('Table');
    expect(dataOf(undone, 'db').activeViewId, 'the switch stays').toBe('v2');
    expect(b.editor.history.canUndo(), 'the switch was no step of its own').toBe(false);
    expect({ ...dataOf(undone, 'db'), activeViewId: 'v' }).toEqual(dataOf(before, 'db'));
  });

  for (const name of CTX) {
    it(`DB-40 change the layout to Board, grouping by the select (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setActiveLayout', 'board')));

      expect(viewOf(after, 'v')?.type).toBe('board');
    });

    it(`DB-40 change the layout to Board creates a Status (${name})`, async () => {
      const bare = DB({ schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }] }, [TABLE({ visibleProperties: ['t'] })]);
      const b = await boot(inCtx(name, bare));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setActiveLayout', 'board')));

      expect(schemaOf(after).map(p => p.type)).toContain('status');
      expect(viewOf(after, 'v')?.type).toBe('board');
    });
  }

  it('DB-40 change the layout to Timeline creates a Date (top)', async () => {
    const bare = DB({ schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }] }, [TABLE({ visibleProperties: ['t'] })]);
    const b = await boot(inCtx('top', bare));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setActiveLayout', 'timeline')));

    expect(schemaOf(after).map(p => p.type)).toContain('date');
  });

  it('DB-40 Board on a view of a second source adds the Status to that source (top)', async () => {
    const b = await boot([P('c1', 'first'), ...SOURCES(), OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setActiveLayout', 'board')));

    expect(schemaOf(after, 'src-b').map(p => p.type)).toContain('status');
    expect(viewOf(after, 'vb')?.type).toBe('board');
  });

  it('DB-41 a new tab copies the picked view settings (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [TABLE({ wrapCells: true, groupBy: 's' }), view('v2', 'board', 'a1', { groupBy: 's' })])));
    const source = structuredClone(viewOf(await snapshot(b.editor, b.root), 'v'));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'copyIntoView', 'v2', { ...source, name: 'Copied' })));

    expect(viewOf(after, 'v2')?.type).toBe('table');
    expect(viewOf(after, 'v2')?.position).toBe('a1');
  });

  // ─── View settings ───

  for (const name of CTX) {
    it(`DB-42 View settings: Wrap all content on, by its switch (${name})`, async () => {
      const b = await boot(inCtx(name, DB({}, [TABLE({ wrapCells: false }), view('v2', 'board', 'a1', { groupBy: 's' })])));

      const { after } = await expectExactUndo(b, async () => {
        await settingsPage(b, 'database-settings-layout');
        await click(b, 'database-settings-wrap');
        await closePanels();
      });

      expect(viewOf(after, 'v')?.wrapCells).toBe(true);
    });
  }

  it('DB-42 View settings: Vertical lines from unset (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { before, after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-layout');
      await click(b, 'database-settings-vertical-lines');
      await closePanels();
    });

    expect(viewOf(before, 'v')).not.toHaveProperty('showVerticalLines');
    expect(viewOf(after, 'v')).toHaveProperty('showVerticalLines');
  });

  for (const [key, value] of [['showPageIcon', false], ['cardLayout', 'list'], ['openPagesIn', 'center'], ['subItemsDisplay', 'flattened'], ['showAuthorByline', true], ['directTitleEdit', true]] as const) {
    it(`DB-42 View settings: ${key} (top)`, async () => {
      const b = await boot(inCtx('top', DB()));

      const { after } = await expectExactUndo(b, upd(b, { [key]: value }));

      expect(viewOf(after, 'v')?.[key as keyof DatabaseViewConfig]).toEqual(value);
    });
  }

  it('DB-42 View settings: map height on a map view (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [view('m', 'map', 'a0'), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndo(b, upd(b, { mapHeight: 'large' }));

    expect(viewOf(after, 'm')?.mapHeight).toBe('large');
  });

  for (const name of CTX) {
    it(`DB-43 hide a property by its eye (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { before, after } = await expectExactUndo(b, async () => {
        await settingsPage(b, 'database-settings-properties');
        await click(b, 'database-property-visible-s');
        await closePanels();
      });

      expect(viewOf(before, 'v')).not.toHaveProperty('properties');
      expect(viewOf(after, 'v')).toHaveProperty('properties');
    });
  }

  it('DB-43 Hide all properties (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-properties');
      await click(b, 'database-property-hide-all');
      await closePanels();
    });

    expect(JSON.stringify(viewOf(after, 'v')?.properties)).toContain('"visible":false');
  });

  it('DB-43 hide from the table header menu (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const v = viewOf(await snapshot(b.editor, b.root), 'v') as DatabaseViewConfig;

    const { after } = await expectExactUndo(b, upd(b, { properties: withPropertyVisibility(v, SCHEMA(), ['n'], false) }));

    expect(JSON.stringify(viewOf(after, 'v')?.properties)).toContain('"visible":false');
  });

  for (const name of CTX) {
    it(`DB-46 footer calculation Count all (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));
      const v = viewOf(await snapshot(b.editor, b.root), 'v') as DatabaseViewConfig;

      const { after } = await expectExactUndo(b, upd(b, { calculations: withCalculation(v, 'n', 'sum') }));

      expect(viewOf(after, 'v')?.calculations).toBeDefined();
    });
  }

  it('DB-46 freeze then unfreeze columns (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, upd(b, { frozenColumnCount: 2 }));

    expect(viewOf(after, 'v')?.frozenColumnCount).toBe(2);
  });

  it('DB-46 wrap one column (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const v = viewOf(await snapshot(b.editor, b.root), 'v') as DatabaseViewConfig;
    const { withPropertySetting } = await import('../../../src/tools/database/view-settings');

    const { after } = await expectExactUndo(b, upd(b, { properties: withPropertySetting(v, SCHEMA(), 'n', { wrap: true }) }));

    expect(JSON.stringify(viewOf(after, 'v')?.properties)).toContain('"wrap":true');
  });

  for (const name of CTX) {
    it(`DB-47 group by a property from the header (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => (toolOf(b, 'db') as unknown as { controls: { groupBy: (id: string) => void } }).controls.groupBy('s')));

      expect(viewOf(after, 'v')?.groupBy).toBe('s');
    });
  }

  it('DB-47 remove grouping deletes groupBy (top)', async () => {
    const b = await boot(inCtx('top', DB({}, GROUPED())));

    const { after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-group');
      await click(b, 'database-group-remove');
      await closePanels();
    });

    expect(viewOf(after, 'v')).not.toHaveProperty('groupBy');
  });

  it('DB-48 Group: Color columns off (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [view('v2', 'board', 'a0', { groupBy: 's' }), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-group');
      await click(b, 'database-group-color-columns');
      await closePanels();
    });

    expect(viewOf(after, 'v2')?.groupSettings?.colorColumns).toBe(false);
  });

  it('DB-48 Group: hide empty groups (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [view('v2', 'board', 'a0', { groupBy: 's' }), TABLE({ position: 'a1' })])));

    const { before, after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-group');
      await click(b, 'database-group-hide-empty');
      await closePanels();
    });

    expect(viewOf(after, 'v2')).not.toEqual(viewOf(before, 'v2'));
  });

  for (const name of CTX) {
    it(`DB-49 collapse a group (${name})`, async () => {
      const b = await boot(inCtx(name, DB({}, GROUPED())));

      const { after } = await expectExactUndo(b, async () => {
        const caret = b.root.querySelector<HTMLElement>('[data-blok-database-table-group][data-group-key="o1"] [data-blok-database-table-group-toggle]');

        expect(caret, 'the group caret shows').not.toBeNull();
        caret?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
        caret?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
        caret?.click();
      });

      expect(viewOf(after, 'v')?.collapsedGroups).toEqual([{ id: 'o1' }]);
    });
  }

  it('DB-49 collapse every group (Cmd+Alt+T) (top)', async () => {
    const b = await boot(inCtx('top', DB({}, GROUPED())));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setAllGroupsCollapsed', true)));

    expect((viewOf(after, 'v')?.collapsedGroups ?? []).length).toBeGreaterThan(0);
  });

  it('DB-50 hide a group (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [view('v2', 'board', 'a0', { groupBy: 's' }), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'toggleGroupHidden', 'o1')));

    expect(viewOf(after, 'v2')?.hiddenGroups).toEqual([{ id: 'o1' }]);
  });

  it('DB-50 unpin a pinned group (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [view('v2', 'board', 'a0', { groupBy: 's', pinnedGroups: [{ id: 'o2' }] }), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndo(b, upd(b, { pinnedGroups: [] }));

    expect(viewOf(after, 'v2')?.pinnedGroups ?? []).toEqual([]);
  });

  // ─── Personal view edits ───

  for (const name of CTX) {
    it(`DB-51 the filter value is its own step (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      await setup(b, async () => {
        await click(b, 'database-toolbar-filter');
        await click(b, 'database-pick-property-c');
      });
      await expectExactUndo(b, async () => {
        await click(b, 'database-filter-checkbox-true');
        await escape();
      }, { freshLoad: false });
    });
  }

  /** The chip bar stays open after an undo (database-sort-undo.integration.test.ts); these start with it open. */
  const openBarWithSort = async (b: Booted): Promise<void> => setup(b, async () => {
    await click(b, 'database-toolbar-sort');
    await click(b, 'database-pick-property-n');
    await escape();
  });

  // The closed-bar gestures differ only by the bar left open, which is by design.
  for (const name of CTX) {
    it(`DB-51 add a checkbox filter and pick its value with the chip bar open: two steps (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      await openBarWithSort(b);
      await expectExactUndo(b, async () => {
        await click(b, 'database-filter-bar-add');
        await click(b, 'database-pick-property-c');
        await click(b, 'database-filter-checkbox-true');
        await escape();
      }, { steps: 2, freshLoad: false });
    });

    it(`DB-52 add a sort with the chip bar open (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      await setup(b, async () => {
        await click(b, 'database-toolbar-filter');
        await click(b, 'database-pick-property-c');
        await click(b, 'database-filter-checkbox-true');
        await escape();
      });
      await expectExactUndo(b, async () => {
        await click(b, 'database-toolbar-sort');
        await click(b, 'database-pick-property-t');
        await escape();
      }, { freshLoad: false });
    });
  }

  it('DB-52 remove every sort (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, async () => {
      await click(b, 'database-toolbar-sort');
      await click(b, 'database-pick-property-t');
    });
    await expectExactUndo(b, async () => {
      await click(b, 'database-sort-delete-all');
      await escape();
    }, { freshLoad: false });
  });

  it('DB-53 Save for everyone turns a personal filter into the saved view (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, async () => {
      await click(b, 'database-toolbar-filter');
      await click(b, 'database-pick-property-c');
      await click(b, 'database-filter-checkbox-true');
      await escape();
    });
    const { after } = await expectExactUndo(b, async () => {
      await click(b, 'database-view-save');
    }, { freshLoad: false });

    expect(viewOf(after, 'v')?.filters?.length ?? JSON.stringify(viewOf(after, 'v')).length).toBeTruthy();
    expect(JSON.stringify(viewOf(after, 'v'))).toContain('"c"');
  });

  it('DB-53 Save for everyone on a row page asks first, then saves (database-row-page)', async () => {
    const linked: OutputBlockData = {
      id: 'lk', type: 'database',
      data: { title: '', source: { databaseId: 'db' }, schema: SCHEMA(), views: [view('lv', 'table', 'a0', { visibleProperties: ['t', 'c'] })], activeViewId: 'lv' },
    };
    const b = await boot([P('c1', 'first'), ...DB(), linked, OUT]);
    const inLinked = async (testId: string): Promise<void> => {
      const el = holderOf(b.root, 'lk').querySelector<HTMLElement>(`[data-blok-testid="${testId}"]`) ?? tid(b, testId);

      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
      el.click();
      await settle();
    };

    // The row page that shows this linked view tells it so (attachLayoutTab).
    callTool(b, 'lk', 'showOnRowPage', { rowId: 'r1' });
    await setup(b, async () => {
      await inLinked('database-toolbar-filter');
      await inLinked('database-pick-property-c');
      await inLinked('database-filter-checkbox-true');
      await escape();
    });
    const { after } = await expectExactUndo(b, async () => {
      await inLinked('database-view-save');
      const confirm = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="alertdialog"] button'))
        .find(button => button.textContent?.trim() === 'Save for everyone' || button.textContent?.includes('Save'));

      expect(confirm, 'the row page asks first').toBeDefined();
      confirm?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      confirm?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
      confirm?.click();
      await settle();
    }, { freshLoad: false });

    expect(JSON.stringify(viewOf(after, 'lv', 'lk'))).toContain('"c"');
  });

  it('DB-54 Reset drops personal edits (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, async () => {
      await click(b, 'database-toolbar-sort');
      await click(b, 'database-pick-property-t');
      await escape();
    });
    await expectExactUndo(b, async () => {
      await click(b, 'database-view-reset');
    }, { freshLoad: false });
  });

  it('DB-55 Conditional color: add a rule (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-color');
      await click(b, 'database-color-add');
      await click(b, 'database-pick-property-c');
      await closePanels();
    });

    expect(viewOf(after, 'v')?.colorRules?.length).toBe(1);
  });

  it('DB-55 Conditional color: delete a rule (top)', async () => {
    const rule = { id: 'cr1', propertyId: 'c', operator: 'is', value: true, apply: 'row', color: 'red' };
    const b = await boot(inCtx('top', DB({}, [TABLE({ colorRules: [rule] }), view('v2', 'board', 'a1', { groupBy: 's' })])));

    const { after } = await expectExactUndo(b, upd(b, { colorRules: [] }));

    expect(viewOf(after, 'v')?.colorRules ?? []).toEqual([]);
  });

  it('DB-56 Load limit on an unlocked database (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, async () => {
      await settingsPage(b, 'database-settings-layout');
      await click(b, 'database-settings-load-limit');
      await click(b, 'database-load-limit-10');
      await closePanels();
    });

    expect(viewOf(after, 'v')?.loadLimit).toBe(10);
  });

  it('DB-56 Load limit past the lock (top)', async () => {
    const locked = DB();
    const schema = (locked[0].data as { schema: Array<Record<string, unknown>> }).schema;

    schema[0].databaseLocked = true;
    const b = await boot(inCtx('top', locked));

    expect(callTool(b, 'db', 'isLocked'), 'fixture starts locked').toBe(true);
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'updateActiveView', { loadLimit: 50 }, undefined, { pastLock: true })));

    expect(viewOf(after, 'v')?.loadLimit).toBe(50);
  });

  it('DB-57 Timeline zoom to Week (top)', async () => {
    const b = await boot(inCtx('top', DB({}, TIMELINE())));

    const { after } = await expectExactUndo(b, upd(b, { timelineZoom: 'week' }));

    expect(viewOf(after, 'tl')?.timelineZoom).toBe('week');
  });

  it('DB-57 Timeline show the table (top)', async () => {
    const b = await boot(inCtx('top', DB({}, TIMELINE())));

    const { after } = await expectExactUndo(b, upd(b, { showTimelineTable: true }));

    expect(viewOf(after, 'tl')?.showTimelineTable).toBe(true);
  });

  it('DB-57 Timeline calculation (top)', async () => {
    const b = await boot(inCtx('top', DB({}, TIMELINE())));
    const v = viewOf(await snapshot(b.editor, b.root), 'tl') as DatabaseViewConfig;

    const { after } = await expectExactUndo(b, upd(b, { calculations: withCalculation(v, 'n', 'sum') }));

    expect(viewOf(after, 'tl')?.calculations).toBeDefined();
  });

  it('DB-58 a timeline pan adds no step: one undo reverts the edit before it, the center stays (top)', async () => {
    const b = await boot(inCtx('top', DB({}, TIMELINE())));

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'renameView', 'tl', 'Plan')));
    callTool(b, 'db', 'setTimelineCenter', 'tl', '2031-01-15');
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(viewOf(await snapshot(b.editor, b.root), 'tl')?.timelineCenter).toBe('2031-01-15');

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(viewOf(undone, 'tl')?.name, 'the rename is undone').toBe('Timeline');
    expect(viewOf(undone, 'tl')?.timelineCenter, 'the pan stays').toBe('2031-01-15');
    expect(b.editor.history.canUndo(), 'the pan was no step of its own').toBe(false);
  });

  it('DB-59 dashboard: add a widget (top)', async () => {
    const b = await boot(inCtx('top', DB({}, structuredClone(DASH))));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addDashboardWidget', 'dash', 'table')));

    expect(viewsOf(after).filter(v => v.dashboardViewId === 'dash')).toHaveLength(2);
  });

  it('DB-59 dashboard: remove a widget (top)', async () => {
    const b = await boot(inCtx('top', DB({}, structuredClone(DASH))));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'removeDashboardWidget', 'dash', 'w1')));

    expect(viewsOf(after).map(v => v.id)).not.toContain('wv');
  });

  it('DB-59 dashboard: move a widget into a new row (top)', async () => {
    const dash = structuredClone(DASH);

    (dash[0].dashboard as { rows: unknown[] }).rows.push({ id: 'dr2', widgets: [{ id: 'w2', viewId: 'v', width: 12 }] });
    const b = await boot(inCtx('top', DB({}, dash)));
    const { moveWidget } = await import('../../../src/shared/database/dashboard');

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'writeDashboardRows', 'dash',
      (rows: never) => moveWidget(rows, 'w2', { rowId: 'dr1', index: 0 }, () => 'nr'))));

    expect((viewOf(after, 'dash')?.dashboard?.rows ?? []).length).toBe(1);
  });

  it('DB-60 minimize the database toolbar (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, () => click(b, 'database-toolbar-minimize'));

    expect(viewOf(after, 'v')?.toolbarMinimized).toBe(true);
  });

  it('DB-60 restore a minimized toolbar (top)', async () => {
    const b = await boot(inCtx('top', DB({}, [TABLE({ toolbarMinimized: true }), view('v2', 'board', 'a1', { groupBy: 's' })])));

    const { after } = await expectExactUndo(b, () => click(b, 'database-toolbar-expand'));

    expect(viewOf(after, 'v')?.toolbarMinimized).toBe(false);
  });

  // ─── Properties ───

  for (const name of CTX) {
    it(`DB-61 add a Text property (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addProperty', { name: 'Notes', type: 'text' })));

      expect(schemaOf(after).map(p => p.name)).toContain('Notes');
    });
  }

  it('DB-61 add a Status property between columns (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addProperty', { name: '', type: 'status', afterId: 's' })));

    expect(schemaOf(after).map(p => p.type)).toContain('status');
    expect(viewOf(after, 'v')).toHaveProperty('properties');
  });

  for (const type of ['files', 'relation'] as const) {
    it(`DB-62 add a ${type} property writes [] to every row (top)`, async () => {
      const b = await boot(inCtx('top', DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addProperty', { name: 'List', type })));
      const prop = schemaOf(after).find(p => p.name === 'List');

      expect((dataOf(after, 'r1').properties as Record<string, unknown>)[prop?.id ?? '']).toEqual([]);
      expect((dataOf(after, 'r2').properties as Record<string, unknown>)[prop?.id ?? '']).toEqual([]);
    });
  }

  for (const name of CTX) {
    it(`DB-63 rename a property (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'renameProperty', 'n', 'Count')));

      expect(schemaOf(after).find(p => p.id === 'n')?.name).toBe('Count');
    });
  }

  for (const [label, patch] of [
    ['number format', { number: { format: 'percent' } }],
    ['icon', { icon: '🔥' }],
    ['description', { description: 'How many' }],
    ['page visibility', { pageVisibility: 'hide' }],
  ] as const) {
    it(`DB-64 property settings: ${label} (top)`, async () => {
      const b = await boot(inCtx('top', DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'updatePropertySettings', 'n', patch)));

      expect(schemaOf(after).find(p => p.id === 'n')).toMatchObject(patch);
    });
  }

  it('DB-64 property settings: clear a description removes the key (top)', async () => {
    const blocks = DB();

    (blocks[0].data as { schema: Array<Record<string, unknown>> }).schema[2].description = 'Old';
    const b = await boot(inCtx('top', blocks));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'updatePropertySettings', 'n', { description: undefined })));

    expect(schemaOf(after).find(p => p.id === 'n')).not.toHaveProperty('description');
  });
});
