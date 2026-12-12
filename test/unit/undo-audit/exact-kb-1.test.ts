import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Undo exactness, area KB part 1 (KB-10..KB-28): Enter in every place Blok or a
 * tool owns it. Each test sets the caret, dispatches the keydown Blok handles,
 * and checks one undo restores the exact document.
 */

type Fn = (...a: unknown[]) => unknown;
type AnyRecord = Record<string, unknown>;

const bm = (b: Booted): { currentBlock: Block | undefined; getBlockById: (id: string) => Block | undefined } =>
  (b.editor.module as unknown as AnyRecord).blockManager as never;
const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;

const blockOf = (b: Booted, id: string): Block => {
  const found = bm(b).getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const holderAnywhere = (b: Booted, id: string): HTMLElement => {
  const inRoot = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  return inRoot ?? holderOf(document.body, id);
};

/** The block's own first editable, not one of a nested child. */
const editableOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderAnywhere(b, id);
  const own = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(el => el.closest('[data-blok-id]') === holder);

  if (own === undefined) {
    throw new Error(`no editable in ${id}`);
  }

  return own;
};

/** Collapsed caret at `offset` characters into `el`, or at its end. */
const placeCaret = (el: HTMLElement, offset: number | 'end'): void => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    texts.push(node as Text);
  }
  const range = document.createRange();
  const total = texts.reduce((sum, t) => sum + t.length, 0);
  const target = offset === 'end' ? total : offset;

  if (texts.length === 0) {
    range.setStart(el, 0);
  } else {
    let left = target;
    const hit = texts.find(t => {
      if (left <= t.length) {
        return true;
      }
      left -= t.length;

      return false;
    }) ?? texts[texts.length - 1];

    range.setStart(hit, Math.min(left, hit.length));
  }
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

/** Enter the way a user presses it with the caret in block `id`. */
const pressEnter = async (b: Booted, id: string, offset: number | 'end', init: KeyboardEventInit = {}): Promise<void> => {
  const el = editableOf(b, id);

  bm(b).currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...init }));
  // Tool Enter handlers are async (toggle, list, toggle heading).
  await settle();
  await settle();
};

