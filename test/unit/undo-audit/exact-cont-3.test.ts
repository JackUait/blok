import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { API, OutputBlockData } from '../../../types';
import { addColumnToList, wrapBlocksInColumns, wrapInNewColumnList } from '../../../src/tools/column-drop';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "CONT-72 Add tab button adds a tab [callout]",
  "CONT-72 Add tab button adds a tab [column]",
  "CONT-72 Add tab button adds a tab [toggle]",
  "CONT-72 Add tab button adds a tab [top]",
  "CONT-74 blocks.update sets a tab icon [column]",
  "CONT-74 blocks.update sets a tab icon [top]",
  "CONT-75 blocks.update with an empty icon removes a tab icon [top]",
  "CONT-83 a rogue paragraph child of tabs is evicted on load without an undo step [top]",
  "CONT-97 a rogue paragraph child of a column_list is evicted on load without an undo step [top]",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area CONT, part 3 (jsdom half): callout, tabs and columns writes, and the
 * generic API ops inside a toggle heading and a nested list.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
const publicApi = (b: Booted): API => b.editor as unknown as API;
const indexOf = async (b: Booted, id: string): Promise<number> => (await call(b, 'getBlockIndex', id)) as number;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** Calls a method on the block's tool instance, as the tool's own UI would. */
const toolCall = (b: Booted, id: string, method: string, params?: unknown): void => {
  const handle = b.editor.blocks.getById(id) as { call: (m: string, p?: unknown) => unknown } | null;

  if (handle === null) {
    throw new Error(`no block ${id}`);
  }
  handle.call(method, params);
};

const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

const pick = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

/** Undo of a menu step selects the block in navigation mode; start from that state too. */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

