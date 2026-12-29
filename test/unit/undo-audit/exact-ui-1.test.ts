import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import { Table } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Area UI, part 1: block menu actions (Turn into, Duplicate, Delete, Color)
 * driven through Blok's own menu rows. Each must undo to the exact document.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; clearSelection: () => void };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;

type Saved = Array<{ id: string; type: string; parent?: string; data: Record<string, unknown> }>;
const savedOf = (snap: { saved: unknown }): Saved => snap.saved as Saved;
const typeOf = (snap: { saved: unknown }, id: string): string | undefined => savedOf(snap).find(bl => bl.id === id)?.type;
const dataOf = (snap: { saved: unknown }, id: string): Record<string, unknown> => savedOf(snap).find(bl => bl.id === id)?.data ?? {};
const hasId = (snap: { saved: unknown }, id: string): boolean => savedOf(snap).some(bl => bl.id === id);
/** Blocks whose rich text is exactly `text`. */
const withText = (snap: { saved: unknown }, text: string): number =>
  savedOf(snap).filter(bl => JSON.stringify(bl.data.text) === JSON.stringify([{ text }])).length;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const openMenu = async (b: Booted, id: string, selectAlso: string[] = []): Promise<void> => {
  if (selectAlso.length > 0) {
    mod(b).blockSelection.clearSelection();
    [id, ...selectAlso].forEach(other => mod(b).blockSelection.selectBlock(blockOf(b, other)));
  }
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
};

/** A real press: the gesture starts on pointerdown, and mousedown clears the block selection. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

/** Clicks the newest row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`));
  const row = rows.at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const swatch = async (field: 'textColor' | 'backgroundColor', color: string): Promise<void> => {
  await pick('block-color');
  const el = document.querySelector<HTMLElement>(`[data-blok-testid="block-color-swatch-${field}-${color}"]`);

  if (el === null) {
    throw new Error(`no swatch ${field}-${color}`);
  }
  press(el);
  await settle();
};

const menuAction = (b: Booted, id: string, rows: string[], selectAlso: string[] = []) => async (): Promise<void> => {
  await openMenu(b, id, selectAlso);
  for (const row of rows) {
    await pick(row);
  }
};

/** A user reaches a row page's body only with the row page open. */
const openRowPage = async (b: Booted): Promise<void> => {
  const open = Array.from(holderOf(b.root, 'db').querySelectorAll<HTMLElement>('button, [role="button"]'))
    .find(el => (el.textContent ?? '').trim() === 'Open');

  if (open === undefined) {
    throw new Error('no Open control on the row');
  }
  open.click();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(holderOf(b.root, 'box').hidden, 'the row page is open').toBe(false);
};

const OUT = P('out', 'outside');