const withParent = (blocks: OutputBlockData[], parent: string): OutputBlockData[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: OutputBlockData[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

const DB_DATA = {
  title: 'Tasks',
  schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
  views: [{ id: 'view-1', name: 'List', type: 'list', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
  activeViewId: 'view-1',
};

/** Puts `kids` (blocks with no parent) inside a container, with a root block `out` after it. */
const CONTAINERS: Record<string, (kids: OutputBlockData[]) => OutputBlockData[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  'header-toggle': kids => [
    { id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    P('out', 'outside'),
  ],
  // Blocks Tab-nested under a list item.
  'list-nested': kids => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  // All kids in cell (0,0) of a 2x2 table.
  'table-cell': kids => {
    const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
    const content = [
      [{ blocks: topIds(kids), id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('before', 'before'),
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: [...topIds(kids), ...others.map(o => o.id ?? '')] },
      ...withParent(kids, 'tbl'),
      ...others,
      P('out', 'outside'),
    ];
  },
  'database-row-page': kids => [
    { id: 'db', type: 'database', data: DB_DATA, content: ['box', 'row2'] },
    { id: 'box', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'prop-title': 'Card one' } }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'row2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { 'prop-title': 'Card two' } } },
    P('out', 'outside'),
  ],
};

type SavedBlock = { id: string; type: string; parent?: string; data: AnyRecord };
const saved = (blocks: unknown[]): SavedBlock[] => blocks as SavedBlock[];

const H = (id: string, text: string, extra: AnyRecord = {}): OutputBlockData => ({ id, type: 'header', data: { text, level: 2, ...extra } });
const Q = (id: string, text: string): OutputBlockData => ({ id, type: 'quote', data: { text } });
const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });

describe('undo exactness, KB part 1: Enter', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab', 'list-nested', 'database-row-page']) {
    it(`KB-10 Enter in the middle of a paragraph splits it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'onetwo'), P('c2', 'x')]));

      if (ctx === 'database-row-page') {
        (api(b).getById('db') as { call: Fn }).call('openRow', { rowId: 'box' });
        await settle();
      }
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 3));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });

    it(`KB-11 Enter at the end of a paragraph inserts a block below (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'one'), P('c2', 'two')]));

      if (ctx === 'database-row-page') {
        (api(b).getById('db') as { call: Fn }).call('openRow', { rowId: 'box' });
        await settle();
      }
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 'end'));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    it(`KB-12 Enter at the start of a non-empty block inserts one above (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'one'), P('c2', 'text')]));
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'c2', 0));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-13 Enter in the middle of a heading splits, tail is a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([H('c1', 'HeadTail'), P('c2', 'x')]));
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 4));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });

    it(`KB-13 Enter in the middle of a quote splits, tail is a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([Q('c1', 'QuoteTail'), P('c2', 'x')]));
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 5));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });

    it(`KB-14 Enter on an empty heading turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c0', 'above'), H('c1', ''), P('c2', 'x')]));
      const { after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 0));

      expect(saved(after.saved).some(x => x.type === 'header')).toBe(false);
    });

    it(`KB-14 Enter on an empty quote turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c0', 'above'), Q('c1', ''), P('c2', 'x')]));
      const { after } = await expectExactUndo(b, () => pressEnter(b, 'c1', 0));

      expect(saved(after.saved).some(x => x.type === 'quote')).toBe(false);
    });
  }

  it('KB-15 Enter on an empty Tab-nested block outdents it and adopts its next sibling (top)', async () => {
    const b = await boot([
      { id: 'a', type: 'paragraph', data: { text: 'A' }, content: ['b', 'c'] },
      P('b', '', 'a'),
      P('c', 'C', 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'b', 0));

    expect(saved(after.saved).find(x => x.id === 'b')?.parent).toBeUndefined();
  });

  it('KB-15 Enter on an empty block Tab-nested under a list item (list-nested)', async () => {
    const b = await boot([
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b', 'c'] },
      P('b', '', 'a'),
      P('c', 'C', 'a'),
      P('out', 'outside'),
    ]);
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'b', 0));

    expect(after.saved).not.toEqual(before.saved);
  });

  it('KB-16 Enter on the empty last child of a callout with other children exits it (callout)', async () => {
    const b = await boot(CONTAINERS.callout([P('x', 'text'), P('y', '')]));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'y', 0));

    expect(saved(after.saved).find(x => x.id === 'y')?.parent).toBeUndefined();
  });

  it('KB-17 Enter on the empty sole child of a callout inserts a block after it (callout)', async () => {
    const b = await boot(CONTAINERS.callout([P('y', '')]));
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'y', 0));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-17 Enter on the empty sole child of a callout inside a column (column)', async () => {
    const b = await boot(CONTAINERS.column([
      { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['y'] },
      P('y', '', 'co'),
    ]));
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'y', 0));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  for (const ctx of ['toggle', 'column', 'tab']) {
    it(`KB-18 Enter on the empty last child keeps the new line inside (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'one'), P('y', '')]));
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'y', 0));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });
  }

  const toggleHeading = (open: boolean, text = 'Head'): OutputBlockData[] => [
    { id: 'h', type: 'header', data: { text, level: 2, isToggleable: true, isOpen: open }, content: ['k1', 'k2'] },
    P('k1', 'child one', 'h'),
    P('k2', 'child two', 'h'),
    P('out', 'outside'),
  ];

  it('KB-19 Enter at the end of an open toggle heading adds its last child (header-toggle)', async () => {
    const b = await boot(toggleHeading(true));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'h', 'end'));

    expect(saved(after.saved).filter(x => x.parent === 'h')).toHaveLength(3);
  });

  it('KB-20 Enter at the end of a collapsed toggle heading adds a sibling after its subtree (header-toggle)', async () => {
    const b = await boot(toggleHeading(false));
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'h', 'end'));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-21 Enter in the middle of a toggle heading splits it (header-toggle)', async () => {
    const b = await boot(toggleHeading(true, 'HeadTail'));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'h', 4));

    expect(saved(after.saved).filter(x => x.type === 'header')).toHaveLength(2);
  });

  it('KB-22 Enter at the start of a toggle title inserts an empty block above (toggle)', async () => {
    const b = await boot([
      P('a', 'above'),
      { id: 't', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['k1'] },
      P('k1', 'child', 't'),
      P('out', 'outside'),
    ]);
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 't', 0));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-22 Enter at the start of a toggle heading inserts an empty block above (header-toggle)', async () => {
    const b = await boot([P('a', 'above'), ...toggleHeading(true)]);
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'h', 0));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  const toggleWith = (open: boolean, text: string): OutputBlockData[] => [
    { id: 't', type: 'toggle', data: { text, isOpen: open }, content: ['k1', 'k2'] },
    P('k1', 'child one', 't'),
    P('k2', 'child two', 't'),
    P('out', 'outside'),
  ];

  it('KB-23 Enter at the end of an open toggle title inserts its first child (toggle)', async () => {
    const b = await boot(toggleWith(true, 'Title'));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 't', 'end'));

    expect(saved(after.saved).filter(x => x.parent === 't')).toHaveLength(3);
  });

  it('KB-24 Enter in the middle of a toggle title splits the toggle (toggle)', async () => {
    const b = await boot(toggleWith(true, 'TitleTail'));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 't', 5));

    expect(saved(after.saved).filter(x => x.type === 'toggle')).toHaveLength(2);
  });

  it('KB-24 Enter at the end of a closed toggle title splits off an empty toggle (toggle)', async () => {
    const b = await boot(toggleWith(false, 'Title'));
    const { after } = await expectExactUndo(b, () => pressEnter(b, 't', 'end'));

    expect(saved(after.saved).filter(x => x.type === 'toggle')).toHaveLength(2);
  });

  const listItems = (parent?: string): OutputBlockData[] => [
    L('l1', 'A', { style: 'ordered' }, parent),
    L('l2', 'BC', { style: 'ordered' }, parent),
    L('l3', 'D', { style: 'ordered' }, parent),
  ];

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    it(`KB-25 Enter in the middle of a list item splits it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx](listItems()));
      const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'l2', 1));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });
  }

  it('KB-25 Enter in the middle of a Tab-nested list item splits it (list-nested)', async () => {
    const b = await boot([
      { id: 'l0', type: 'list', data: { text: 'Parent', style: 'ordered' }, content: ['l1', 'l2', 'l3'] },
      ...listItems('l0'),
      P('out', 'outside'),
    ]);
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'l2', 1));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-25 Enter in the middle of a Tab-nested list item that stores its depth (list-nested)', async () => {
    const b = await boot([
      { id: 'l0', type: 'list', data: { text: 'Parent', style: 'ordered' }, content: ['l1', 'l2', 'l3'] },
      L('l1', 'A', { style: 'ordered', depth: 1 }, 'l0'),
      L('l2', 'BC', { style: 'ordered', depth: 1 }, 'l0'),
      L('l3', 'D', { style: 'ordered', depth: 1 }, 'l0'),
      P('out', 'outside'),
    ]);
    const { before, after } = await expectExactUndo(b, () => pressEnter(b, 'l2', 1));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-26 Enter at the end of a checked to-do creates an unchecked to-do (top)', async () => {
    const b = await boot([L('d', 'Done', { style: 'checklist', checked: true }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'd', 'end'));
    const added = saved(after.saved).find(x => x.type === 'list' && x.id !== 'd');

    expect(added?.data.checked).toBe(false);
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-27 Enter on an empty list item turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([L('l1', 'A'), L('l2', '')]));
      const { after } = await expectExactUndo(b, () => pressEnter(b, 'l2', 0));

      expect(saved(after.saved).filter(x => x.type === 'list')).toHaveLength(1);
    });
  }

  it('KB-28 Enter on an empty Tab-nested list item outdents it (list-nested)', async () => {
    const b = await boot([
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b'] },
      L('b', '', { depth: 1 }, 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'b', 0));

    expect(saved(after.saved).find(x => x.id === 'b')?.parent).toBeUndefined();
  });

  it('KB-28 Enter on an empty Tab-nested list item with no stored depth outdents it (list-nested)', async () => {
    const b = await boot([
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b'] },
      L('b', '', {}, 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => pressEnter(b, 'b', 0));

    expect(saved(after.saved).find(x => x.id === 'b')?.parent).toBeUndefined();
  });
});
