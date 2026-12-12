import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData, BlokConfig } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Undo exactness, area KB part 2 (KB-29..KB-56): Enter/Backspace/Delete paths
 * that Blok or a tool owns and preventDefaults. Each test sets the caret,
 * dispatches the keydown, and checks one undo restores the exact document.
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

/** The block's own first editable (code uses plaintext-only), not one of a nested child. */
const editableOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderAnywhere(b, id);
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

const KEY_CODES: Record<string, number> = { Enter: 13, Backspace: 8, Delete: 46 };

/** A key the way a user presses it with the caret in block `id`. */
const press = async (b: Booted, id: string, offset: number | 'end', key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const el = editableOf(b, id);

  bm(b).currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...init }));
  // Tool key handlers are async (toggle, list, convert, merge).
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
const byId = (blocks: unknown[], id: string): SavedBlock | undefined => saved(blocks).find(x => x.id === id);

const H = (id: string, text: string, extra: AnyRecord = {}): OutputBlockData => ({ id, type: 'header', data: { text, level: 2, ...extra } });
const Q = (id: string, text: string, extra: AnyRecord = {}): OutputBlockData => ({ id, type: 'quote', data: { text, ...extra } });
const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
const TODO = (id: string, text: string, checked = false, parent?: string): OutputBlockData =>
  L(id, text, { style: 'checklist', checked }, parent);

const isMac = (): boolean => /Mac/i.test(navigator.platform) || /Mac/i.test(navigator.userAgent);
const MOD: KeyboardEventInit = isMac() ? { metaKey: true } : { ctrlKey: true };