/** Each context holds c1, c2 (and c3 with `three`) under `box`, then a root block `out`. */
const ctx = (name: string, three = false): OutputBlockData[] => {
  const ids = three ? ['c1', 'c2', 'c3'] : ['c1', 'c2'];
  const texts: Record<string, string> = { c1: 'first', c2: 'second', c3: 'third' };
  const kids = (parent?: string): OutputBlockData[] => ids.map(id => P(id, texts[id], parent));

  switch (name) {
    case 'top':
      return [...kids(), OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ids }, ...kids('box'), OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ids }, ...kids('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ids },
        ...kids('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ids },
        ...kids('box'),
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    case 'list-nested':
      return [
        { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ids },
        ...ids.map(id => ({ id, type: 'list', data: { text: texts[id], style: 'unordered', depth: 1 }, parent: 'box' })),
        OUT,
      ];
    case 'table-cell':
      return [
        P('a', 'above'),
        { id: 'box', type: 'table', data: { withHeadings: false, content: [[{ blocks: ids }, { blocks: ['z'] }]] }, content: [...ids, 'z'] },
        ...kids('box'),
        P('z', 'other cell', 'box'),
        OUT,
      ];
    case 'database-row-page':
      return [
        { id: 'db', type: 'database', content: ['box'], data: { title: 'Tasks', schema: SCHEMA, views: [VIEW('v1')], activeViewId: 'v1' } },
        { id: 'box', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' }, content: ids },
        ...kids('box'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${name}`);
  }
};

const SCHEMA = [{ id: 't', name: 'Name', type: 'title', position: 'a0' }];
const VIEW = (id: string): Record<string, unknown> => ({ id, name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] });

/** Puts `blocks` (roots only get the parent) inside the container of `name`. */
const place = (name: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (name) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${name}`);
  }
};

const databaseBlocks = (): OutputBlockData[] => [
  { id: 'db', type: 'database', content: ['r1', 'r2'], data: { title: 'Tasks', schema: SCHEMA, views: [VIEW('v1')], activeViewId: 'v1' } },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta' }, position: 'a1' } },
];

/** A custom tool whose data holds items[]; its import turns lines into items. */
class MultiItem {
  public static get toolbox(): { title: string; icon: string } {
    return { title: 'Multi', icon: '<svg></svg>' };
  }

  public static get conversionConfig(): { export: (d: { items: { content: string }[] }) => string; import: (s: string) => { items: { content: string }[] } } {
    return {
      export: data => data.items.map(item => item.content).join('\n'),
      import: text => ({ items: text.split('\n').map(content => ({ content })) }),
    };
  }

  private data: { items: { content: string }[] };

  constructor({ data }: { data?: { items?: { content: string }[] } }) {
    this.data = { items: data?.items ?? [{ content: '' }] };
  }

  public render(): HTMLElement {
    const el = document.createElement('div');

    el.textContent = this.data.items.map(item => item.content).join(' / ');

    return el;
  }

  public save(): { items: { content: string }[] } {
    return this.data;
  }
}

const MULTI_CONFIG = { tools: { ...ALL_TOOLS, multi: MultiItem } };

const TURN_INTO_TYPE: Record<string, string> = {
  'header-2': 'header',
  'toggle-header-2': 'header',
  quote: 'quote',
  'bulleted-list': 'list',
  code: 'code',
  callout: 'callout',
  toggle: 'toggle',
};

// Multi-block Delete (UI-13, UI-14, UI-15) is in exact-ui-1.spec.ts, driven by a real selection.
describe('UI part 1: block menu actions undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no layout; pointer handlers ask what is under the press.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    if (booted !== undefined) {
      mod(booted).blockSettings.close();
    }
    await booted?.destroy();
    booted = undefined;
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  describe('UI-1 Turn into, single block', () => {
    for (const c of ['top', 'toggle', 'callout', 'column', 'tab', 'list-nested', 'database-row-page']) {
      it(`UI-1 turn into heading 2 (${c})`, async () => {
        const b = await boot(ctx(c));

        if (c === 'database-row-page') {
          await openRowPage(b);
        }

        const { before, after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', 'header-2']));

        expect(typeOf(after, 'c1')).toBe('header');
        expect(dataOf(after, 'c1').level).toBe(2);
        expect(typeOf(after, 'c2')).toBe(typeOf(before, 'c2'));
      });
    }
    for (const target of ['quote', 'bulleted-list', 'code', 'callout', 'toggle']) {
      for (const c of ['top', 'toggle', 'column']) {
        it(`UI-1 turn into ${target} (${c})`, async () => {
          const b = await boot(ctx(c));

          const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', target]));

          expect(typeOf(after, 'c1')).toBe(TURN_INTO_TYPE[target]);
          expect(typeOf(after, 'c2')).toBe('paragraph');
        });
      }
    }
  });

  describe('UI-2 Turn into toggle heading adopts the following section', () => {
    for (const c of ['top', 'column', 'callout', 'toggle']) {
      it(`UI-2 heading to toggle heading 2 (${c})`, async () => {
        const b = await boot(place(c, [
          { id: 'hx', type: 'header', data: { text: 'Section', level: 2 } },
          P('p-after', 'after'),
          P('p-more', 'more'),
        ]));

        const { after } = await expectExactUndo(b, menuAction(b, 'hx', ['convert-to', 'toggle-header-2']));

        expect(dataOf(after, 'hx').isToggleable).toBe(true);
        expect(JSON.stringify(after.saved)).toContain('"isToggleable":true');
      });
    }
  });

  describe('UI-3 Turn into on a multi-block selection', () => {
    for (const c of ['top', 'toggle', 'callout', 'column']) {
      it(`UI-3 two blocks to heading 2 (${c})`, async () => {
        const b = await boot(ctx(c, true));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', 'header-2'], ['c2']));

        expect([typeOf(after, 'c1'), typeOf(after, 'c2'), typeOf(after, 'c3')]).toEqual(['header', 'header', 'paragraph']);
      });
    }
    // A cell's Turn into menu lists no heading (table-restrictions.ts).
    it('UI-3 two blocks to a bulleted list (table-cell)', async () => {
      const b = await boot(ctx('table-cell', true));

      const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', 'bulleted-list'], ['c2']));

      expect([typeOf(after, 'c1'), typeOf(after, 'c2'), typeOf(after, 'c3')]).toEqual(['list', 'list', 'paragraph']);
    });
    for (const target of ['bulleted-list', 'toggle-header-2', 'quote']) {
      it(`UI-3 three blocks to ${target} (top)`, async () => {
        const b = await boot(ctx('top', true));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', target], ['c2', 'c3']));

        expect(['c1', 'c2', 'c3'].map(id => typeOf(after, id))).toEqual(Array(3).fill(TURN_INTO_TYPE[target]));
        expect(typeOf(after, 'out')).toBe('paragraph');
      });
    }
  });

  describe('UI-4 multi-block Turn into a tool that merges items', () => {
    for (const c of ['top', 'column']) {
      it(`UI-4 three paragraphs merge into one multi-item block (${c})`, async () => {
        const b = await boot(ctx(c, true), MULTI_CONFIG);

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', 'multi'], ['c2', 'c3']));

        expect(savedOf(after).filter(bl => bl.type === 'multi').map(bl => bl.data)).toEqual([
          { items: [{ content: 'first' }, { content: 'second' }, { content: 'third' }] },
        ]);
        expect(JSON.stringify(after.saved)).toContain('"type":"multi"');
      });
    }
  });

  describe('UI-4 blocks that go into one, with children', () => {
    const N = (id: string, content: string[] = [], parent?: string): OutputBlockData =>
      ({ ...P(id, id, parent), ...(content.length > 0 ? { content } : {}) });
    const treeOf = (snap: { saved: unknown }): Array<[string, string | null]> => savedOf(snap).map(bl => [bl.id, bl.parent ?? null]);

    /** Merges `ids`, and gives the snapshots and the removals the host heard of, in order. The first is replaced: it is told as removed too. */
    const merge = async (blocks: OutputBlockData[], ids: string[]): Promise<{
      before: { saved: unknown }; after: { saved: unknown }; removed: Array<[string, unknown]>;
    }> => {
      const removed: Array<[string, unknown]> = [];
      const heard = { on: true };
      const b = await boot(blocks, {
        ...MULTI_CONFIG,
        onChange: (_api: unknown, change: CustomEvent<{ target: { id: string }; index?: number }> | Array<CustomEvent<{ target: { id: string }; index?: number }>>) => {
          for (const event of [change].flat()) {
            if (heard.on && event.type === 'block-removed') {
              removed.push([event.detail.target.id, event.detail.index]);
            }
          }
        },
      });
      const act = menuAction(b, ids[0], ['convert-to', 'multi'], ids.slice(1));
      const { before, after } = await expectExactUndo(b, async () => {
        await act();
        // The host hears late: a change is told up to 400 ms after it.
        await new Promise<void>(resolve => setTimeout(resolve, 700));
        heard.on = false;
      });

      return { before, after, removed };
    };

    it('two blocks next to each other leave their unselected children in place', async () => {
      const { after, removed } = await merge([
        N('c1'), N('a', ['a1', 'a2']), N('a1', [], 'a'), N('a2', [], 'a'), N('b', ['b1']), N('b1', [], 'b'), OUT,
      ], ['c1', 'a', 'b']);

      expect(treeOf(after)).toEqual([['c1', null], ['a1', null], ['a2', null], ['b1', null], ['out', null]]);
      expect(dataOf(after, 'c1')).toEqual({ items: [{ content: 'c1' }, { content: 'a' }, { content: 'b' }] });
      expect(removed.map(([id]) => id)).toEqual(['c1', 'a', 'b']);
    });

    it('a child that stays keeps its own children, inside a callout too', async () => {
      const { after } = await merge([
        { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'a', 'z'] },
        N('c1', [], 'box'), N('a', ['a1'], 'box'), N('a1', ['a2'], 'a'), N('a2', [], 'a1'), N('z', [], 'box'), OUT,
      ], ['c1', 'a']);

      expect(treeOf(after)).toEqual([['box', null], ['c1', 'box'], ['a1', 'box'], ['a2', 'a1'], ['z', 'box'], ['out', null]]);
    });

    it('a parent and its child selected together keep the child as a block', async () => {
      const { after } = await merge([N('c1'), N('a', ['a1']), N('a1', [], 'a'), OUT], ['c1', 'a', 'a1']);

      expect(treeOf(after)).toEqual([['c1', null], ['a1', null], ['out', null]]);
      expect(dataOf(after, 'c1')).toEqual({ items: [{ content: 'c1' }, { content: 'a' }] });
    });

    it('a parent that is the first block, with its selected child', async () => {
      const { after, removed } = await merge([N('a', ['a1']), N('a1', [], 'a'), N('b'), OUT], ['a', 'a1', 'b']);

      expect(savedOf(after).map(bl => bl.id)).toEqual(['a', 'a1', 'out']);
      expect(dataOf(after, 'a')).toEqual({ items: [{ content: 'a' }, { content: 'b' }] });
      expect(removed.map(([id]) => id)).toEqual(['a', 'b']);
    });

    it('a container and a block deep inside it, without the one between them', async () => {
      const { after, removed } = await merge([
        N('c1'), { id: 'a', type: 'toggle', data: { text: 'a', isOpen: true }, content: ['m'] },
        N('m', ['g'], 'a'), N('g', [], 'm'), N('d'), OUT,
      ], ['c1', 'a', 'g', 'd']);

      expect(treeOf(after)).toEqual([['c1', null], ['out', null]]);
      expect(dataOf(after, 'c1')).toEqual({ items: ['c1', 'a', 'g', 'd'].map(content => ({ content })) });
      expect(removed.map(([id]) => id)).toEqual(['c1', 'a', 'd']);
    });

    it('the host hears of each block first to last, at the place it had then', async () => {
      const { removed } = await merge([N('c1'), N('c2'), N('c3'), N('c4'), OUT], ['c1', 'c2', 'c3', 'c4']);

      expect(removed).toEqual([['c1', 0], ['c2', 1], ['c3', 1], ['c4', 1]]);
    });

    it('many lines of a cell save the table and write the document as often as few', async () => {
      const workOf = async (count: number): Promise<{ saves: number; writes: number }> => {
        const ids = Array.from({ length: count }, (_, index) => `l${index}`);
        const b = await boot([
          { id: 'box', type: 'table', data: { withHeadings: false, content: [[{ blocks: ids }, { blocks: ['z'] }]] }, content: [...ids, 'z'] },
          ...ids.map(id => N(id, [], 'box')), N('z', [], 'box'), OUT,
        ], MULTI_CONFIG);
        const yjs = b.editor.module.yjsManager as unknown as { removeBlock: (id: string) => void; removeBlocks: (ids: string[]) => void };
        const save = vi.spyOn(Table.prototype, 'save');
        const writes = [vi.spyOn(yjs, 'removeBlock'), vi.spyOn(yjs, 'removeBlocks')];

        await menuAction(b, ids[0], ['convert-to', 'multi'], ids.slice(1))();
        await settle();
        const work = { saves: save.mock.calls.length, writes: writes.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };

        expect((await b.editor.save()).blocks.map(bl => bl.id)).toEqual(['box', ids[0], 'z', 'out']);
        vi.restoreAllMocks();
        mod(b).blockSettings.close();
        await b.destroy();
        booted = undefined;

        return work;
      };
      const few = await workOf(3);

      expect(few.writes).toBeGreaterThan(0);
      expect(await workOf(12)).toEqual(few);
    });
  });

  describe('UI-5 Turn into explodes items into separate blocks', () => {
    it('UI-5 multi-item block to paragraphs (top)', async () => {
      const b = await boot([
        P('a', 'above'),
        { id: 'm', type: 'multi', data: { items: [{ content: 'one' }, { content: 'two' }, { content: 'three' }] } },
        OUT,
      ], MULTI_CONFIG);

      const { after } = await expectExactUndo(b, menuAction(b, 'm', ['convert-to', 'paragraph']));

      expect(['one', 'two', 'three'].map(text => withText(after, text))).toEqual([1, 1, 1]);
      expect(JSON.stringify(after.saved)).not.toContain('"type":"multi"');
    });
  });

  describe('UI-6 Turn into columns on a multi-block selection', () => {
    for (const c of ['top', 'toggle', 'callout']) {
      it(`UI-6 two blocks into columns (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['convert-to', 'turn-into-columns'], ['c2']));

        const columnOf = (id: string): string | undefined => typeOf(after, savedOf(after).find(bl => bl.id === id)?.parent ?? '');

        expect([columnOf('c1'), columnOf('c2'), columnOf('out')]).toEqual(['column', 'column', undefined]);
        expect(JSON.stringify(after.saved)).toContain('"type":"column_list"');
      });
    }
  });

  describe('UI-7 Duplicate a single block', () => {
    for (const c of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell', 'list-nested']) {
      it(`UI-7 duplicate (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['duplicate']));

        expect([withText(after, 'first'), withText(after, 'second')]).toEqual([2, 1]);
      });
    }
  });

  describe('UI-8 Duplicate a block with children or followers', () => {
    for (const c of ['top', 'column', 'callout', 'toggle']) {
      it(`UI-8 duplicate a toggle with children (${c})`, async () => {
        const b = await boot(place(c, [
          { id: 'tg', type: 'toggle', data: { text: 'Inner', isOpen: true }, content: ['k1', 'k2'] },
          P('k1', 'kid one', 'tg'),
          P('k2', 'kid two', 'tg'),
        ]));

        const { after } = await expectExactUndo(b, menuAction(b, 'tg', ['duplicate']));

        expect([withText(after, 'Inner'), withText(after, 'kid one'), withText(after, 'kid two')]).toEqual([2, 2, 2]);
      });
    }
    it('UI-8 duplicate a list item with a flat-indent follower (top)', async () => {
      const b = await boot([
        { id: 'L', type: 'list', data: { text: 'parent', style: 'unordered' } },
        { id: 'F', type: 'list', data: { text: 'follower', style: 'unordered', depth: 1 } },
        OUT,
      ]);

      const { after } = await expectExactUndo(b, menuAction(b, 'L', ['duplicate']));

      expect([withText(after, 'parent'), withText(after, 'outside')]).toEqual([2, 1]);
    });
  });

  describe('UI-9 Duplicate a database with or without content', () => {
    for (const c of ['top', 'column', 'toggle']) {
      for (const row of ['duplicate-with-content', 'duplicate-without-content']) {
        it(`UI-9 ${row} (${c})`, async () => {
          const b = await boot(place(c, databaseBlocks()));

          const { after } = await expectExactUndo(b, menuAction(b, 'db', ['duplicate', row]));

          expect(savedOf(after).filter(bl => bl.type === 'database')).toHaveLength(2);
        });
      }
    }
  });

  describe('UI-10 Duplicate on a multi-block selection', () => {
    for (const c of ['top', 'column', 'toggle']) {
      it(`UI-10 duplicate two selected blocks (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['duplicate'], ['c2']));

        expect([withText(after, 'first'), withText(after, 'second'), withText(after, 'outside')]).toEqual([2, 2, 1]);
      });
    }
  });

  describe('UI-11 Delete a single block', () => {
    for (const c of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell', 'list-nested']) {
      it(`UI-11 delete (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['delete']));

        expect([hasId(after, 'c1'), hasId(after, 'out')]).toEqual([false, true]);
      });
    }
    for (const c of ['toggle', 'callout', 'column', 'table-cell']) {
      it(`UI-11 delete the only child (${c})`, async () => {
        const blocks = ctx(c).filter(bl => bl.id !== 'c2').map(bl => ({
          ...bl,
          ...(bl.content === undefined ? {} : { content: bl.content.filter(id => id !== 'c2') }),
          ...(bl.type === 'table' ? { data: { withHeadings: false, content: [[{ blocks: ['c1'] }, { blocks: ['z'] }]] } } : {}),
        }));
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, menuAction(b, 'c1', ['delete']));

        expect([hasId(after, 'c1'), hasId(after, 'out')]).toEqual([false, true]);
      });
    }
  });

  describe('UI-20 text color on a paragraph', () => {
    for (const c of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
      it(`UI-20 text color red (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'c1');
          await swatch('textColor', 'red');
        });

        expect([dataOf(after, 'c1').textColor, dataOf(after, 'c2').textColor]).toEqual(['red', undefined]);
        expect(JSON.stringify(after.saved)).toContain('"textColor":"red"');
      });
    }
  });

  describe('UI-21 background color on a paragraph', () => {
    for (const c of ['top', 'toggle', 'callout', 'column']) {
      it(`UI-21 background blue (${c})`, async () => {
        const b = await boot(ctx(c));

        const { after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'c1');
          await swatch('backgroundColor', 'blue');
        });

        expect([dataOf(after, 'c1').backgroundColor, dataOf(after, 'c2').backgroundColor]).toEqual(['blue', undefined]);
        expect(JSON.stringify(after.saved)).toContain('"backgroundColor":"blue"');
      });
    }
  });

  describe('UI-22 Default swatch clears a set color', () => {
    for (const c of ['top', 'column']) {
      it(`UI-22 default clears red (${c})`, async () => {
        const blocks = ctx(c).map(bl => (bl.id === 'c1' ? { ...bl, data: { text: 'first', textColor: 'red' } } : bl));
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'c1');
          await swatch('textColor', 'default');
        });

        expect(hasId(after, 'c1')).toBe(true);
        expect(dataOf(after, 'c1').textColor).toBeUndefined();
        expect(JSON.stringify(after.saved)).not.toContain('"textColor":"red"');
      });
    }
  });

  describe('UI-24 Color on a heading', () => {
    for (const c of ['top', 'toggle', 'column']) {
      it(`UI-24 heading text color (${c})`, async () => {
        const b = await boot(place(c, [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }]));

        const { after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'hx');
          await swatch('textColor', 'green');
        });

        expect(dataOf(after, 'hx').textColor).toBe('green');
      });
    }
  });

  describe('UI-25 Color on a toggle or toggle heading', () => {
    for (const c of ['top', 'column']) {
      it(`UI-25 toggle with children background (${c})`, async () => {
        const b = await boot(place(c, [
          { id: 'tg', type: 'toggle', data: { text: 'Inner', isOpen: true }, content: ['k1'] },
          P('k1', 'kid', 'tg'),
        ]));

        const { after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'tg');
          await swatch('backgroundColor', 'yellow');
        });

        expect(dataOf(after, 'tg').backgroundColor).toBe('yellow');
      });
    }
    it('UI-25 toggle heading with children text color (header-toggle)', async () => {
      const b = await boot([
        { id: 'th', type: 'header', data: { text: 'Toggle head', level: 2, isToggleable: true, isOpen: true }, content: ['k1'] },
        P('k1', 'kid', 'th'),
        OUT,
      ]);

      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'th');
        await swatch('textColor', 'purple');
      });

      expect(dataOf(after, 'th').textColor).toBe('purple');
    });
  });

  describe('UI-26 Color on a table of contents', () => {
    it('UI-26 toc text color (top)', async () => {
      const b = await boot([
        { id: 'toc', type: 'toc', data: {} },
        { id: 'h1', type: 'header', data: { text: 'One', level: 2 } },
        { id: 'h2', type: 'header', data: { text: 'Two', level: 3 } },
        OUT,
      ]);

      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'toc');
        await swatch('textColor', 'blue');
      });

      expect(dataOf(after, 'toc').textColor).toBe('blue');
    });
  });

  describe('UI-27 Color on a page block', () => {
    it('UI-27 page text color (top)', async () => {
      const b = await boot([{ id: 'pg', type: 'page', data: { pageId: 'sub' } }, OUT]);

      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'pg');
        await swatch('textColor', 'orange');
      });

      expect(dataOf(after, 'pg').textColor).toBe('orange');
    });
  });
});
