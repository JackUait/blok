import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData, BlokConfig } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Undo exactness, area KB part 3 (KB-57..KB-84): forward Delete, Tab and
 * Shift+Tab (single block, block selections, flat lists, table exit), deletes
 * and type-over on a block selection, and the turn-into shortcuts. Gestures
 * that need native editing, a clipboard or a text drag are in
 * test/playwright/tests/undo-audit/exact-kb-3.spec.ts.
 */

type AnyRecord = Record<string, unknown>;

interface Modules {
  blockManager: { currentBlock: Block | undefined; getBlockById: (id: string) => Block | undefined };
  blockSelection: { selectBlock: (block: Block) => void };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** The block's own first editable, not one of a nested child. */
const editableOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const own = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable]:not([contenteditable="false"])'))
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

const KEY_CODES: Record<string, number> = { Enter: 13, Backspace: 8, Delete: 46, Tab: 9 };

/** A key the way a user presses it with the caret in block `id`. */
const press = async (b: Booted, id: string, offset: number | 'end', key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const el = editableOf(b, id);

  mod(b).blockManager.currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...init }));
  // Tool key handlers are async (list depth, convert, merge).
  await settle();
  await settle();
};

/** Block-selects `ids` (no text range), then sends `init` from `target` ('body' or a block id). */
const selectAndKey = async (b: Booted, ids: string[], target: string, init: KeyboardEventInit): Promise<void> => {
  for (const id of ids) {
    mod(b).blockSelection.selectBlock(blockOf(b, id));
  }
  window.getSelection()?.removeAllRanges();
  const el = target === 'body' ? document.body : editableOf(b, target);

  el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  await settle();
  await settle();
};