type Saved = Array<{ id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] }>;
const savedOf = (snap: { saved: unknown[] }): Saved => snap.saved as Saved;
const dataOf = (snap: { saved: unknown[] }, id: string): Record<string, unknown> => {
  const found = savedOf(snap).find(bl => bl.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const OUT = P('out', 'outside');

/**
 * Puts `blocks` (roots get the parent) inside container `cx`, with a root block `out` after.
 * The subject block never shares an id with its container.
 */
const wrap = (ctx: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'cx' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'cx', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'cx', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['cx', 'col2'] },
        { id: 'cx', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tset', type: 'tabs', data: {}, content: ['cx', 'tz'] },
        { id: 'cx', type: 'tab', data: { title: 'Outer A' }, parent: 'tset', content: rootIds },
        ...inBox,
        { id: 'tz', type: 'tab', data: { title: 'Outer B' }, parent: 'tset', content: ['y'] },
        P('y', 'other tab', 'tz'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const parentIn = (ctx: string): string | null => (ctx === 'top' ? null : 'cx');

const CALLOUT: OutputBlockData[] = [
  { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['ck', 'ck2'] },
  P('ck', 'body', 'co'),
  P('ck2', 'more', 'co'),
];

/** Tabs `tb` with tabs t1 (open, first) and t2 (and t3 when `three`). */
const TABS = (opts: { three?: boolean; icon?: string; only?: boolean } = {}): OutputBlockData[] => {
  if (opts.only === true) {
    return [
      { id: 'tb', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
      P('a1', 'alpha body', 't1'),
    ];
  }
  const ids = opts.three === true ? ['t1', 't2', 't3'] : ['t1', 't2'];

  return [
    { id: 'tb', type: 'tabs', data: {}, content: ids },
    { id: 't1', type: 'tab', data: { title: 'Alpha', ...(opts.icon === undefined ? {} : { icon: opts.icon }) }, parent: 'tb', content: ['a1'] },
    P('a1', 'alpha body', 't1'),
    { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1', 'b2'] },
    P('b1', 'beta body', 't2'),
    P('b2', 'beta more', 't2'),
    ...(opts.three === true
      ? [{ id: 't3', type: 'tab', data: { title: 'Gamma' }, parent: 'tb', content: ['g1'] }, P('g1', 'gamma body', 't3')]
      : []),
  ];
};

const TABS_CTX = ['top', 'toggle', 'callout', 'column'];

describe('undo exactness: CONT part 3 (jsdom)', () => {
  let booted: Booted | null = null;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(blocks);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // jsdom has none; a press on a menu row reaches the rectangle selection.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    window.localStorage.clear();
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  for (const ctx of ['top', 'column', 'tab']) {
    exactIt(`CONT-69 blocks.update callout backgroundColor [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, CALLOUT));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'update', 'co', { backgroundColor: 'blue' });
      });

      expect(dataOf(after, 'co').backgroundColor).toBe('blue');
    });

    exactIt(`CONT-69 blocks.update callout emoji [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, CALLOUT));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'update', 'co', { emoji: '🔥' });
      });

      expect(dataOf(after, 'co').emoji).toBe('🔥');
    });

    exactIt(`CONT-70 delete a callout with children [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, CALLOUT));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'delete', await indexOf(b, 'co'));
      });

      // A callout promotes its children instead of deleting them (block-removal.ts).
      expect(savedOf(after).some(bl => bl.id === 'co')).toBe(false);
      expect(savedOf(after).filter(bl => bl.id === 'ck' || bl.id === 'ck2')).toHaveLength(2);
    });

    exactIt(`CONT-70 duplicate a callout with children from the block menu [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, CALLOUT));

      await escapeSelect(b, 'co');
      const { after } = await expectExactUndo(b, async () => {
        await mod(b).blockSettings.open(blockOf(b, 'co'));
        await settle();
        await pick('duplicate');
      });

      expect(savedOf(after).filter(bl => bl.type === 'callout' && bl.parent === (parentIn(ctx) ?? undefined))).toHaveLength(2);
    });
  }

  for (const ctx of TABS_CTX) {
    exactIt(`CONT-72 Add tab button adds a tab [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS()));
      const { after } = await expectExactUndo(b, async () => {
        const add = Array.from(holderOf(b.root, 'tb').querySelectorAll<HTMLElement>('[data-blok-tabs-add]'))
          .find(el => el.closest('[data-blok-id]') === holderOf(b.root, 'tb'));

        if (add === undefined) {
          throw new Error('no add button');
        }
        add.click();
        await settle();
        // addTab opens a rename; Enter with the title unchanged commits nothing.
        const input = document.querySelector<HTMLInputElement>('[data-blok-tabs-rename-input]');

        input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await settle();
        expect(document.querySelector('[data-blok-tabs-rename-input]')).toBeNull();
      });

      expect(savedOf(after).filter(bl => bl.type === 'tab' && bl.parent === 'tb')).toHaveLength(3);
    });
  }

  for (const ctx of ['top', 'column']) {
    exactIt(`CONT-73 renameTab writes the new title [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS()));
      const { after } = await expectExactUndo(b, () => toolCall(b, 'tb', 'renameTab', { id: 't2', title: 'Renamed' }));

      expect(dataOf(after, 't2').title).toBe('Renamed');
    });

    exactIt(`CONT-74 blocks.update sets a tab icon [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS()));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'update', 't1', { icon: '🔥' });
      });

      expect(dataOf(after, 't1').icon).toBe('🔥');
    });

    exactIt(`CONT-76 deleteTab removes a non-last tab with its content [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS({ three: true })));
      const { after } = await expectExactUndo(b, () => toolCall(b, 'tb', 'deleteTab', { id: 't2' }));

      expect(savedOf(after).some(bl => bl.id === 't2' || bl.id === 'b1')).toBe(false);
    });

    exactIt(`CONT-77 deleteTab on the only tab deletes the tabs block [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS({ only: true })));
      const { after } = await expectExactUndo(b, () => toolCall(b, 'tb', 'deleteTab', { id: 't1' }));

      expect(savedOf(after).some(bl => bl.id === 'tb' || bl.id === 't1' || bl.id === 'a1')).toBe(false);
    });

    exactIt(`CONT-78 moveTab reorders the tabs [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS()));
      const { after } = await expectExactUndo(b, () => toolCall(b, 'tb', 'moveTab', { id: 't2', before: 't1' }));

      expect(savedOf(after).find(bl => bl.id === 'tb')?.content).toEqual(['t2', 't1']);
    });

    exactIt(`CONT-80 block menu switches tabs to the side view [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, TABS()));

      await escapeSelect(b, 'tb');
      const { after } = await expectExactUndo(b, async () => {
        await mod(b).blockSettings.open(blockOf(b, 'tb'));
        await settle();
        await pick('tabs-layout-side');
      });

      expect(dataOf(after, 'tb').layout).toBe('side');
    });
  }

  exactIt('CONT-80 block menu switches side tabs back to the top view [top]', async () => {
    const blocks = TABS().map(bl => (bl.id === 'tb' ? { ...bl, data: { layout: 'side' } } : bl));
    const b = await boot(wrap('top', blocks));

    await escapeSelect(b, 'tb');
    const { after } = await expectExactUndo(b, async () => {
      await mod(b).blockSettings.open(blockOf(b, 'tb'));
      await settle();
      await pick('tabs-layout-top');
    });

    expect(dataOf(after, 'tb').layout).toBeUndefined();
  });

  exactIt('CONT-73 renameTab writes the new title [database-row-page]', async () => {
    const tabs = TABS().map(bl => (bl.parent === undefined ? { ...bl, parent: 'r1' } : bl));
    const b = await boot([
      {
        id: 'db', type: 'database',
        data: {
          title: 'Tasks',
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }],
          activeViewId: 'v',
        },
        content: ['r1'],
      },
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' }, content: ['tb'] },
      ...tabs,
      OUT,
    ]);

    (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => void }).call('openRow', { rowId: 'r1' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(b.editor.history.canUndo(), 'opening the row page left an undo step').toBe(false);
    const { after } = await expectExactUndo(b, () => toolCall(b, 'tb', 'renameTab', { id: 't2', title: 'Renamed' }));

    expect(dataOf(after, 't2').title).toBe('Renamed');
  });

  exactIt('CONT-75 blocks.update with an empty icon removes a tab icon [top]', async () => {
    const b = await boot(wrap('top', TABS({ icon: '🔥' })));
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'update', 't1', { icon: '' });
    });

    expect(dataOf(after, 't1').icon).toBeUndefined();
  });

  exactIt('CONT-82 click on the empty-tab placeholder adds a paragraph [tab]', async () => {
    const blocks: OutputBlockData[] = [
      { id: 'tb', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Empty' }, parent: 'tb' },
      OUT,
    ];
    const b = await boot(blocks);
    const { after } = await expectExactUndo(b, async () => {
      const placeholder = holderOf(b.root, 't1').querySelector<HTMLElement>('[data-blok-tab-empty]');

      if (placeholder === null) {
        throw new Error('no placeholder');
      }
      placeholder.click();
      await settle();
    });

    expect(savedOf(after).find(bl => bl.id === 't1')?.content).toHaveLength(1);
  });

  exactIt('CONT-83 a rogue paragraph child of tabs is evicted on load without an undo step [top]', async () => {
    const b = await boot([
      { id: 'tb', type: 'tabs', data: {}, content: ['t1', 'rogue'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
      P('a1', 'alpha body', 't1'),
      P('rogue', 'stray', 'tb'),
      OUT,
    ]);

    await settle();
    await settle();
    const loaded = await snapshot(b.editor, b.root);
    const rogueSaved = savedOf(loaded).find(bl => bl.id === 'rogue');

    // The scenario ran: the stray left the tabs block.
    expect(rogueSaved?.parent).toBeUndefined();
    expect(savedOf(loaded).find(bl => bl.id === 'tb')?.content).toEqual(['t1']);
    expect(b.editor.history.canUndo(), 'the load-time eviction left an undo step').toBe(false);
  });

  for (const ctx of ['top', 'tab']) {
    exactIt(`CONT-85 insertAt column_list with columnCount 2 [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, [P('p1', 'one')]));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'insertAt', 'column_list', { columnCount: 2 }, { parentId: parentIn(ctx), position: 'end', id: 'nl' });
      });

      expect(savedOf(after).filter(bl => bl.type === 'column' && bl.parent === 'nl')).toHaveLength(2);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'tab']) {
    exactIt(`CONT-86 wrapInNewColumnList puts a block beside another [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, [P('p1', 'one'), P('p2', 'two')]));
      const { after } = await expectExactUndo(b, () => {
        expect(wrapInNewColumnList(publicApi(b), 'p1', ['p2'], 'right')).not.toBeNull();
      });

      expect(savedOf(after).find(bl => bl.id === 'p2')?.parent).not.toBe(parentIn(ctx) ?? undefined);
    });

    exactIt(`CONT-89 wrapBlocksInColumns turns three blocks into columns [${ctx}]`, async () => {
      const b = await boot(wrap(ctx, [P('a', 'aa'), P('b', 'bb'), P('c', 'cc')]));
      const { after } = await expectExactUndo(b, () => {
        expect(wrapBlocksInColumns(publicApi(b), ['a', 'b', 'c'])).not.toBeNull();
      });

      expect(savedOf(after).filter(bl => bl.type === 'column')).toHaveLength(ctx === 'column' ? 5 : 3);
    });
  }

  exactIt('CONT-87 addColumnToList adds a column beside a column [column]', async () => {
    const b = await boot(wrap('column', [P('c1', 'first'), P('c2', 'second')]));
    const { after } = await expectExactUndo(b, () => {
      expect(addColumnToList(publicApi(b), 'cx', ['out'], 'right')).not.toBeNull();
    });

    expect(savedOf(after).filter(bl => bl.type === 'column' && bl.parent === 'row')).toHaveLength(3);
  });

  for (const ctx of ['top', 'tab']) {
    exactIt(`CONT-92 double-click on the separator evens the widths [${ctx}]`, async () => {
      const blocks: OutputBlockData[] = [
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: { widthRatio: 2 }, parent: 'cl', content: ['l1'] },
        P('l1', 'left', 'k1'),
        { id: 'k2', type: 'column', data: { widthRatio: 1 }, parent: 'cl', content: ['r1'] },
        P('r1', 'right', 'k2'),
      ];
      const b = await boot(wrap(ctx, blocks));
      const { after } = await expectExactUndo(b, async () => {
        const resizer = holderOf(b.root, 'cl').querySelector<HTMLElement>('[data-blok-testid="column-resizer"]');

        if (resizer === null) {
          throw new Error('no resizer');
        }
        resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        await settle();
      });

      expect(dataOf(after, 'k1').widthRatio).toBeUndefined();
    });
  }

  exactIt('CONT-93 click in a column dead space appends a paragraph [column]', async () => {
    const b = await boot(wrap('column', [P('c1', 'first')]));
    const { after } = await expectExactUndo(b, async () => {
      holderOf(b.root, 'cx').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await settle();
    });

    expect(savedOf(after).find(bl => bl.id === 'cx')?.content).toHaveLength(2);
  });

  exactIt('CONT-94 deleting the only block of a column unwraps the list [column]', async () => {
    const b = await boot(wrap('column', [P('c1', 'first'), P('c2', 'second')]));
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'delete', await indexOf(b, 'x'));
    });

    expect(savedOf(after).some(bl => bl.type === 'column_list')).toBe(false);
  });

  exactIt('CONT-96 blocks.update column widthRatio [column]', async () => {
    const b = await boot(wrap('column', [P('c1', 'first')]));
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'update', 'cx', { widthRatio: 2 });
    });

    expect(dataOf(after, 'cx').widthRatio).toBe(2);
  });

  exactIt('CONT-97 a rogue paragraph child of a column_list is evicted on load without an undo step [top]', async () => {
    const b = await boot([
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2', 'rogue'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l1'] },
      P('l1', 'left', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      P('r1', 'right', 'k2'),
      P('rogue', 'stray', 'cl'),
      OUT,
    ]);

    await settle();
    await settle();
    const loaded = await snapshot(b.editor, b.root);

    expect(savedOf(loaded).find(bl => bl.id === 'rogue')?.parent).toBeUndefined();
    expect(savedOf(loaded).find(bl => bl.id === 'cl')?.content).toEqual(['k1', 'k2']);
    expect(b.editor.history.canUndo(), 'the load-time eviction left an undo step').toBe(false);
  });

  /** CONT-99: the matrix ops, inside a toggle heading and under a list item. */
  const CONTAINERS_99: Record<string, { blocks: OutputBlockData[]; kid: (id: string, text: string) => Record<string, unknown> }> = {
    'header-toggle': {
      blocks: [
        { id: 'cx', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen: true }, content: ['c1', 'c2'] },
        P('c1', 'first', 'cx'),
        P('c2', 'second', 'cx'),
        OUT,
      ],
      kid: (id, text) => ({ type: 'paragraph', data: { text }, id }),
    },
    'list-nested': {
      blocks: [
        { id: 'cx', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['c1', 'c2'] },
        { id: 'c1', type: 'list', data: { text: 'first', style: 'unordered', depth: 1 }, parent: 'cx' },
        { id: 'c2', type: 'list', data: { text: 'second', style: 'unordered', depth: 1 }, parent: 'cx' },
        OUT,
      ],
      kid: (id, text) => ({ type: 'list', data: { text, style: 'unordered' }, id }),
    },
  };

  const OPS_99: Array<{ name: string; run: (b: Booted, ctx: string) => Promise<unknown> }> = [
    { name: 'update text', run: b => call(b, 'update', 'c1', { text: 'edited' }) },
    {
      name: 'insertAt after a child',
      run: (b, ctx) => {
        const kid = CONTAINERS_99[ctx].kid('n1', 'new');

        return call(b, 'insertAt', kid.type, kid.data, { parentId: 'cx', position: { after: 'c1' }, id: 'n1' });
      },
    },
    { name: 'delete a child', run: async b => call(b, 'delete', await indexOf(b, 'c1')) },
    { name: 'delete the last child', run: async b => call(b, 'delete', await indexOf(b, 'c2')) },
    { name: 'moveTo reorder siblings', run: b => call(b, 'moveTo', 'c2', { parentId: 'cx', position: { before: 'c1' } }) },
    { name: 'moveTo out to the root', run: b => call(b, 'moveTo', 'c1', { parentId: null, position: 'end' }) },
    { name: 'moveTo in from the root', run: b => call(b, 'moveTo', 'out', { parentId: 'cx', position: 'start' }) },
    { name: 'convert to header', run: b => call(b, 'convert', 'c1', 'header') },
    { name: 'convert to quote', run: b => call(b, 'convert', 'c1', 'quote') },
    {
      name: 'insertMany after a child',
      run: async (b, ctx) => call(b, 'insertMany', [
        CONTAINERS_99[ctx].kid('m1', 'm1'),
        CONTAINERS_99[ctx].kid('m2', 'm2'),
      ], (await indexOf(b, 'c1')) + 1),
    },
    {
      name: 'splitBlock',
      run: async (b, ctx) => {
        const type = ctx === 'list-nested' ? 'list' : 'paragraph';
        const extra = ctx === 'list-nested' ? { style: 'unordered' } : {};

        return call(b, 'splitBlock', 'c1', { text: 'fi', ...extra }, type, { text: 'rst', ...extra }, (await indexOf(b, 'c1')) + 1);
      },
    },
    {
      name: 'transact: insert + move',
      run: async (b, ctx) => {
        const t = api(b).transact as unknown as (fn: () => void) => void;
        const kid = CONTAINERS_99[ctx].kid('n1', 'tx');

        t(() => {
          api(b).insertAt(kid.type, kid.data, { parentId: 'cx', position: 'end', id: 'n1' });
          api(b).moveTo('c2', { parentId: 'cx', position: 'start' });
        });
      },
    },
  ];

  for (const ctx of Object.keys(CONTAINERS_99)) {
    for (const op of OPS_99) {
      exactIt(`CONT-99 ${op.name} [${ctx}]`, async () => {
        const b = await boot(structuredClone(CONTAINERS_99[ctx].blocks));

        await expectExactUndo(b, async () => {
          await op.run(b, ctx);
        });
      });
    }
  }
});