describe('undo exactness, KB part 2: Enter, Backspace, Delete', () => {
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

  it('KB-29 Enter on an empty flat-depth list item outdents it with its descendants (top)', async () => {
    const b = await boot([L('a', 'A'), L('b', '', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Enter'));

    expect(byId(after.saved, 'b')?.data.depth ?? 0).toBe(0);
  });

  for (const ctx of ['top', 'toggle']) {
    it(`KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([TODO('t1', 'Task'), P('c2', 'x')]));
      const { after } = await expectExactUndo(b, () => press(b, 't1', 2, 'Enter', MOD));

      expect(byId(after.saved, 't1')?.data.checked).toBe(true);
    });
  }

  it('KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (list-nested)', async () => {
    const b = await boot([
      { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['t1'] },
      TODO('t1', 'Task', false, 'box'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 't1', 2, 'Enter', MOD));

    expect(byId(after.saved, 't1')?.data.checked).toBe(true);
  });

  // The smallest form of the KB-29/30/54 redo red: no keyboard, one API update.
  it('KB-30 control: blocks.update that adds a key at its default value undoes and redoes exactly (top)', async () => {
    const b = await boot([TODO('t1', 'Task'), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, async () => {
      await api(b).update('t1', { text: 'Task', style: 'checklist', checked: true, depth: 0 });
    });

    expect(byId(after.saved, 't1')?.data.checked).toBe(true);
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-33 Shift+Enter in a code block exits to a new paragraph below (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([{ id: 'code', type: 'code', data: { code: 'let a = 1', language: 'javascript' } }, P('c2', 'x')]));
      const { before, after } = await expectExactUndo(b, () => press(b, 'code', 'end', 'Enter', { shiftKey: true }));

      expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
    });
  }

  it('KB-35 Enter in the middle of a table-cell paragraph splits it (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('c1', 'onetwo')]));
    const { before, after } = await expectExactUndo(b, () => press(b, 'c1', 3, 'Enter'));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-35 Enter at the end of a table-cell paragraph inserts into the same cell (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('c1', 'one')]));
    const { before, after } = await expectExactUndo(b, () => press(b, 'c1', 'end', 'Enter'));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-36 Enter with focus on body and a current block inserts a default block (top)', async () => {
    const b = await boot([P('a', 'one'), P('b', 'two')]);
    const { before, after } = await expectExactUndo(b, async () => {
      bm(b).currentBlock = blockOf(b, 'a');
      (document.activeElement as HTMLElement | null)?.blur();
      window.getSelection()?.removeAllRanges();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
      await settle();
    });

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab', 'database-row-page']) {
    it(`KB-37 Backspace at a paragraph start merges into the previous paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'one'), P('c2', 'two')]));

      if (ctx === 'database-row-page') {
        (api(b).getById('db') as { call: Fn }).call('openRow', { rowId: 'box' });
        await settle();
      }
      const { after } = await expectExactUndo(b, () => press(b, 'c2', 0, 'Backspace'));

      expect(byId(after.saved, 'c2')).toBeUndefined();
      expect(JSON.stringify(byId(after.saved, 'c1')?.data)).toContain('onetwo');
    });
  }

  it('KB-37 Backspace merge of a paragraph that has Tab-nested children (top)', async () => {
    const b = await boot([
      P('c1', 'one'),
      { id: 'c2', type: 'paragraph', data: { text: 'two' }, content: ['k'] },
      P('k', 'kid', 'c2'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'c2', 0, 'Backspace'));

    expect(byId(after.saved, 'c2')).toBeUndefined();
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-38 Backspace below an empty paragraph removes the empty one (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => press(b, 'c2', 0, 'Backspace'));

      expect(byId(after.saved, 'c1')).toBeUndefined();
    });
  }

  it('KB-39 Backspace below an empty heading merges into it, heading wins (top)', async () => {
    const b = await boot(CONTAINERS.top([H('c1', ''), P('c2', 'two')]));
    const { after } = await expectExactUndo(b, () => press(b, 'c2', 0, 'Backspace'));

    expect(saved(after.saved).filter(x => x.type === 'header')).toHaveLength(1);
    expect(JSON.stringify(after.saved)).toContain('two');
    expect(byId(after.saved, 'c2')).toBeUndefined();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    it(`KB-40 Backspace in an empty block removes it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([H('c1', 'H'), P('c2', '')]));
      const { after } = await expectExactUndo(b, () => press(b, 'c2', 0, 'Backspace'));

      expect(byId(after.saved, 'c2')).toBeUndefined();
    });
  }

  for (const ctx of ['top', 'toggle']) {
    it(`KB-41 Backspace at a heading start merges it into the text above (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('b1', 'Alpha'), H('b2', 'Beta')]));
      const { after } = await expectExactUndo(b, () => press(b, 'b2', 0, 'Backspace'));

      expect(JSON.stringify(byId(after.saved, 'b1')?.data)).toContain('AlphaBeta');
    });
  }

  it('KB-41 Backspace merge of a heading that has a Tab-nested child (top)', async () => {
    const b = await boot([
      P('b1', 'Alpha'),
      { id: 'b2', type: 'header', data: { text: 'Beta', level: 2 }, content: ['k'] },
      P('k', 'kid', 'b2'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'b2', 0, 'Backspace'));

    expect(byId(after.saved, 'b2')).toBeUndefined();
    expect(byId(after.saved, 'k')).toBeDefined();
  });

  it('KB-42 Backspace at the start of the first block, a heading, turns it into a paragraph (top)', async () => {
    const b = await boot([H('h', 'Title', { level: 3 }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => press(b, 'h', 0, 'Backspace'));

    expect(byId(after.saved, 'h')?.type ?? saved(after.saved)[0].type).toBe('paragraph');
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-42 Backspace at a heading start below a list item turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([L('c0', 'above'), H('h', 'Title', { level: 3 })]));
      const { after } = await expectExactUndo(b, () => press(b, 'h', 0, 'Backspace'));

      expect(saved(after.saved).some(x => x.type === 'header' && x.id !== 'box')).toBe(false);
    });

    it(`KB-42 Backspace at a quote start turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c0', 'above'), Q('q', 'Said', { size: 'large' })]));
      const { after } = await expectExactUndo(b, () => press(b, 'q', 0, 'Backspace'));

      expect(saved(after.saved).some(x => x.type === 'quote')).toBe(false);
    });
  }

  for (const ctx of ['top', 'toggle']) {
    it(`KB-43 second Backspace deletes the divider the first one selected (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([{ id: 'd', type: 'divider', data: {} }, P('c2', 'text')]));
      const { after } = await expectExactUndo(b, async () => {
        await press(b, 'c2', 0, 'Backspace');
        const el = editableOf(b, 'c2');

        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
        await settle();
        await settle();
      });

      expect(byId(after.saved, 'd')).toBeUndefined();
    });
  }

  it('KB-44 Backspace at the start of the first block joins its text into the page title (top)', async () => {
    const b = await boot([P('a', 'body'), P('b', 'x')], { pageTitle: true });
    const { after } = await expectExactUndo(b, () => press(b, 'a', 0, 'Backspace'));

    expect(byId(after.saved, 'a')).toBeUndefined();
    expect(JSON.stringify(after.model.page)).toContain('body');
  });

  it('KB-45 Backspace at the start of the first Tab-nested child outdents it (top)', async () => {
    const b = await boot([
      { id: 'a', type: 'paragraph', data: { text: 'A' }, content: ['b', 'c'] },
      P('b', 'B', 'a'),
      P('c', 'C', 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Backspace'));

    expect(byId(after.saved, 'b')?.parent).toBeUndefined();
  });

  it('KB-45 Backspace at the start of the first child Tab-nested under a list item (list-nested)', async () => {
    const b = await boot([
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b', 'c'] },
      P('b', 'B', 'a'),
      P('c', 'C', 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Backspace'));

    expect(byId(after.saved, 'b')?.parent).toBeUndefined();
  });

  for (const ctx of ['toggle', 'header-toggle']) {
    it(`KB-46 Backspace at the start of a non-empty first toggle child moves it out (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('x', 'X'), P('y', 'Y')]));
      const { after } = await expectExactUndo(b, () => press(b, 'x', 0, 'Backspace'));

      expect(byId(after.saved, 'x')?.parent).toBeUndefined();
    });

    it(`KB-47 Backspace in an empty first toggle child with a next sibling removes it (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('x', ''), P('y', 'Y')]));
      const { after } = await expectExactUndo(b, () => press(b, 'x', 0, 'Backspace'));

      expect(byId(after.saved, 'x')).toBeUndefined();
    });
  }

  it('KB-48 Backspace in the empty sole child of a callout turns the callout into a paragraph (callout)', async () => {
    const b = await boot([
      P('a', 'above'),
      { id: 'co', type: 'callout', data: { emoji: '💡', textColor: 'red', backgroundColor: 'blue' }, content: ['y'] },
      P('y', '', 'co'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'y', 0, 'Backspace'));

    expect(saved(after.saved).some(x => x.type === 'callout')).toBe(false);
  });

  it('KB-49 Backspace in the empty sole child of a column collapses the column (column)', async () => {
    const b = await boot(CONTAINERS.column([P('c1', '')]));
    const { after } = await expectExactUndo(b, () => press(b, 'c1', 0, 'Backspace'));

    expect(byId(after.saved, 'box')).toBeUndefined();
  });

  // handleDelete returns on `nextBlock.parentId !== currentBlock.parentId` before the
  // collapse branch, and a sole child's next block is always in another parent.
  it('KB-49 Delete in the empty sole child of a column changes nothing (column)', async () => {
    const b = await boot(CONTAINERS.column([P('c1', '')]));
    const before = await snapshot(b.editor, b.root);

    await press(b, 'c1', 0, 'Delete');
    b.editor.module.yjsManager.stopCapturing();

    expect(await snapshot(b.editor, b.root)).toEqual(before);
    expect(b.editor.history.canUndo()).toBe(false);
  });

  const toggleWithChild = (open: boolean): OutputBlockData[] => [
    { id: 't', type: 'toggle', data: { text: 'T', isOpen: open }, content: ['k'] },
    P('k', 'kid', 't'),
    P('out', 'outside'),
  ];

  it('KB-50 Backspace at an open toggle title start turns it into a paragraph (toggle)', async () => {
    const b = await boot(toggleWithChild(true));
    const { after } = await expectExactUndo(b, () => press(b, 't', 0, 'Backspace'));

    expect(byId(after.saved, 't')?.type).toBe('paragraph');
    expect(byId(after.saved, 'k')?.parent).toBe('t');
  });

  it('KB-50 Backspace at a closed toggle title start turns it into a paragraph (toggle)', async () => {
    const b = await boot(toggleWithChild(false));
    const { after } = await expectExactUndo(b, () => press(b, 't', 0, 'Backspace'));

    expect(byId(after.saved, 't')?.type).toBe('paragraph');
  });

  it('KB-50 Backspace at a nested toggle title start turns it into a paragraph (toggle)', async () => {
    const b = await boot([
      { id: 'outer', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: ['t'] },
      { id: 't', type: 'toggle', data: { text: 'T', isOpen: true }, parent: 'outer', content: ['k'] },
      P('k', 'kid', 't'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 't', 0, 'Backspace'));

    expect(byId(after.saved, 't')?.type).toBe('paragraph');
  });

  it('KB-51 Backspace in an empty toggle heading makes it a plain heading (header-toggle)', async () => {
    const b = await boot([
      { id: 'h', type: 'header', data: { text: '', level: 2, isToggleable: true, isOpen: true }, content: ['k'] },
      P('k', 'kid', 'h'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'h', 0, 'Backspace'));

    expect(byId(after.saved, 'h')?.data.isToggleable).not.toBe(true);
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`KB-52 Backspace at a top-level list item start turns it into a paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([L('l1', 'A'), L('l2', 'B')]));
      const { after } = await expectExactUndo(b, () => press(b, 'l2', 0, 'Backspace'));

      expect(saved(after.saved).filter(x => x.type === 'list').map(x => x.id)).toEqual(['l1']);
      expect(saved(after.saved).some(x => x.type === 'paragraph' && JSON.stringify(x.data).includes('"B"'))).toBe(true);
    });
  }

  it('KB-52 Backspace at an ordered item start renumbers the items after it (top)', async () => {
    const b = await boot(CONTAINERS.top([
      L('l1', 'A', { style: 'ordered' }),
      L('l2', 'B', { style: 'ordered' }),
      L('l3', 'C', { style: 'ordered' }),
      L('l4', 'D', { style: 'ordered' }),
    ]));
    const { after } = await expectExactUndo(b, () => press(b, 'l2', 0, 'Backspace'));

    expect(saved(after.saved).filter(x => x.type === 'list').map(x => x.id)).toEqual(['l1', 'l3', 'l4']);
    expect(saved(after.saved).some(x => x.type === 'paragraph' && JSON.stringify(x.data).includes('"B"'))).toBe(true);
  });

  it('KB-53 Backspace at a structurally nested list item start outdents it (list-nested)', async () => {
    const b = await boot([
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b'] },
      L('b', 'B', {}, 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Backspace'));

    expect(byId(after.saved, 'b')?.parent).toBeUndefined();
  });

  it('KB-54 Backspace at a flat-depth list item start decrements depth with descendants (top)', async () => {
    const b = await boot([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Backspace'));

    expect(byId(after.saved, 'b')?.data.depth ?? 0).toBe(0);
  });

  it('KB-56 Backspace merges the second paragraph of a table cell into the first (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('p1', 'one'), P('p2', 'two')]));
    const { after } = await expectExactUndo(b, () => press(b, 'p2', 0, 'Backspace'));

    expect(byId(after.saved, 'p2')).toBeUndefined();
    expect(JSON.stringify(byId(after.saved, 'p1')?.data)).toContain('onetwo');
  });

  it('KB-56 Backspace at the start of the first block of a cell changes nothing (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('p1', 'one'), P('p2', 'two')]));
    const before = await snapshot(b.editor, b.root);

    await press(b, 'c01', 0, 'Backspace');
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(after).toEqual(before);
    expect(b.editor.history.canUndo()).toBe(false);
  });
});