const withParent = (blocks: OutputBlockData[], parent: string): OutputBlockData[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: OutputBlockData[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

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
};

type SavedBlock = { id: string; type: string; parent?: string; content?: string[]; data: AnyRecord };
const saved = (blocks: unknown[]): SavedBlock[] => blocks as SavedBlock[];
const byId = (blocks: unknown[], id: string): SavedBlock | undefined => saved(blocks).find(x => x.id === id);

const H = (id: string, text: string, extra: AnyRecord = {}): OutputBlockData => ({ id, type: 'header', data: { text, level: 2, ...extra } });
const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
/** `id` with children `kids` (already parented to it). */
const withKids = (block: OutputBlockData, kids: string[]): OutputBlockData => ({ ...block, content: kids });

const TAB: KeyboardEventInit = { key: 'Tab', code: 'Tab', keyCode: 9 };
const SHIFT_TAB: KeyboardEventInit = { ...TAB, shiftKey: true };

describe('undo exactness, KB part 3: Delete, Tab, block selection keys, shortcuts', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Partial<BlokConfig> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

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

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    it(`KB-57 Delete at the end of a block merges the next heading into it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'one'), H('h', 'two')]));
      const { after } = await expectExactUndo(b, () => press(b, 'a', 'end', 'Delete'));

      expect(byId(after.saved, 'h')).toBeUndefined();
      expect(JSON.stringify(byId(after.saved, 'a')?.data)).toContain('onetwo');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-58 Delete at the end of a block removes an empty next block (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'one'), P('b', ''), P('c', 'three')]));
      const { after } = await expectExactUndo(b, () => press(b, 'a', 'end', 'Delete'));

      expect(byId(after.saved, 'b')).toBeUndefined();
    });
  }

  it('KB-59 Delete in an empty top-level block pulls the next heading text up (top)', async () => {
    const b = await boot(CONTAINERS.top([P('a', ''), H('h', 'Head')]));
    const { after } = await expectExactUndo(b, () => press(b, 'a', 0, 'Delete'));

    expect(byId(after.saved, 'h')).toBeUndefined();
    expect(byId(after.saved, 'a')?.type).toBe('paragraph');
    expect(JSON.stringify(byId(after.saved, 'a')?.data)).toContain('Head');
  });

  for (const ctx of ['toggle', 'callout', 'column']) {
    it(`KB-60 Delete in an empty container child with a previous sibling removes it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('x1', 'X'), P('y1', ''), P('z1', 'Z')]));
      const { after } = await expectExactUndo(b, () => press(b, 'y1', 0, 'Delete'));

      expect(byId(after.saved, 'y1')).toBeUndefined();
    });
  }

  for (const ctx of ['top', 'toggle', 'header-toggle', 'callout', 'list-nested', 'tab']) {
    it(`KB-61 Tab nests a block under the preceding sibling (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'A'), P('b', 'B')]));
      const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Tab', TAB));

      expect(byId(after.saved, 'b')?.parent).toBe('a');
    });
  }

  const KB61_TARGETS: Array<[string, OutputBlockData[]]> = [
    ['an open toggle', [withKids({ id: 'a', type: 'toggle', data: { text: 'T', isOpen: true } }, ['k']), P('k', 'kid', 'a'), P('b', 'B')]],
    // Tab opens a closed toggle as personal view state and undo leaves it open
    // (keyboardNavigation.ts revealAndRestoreCaret). With a child already inside,
    // that child shows as un-hidden after undo, so these targets start empty.
    ['a closed toggle', [{ id: 'a', type: 'toggle', data: { text: 'T' } }, P('b', 'B')]],
    ['a closed toggle heading', [H('a', 'TH', { isToggleable: true }), P('b', 'B')]],
    ['a list item', [L('a', 'item'), P('b', 'B')]],
  ];

  for (const [name, kids] of KB61_TARGETS) {
    it(`KB-61 Tab nests a block under ${name} (top)`, async () => {
      const b = await boot(CONTAINERS.top(kids));
      const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Tab', TAB));

      expect(byId(after.saved, 'b')?.parent).toBe('a');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'list-nested']) {
    it(`KB-62 Shift+Tab outdents a nested block and adopts its following siblings (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([withKids(P('a', 'A'), ['b', 'c']), P('b', 'B', 'a'), P('c', 'C', 'a')]));
      const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Tab', SHIFT_TAB));

      expect(byId(after.saved, 'c')?.parent).toBe('b');
      expect(byId(after.saved, 'b')?.parent).not.toBe('a');
    });
  }

  it('KB-63 Shift+Tab on a flat-depth list item outdents it and its descendant (top)', async () => {
    const b = await boot(CONTAINERS.top([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 2 })]));
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Tab', SHIFT_TAB));

    expect(byId(after.saved, 'b')?.data.depth ?? 0).toBe(0);
  });

  it('KB-63 Tab on a flat-depth list item indents it (top)', async () => {
    const b = await boot(CONTAINERS.top([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 1 })]));
    const { before, after } = await expectExactUndo(b, () => press(b, 'c', 0, 'Tab', TAB));

    expect(after.saved).not.toEqual(before.saved);
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-64 Tab with several paragraphs selected nests them under the anchor (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'A'), P('b', 'B'), P('c', 'C')]));
      const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', TAB));

      expect(byId(after.saved, 'b')?.parent).toBe('a');
    });
  }

  for (const ctx of ['top', 'toggle']) {
    it(`KB-65 Shift+Tab with several nested paragraphs selected outdents them (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([withKids(P('a', 'A'), ['b', 'c', 'd']), P('b', 'B', 'a'), P('c', 'C', 'a'), P('d', 'D', 'a')]));
      const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', SHIFT_TAB));

      expect(byId(after.saved, 'b')?.parent).not.toBe('a');
    });
  }

  it('KB-66 Tab with several list items selected nests them structurally (top)', async () => {
    const b = await boot(CONTAINERS.top([L('a', 'A'), L('b', 'B'), L('c', 'C')]));
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', TAB));

    expect(byId(after.saved, 'b')?.parent).toBe('a');
  });

  it('KB-67 Shift+Tab with a structural and a flat list item selected outdents both (top)', async () => {
    const b = await boot(CONTAINERS.top([withKids(L('a', 'A'), ['b']), L('b', 'B', {}, 'a'), L('c', 'C', { depth: 1 })]));
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', SHIFT_TAB));

    expect(byId(after.saved, 'b')?.parent).toBeUndefined();
  });

  // Both paths run: b leaves a2 for a (not root, so the flat filter skips it) and flat c drops to depth 0.
  it('KB-67 Shift+Tab with a deep structural and a flat list item selected outdents both (top)', async () => {
    const b = await boot(CONTAINERS.top([
      withKids(L('a', 'A'), ['a2']),
      withKids(L('a2', 'A2', {}, 'a'), ['b']),
      L('b', 'B', {}, 'a2'),
      L('c', 'C', { depth: 1 }),
    ]));
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', SHIFT_TAB));

    expect(byId(after.saved, 'b')?.parent).toBe('a');
    expect(byId(after.saved, 'c')?.data.depth ?? 0).toBe(0);
  });

  it('KB-67 Shift+Tab outdents two structural list children, one storing depth 1 (list-nested)', async () => {
    const b = await boot(CONTAINERS['list-nested']([withKids(L('a', 'A'), ['b']), L('b', 'B', {}, 'a'), L('c', 'C', { depth: 1 })]));
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', SHIFT_TAB));

    expect(byId(after.saved, 'b')?.parent).toBe('box');
  });

  it('KB-68 Tab with a list item and a paragraph selected (top)', async () => {
    const b = await boot(CONTAINERS.top([P('a', 'A'), L('b', 'B'), P('c', 'C')]));
    const { before, after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'body', TAB));

    expect(after.saved).not.toEqual(before.saved);
  });

  it('KB-68 Shift+Tab with a flat list item and a nested paragraph selected (top)', async () => {
    const b = await boot(CONTAINERS.top([withKids(P('a', 'A'), ['c']), P('c', 'C', 'a'), L('b', 'B', { depth: 1 })]));
    const { before, after } = await expectExactUndo(b, () => selectAndKey(b, ['c', 'b'], 'body', SHIFT_TAB));

    expect(after.saved).not.toEqual(before.saved);
  });

  it('KB-70 Tab in the last table cell creates a block after the table (table-cell)', async () => {
    const blocks = CONTAINERS['table-cell']([P('c00', 'A1')]).filter(x => x.id !== 'out');
    const b = await boot(blocks);
    const { before, after } = await expectExactUndo(b, () => press(b, 'c11', 'end', 'Tab', TAB));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    it(`KB-71 Backspace on block-selected blocks with focus inside a block (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'A'), P('b', 'B'), P('c', 'C')]));
      const { after } = await expectExactUndo(b, () => selectAndKey(b, ['b', 'c'], 'b', { key: 'Backspace', code: 'Backspace', keyCode: 8 }));

      expect(byId(after.saved, 'b')).toBeUndefined();
      expect(byId(after.saved, 'c')).toBeUndefined();
    });
  }

  it('KB-71 Delete on every block selected inserts a replacement block (top)', async () => {
    const b = await boot([P('a', 'A'), P('b', 'B')]);
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['a', 'b'], 'a', { key: 'Delete', code: 'Delete', keyCode: 46 }));

    expect(byId(after.saved, 'a')).toBeUndefined();
    expect(byId(after.saved, 'b')).toBeUndefined();
  });

  it('KB-72 Backspace with every block selected and focus on body (top)', async () => {
    const b = await boot([P('a', 'A'), P('b', 'B'), P('c', 'C')]);
    const { after } = await expectExactUndo(b, () => selectAndKey(b, ['a', 'b', 'c'], 'body', { key: 'Backspace', code: 'Backspace', keyCode: 8 }));

    expect(byId(after.saved, 'a')).toBeUndefined();
  });

  for (const ctx of ['column', 'toggle']) {
    it(`KB-72 Backspace with all container children selected and focus on body (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'A'), P('b', 'B')]));
      const { after } = await expectExactUndo(b, () => selectAndKey(b, ['a', 'b'], 'body', { key: 'Backspace', code: 'Backspace', keyCode: 8 }));

      expect(byId(after.saved, 'a')).toBeUndefined();
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    // RULES K2: a letter on a block selection does nothing and adds no step.
    it(`KB-74 a printable key over a block selection changes nothing (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'A'), P('b', 'B'), P('c', 'C')]));
      const before = await snapshot(b.editor, b.root);

      await selectAndKey(b, ['b', 'c'], 'b', { key: 'x', code: 'KeyX', keyCode: 88 });
      await settle();

      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    it(`KB-82 Cmd+Opt+2 turns a paragraph into a heading (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'text'), P('b', 'B')]));
      const { after } = await expectExactUndo(b, () => press(b, 'a', 2, 'Digit2', { key: '2', code: 'Digit2', metaKey: true, altKey: true }));

      expect(byId(after.saved, 'a')?.type).toBe('header');
    });
  }

  it('KB-82 Cmd+Opt+2 in a table cell changes nothing and adds no step (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('a', 'text'), P('b', 'B')]));
    const before = await snapshot(b.editor, b.root);

    await press(b, 'a', 2, 'Digit2', { key: '2', code: 'Digit2', metaKey: true, altKey: true });
    await settle();
    expect(await snapshot(b.editor, b.root)).toEqual(before);
    expect(b.editor.history.canUndo()).toBe(false);
  });

  it('KB-83 Cmd+Opt+0 turns a heading into text (top)', async () => {
    const b = await boot(CONTAINERS.top([H('h', 'H'), P('b', 'B')]));
    const { after } = await expectExactUndo(b, () => press(b, 'h', 1, 'Digit0', { key: '0', code: 'Digit0', metaKey: true, altKey: true }));

    expect(byId(after.saved, 'h')?.type).toBe('paragraph');
  });

  it('KB-83 Cmd+Opt+0 turns a toggle heading with a child into text (header-toggle)', async () => {
    const b = await boot([
      withKids(H('h', 'Section', { isToggleable: true, isOpen: true }), ['k']),
      P('k', 'kid', 'h'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'h', 1, 'Digit0', { key: '0', code: 'Digit0', metaKey: true, altKey: true }));

    expect(byId(after.saved, 'h')?.type).toBe('paragraph');
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-84 Cmd+Shift+7 turns a paragraph into a to-do (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'text'), P('b', 'B')]));
      const { after } = await expectExactUndo(b, () => press(b, 'a', 2, 'Digit7', { key: '7', code: 'Digit7', metaKey: true, shiftKey: true }));

      expect(byId(after.saved, 'a')?.type).toBe('list');
    });
  }

  for (const [digit, style] of [['5', 'unordered'], ['6', 'ordered']]) {
    it(`KB-84 Cmd+Shift+${digit} turns a paragraph into a ${style} list (top)`, async () => {
      const b = await boot(CONTAINERS.top([P('a', 'text'), P('b', 'B')]));
      const { after } = await expectExactUndo(b, () => press(b, 'a', 2, `Digit${digit}`, { key: digit, code: `Digit${digit}`, metaKey: true, shiftKey: true }));

      expect(byId(after.saved, 'a')?.data.style).toBe(style);
    });
  }
});
