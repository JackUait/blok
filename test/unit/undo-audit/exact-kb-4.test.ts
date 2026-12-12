import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "KB-87 Cmd+D on a selected database copies it titled \" (1)\" (top)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Undo exactness, area KB part 4 (KB-85..KB-104): block move and duplicate
 * shortcuts, and markdown shortcuts. The marker text is loaded with the
 * document and only the last keystroke's input event is dispatched, so each
 * conversion is one undo step here. Real typing from an empty block is in
 * test/playwright/tests/undo-audit/exact-kb-4.spec.ts.
 */

type AnyRecord = Record<string, unknown>;

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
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

const key = (target: EventTarget, init: KeyboardEventInit): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
};

/** Caret in block `id`, then the keydown from its editable. */
const keyInBlock = (b: Booted, id: string, init: KeyboardEventInit): void => {
  const el = editableOf(b, id);

  mod(b).blockManager.currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, 'end');
  key(el, init);
};

/** Block-selects the ids, drops the text selection and sends the keydown from body. */
const keyOnSelection = (b: Booted, ids: string[], init: KeyboardEventInit): void => {
  for (const id of ids) {
    mod(b).blockSelection.selectBlock(blockOf(b, id));
  }
  window.getSelection()?.removeAllRanges();
  key(document.body, init);
};

const MOVE_UP: KeyboardEventInit = { key: 'ArrowUp', code: 'ArrowUp', metaKey: true, shiftKey: true };
const MOVE_DOWN: KeyboardEventInit = { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true };
// Same modifier set as CORE-78 in exact-core-3.test.ts.
const DUPLICATE: KeyboardEventInit = { key: 'd', code: 'KeyD', keyCode: 68, metaKey: true, ctrlKey: true };
const DUPLICATE_BARE: KeyboardEventInit = { key: 'D', code: 'KeyD', keyCode: 68, metaKey: true, ctrlKey: true, shiftKey: true };

/**
 * The browser has already written `data` into the editable (the fixture holds
 * it); this sends the input event that follows, with the caret after it.
 */
const typed = async (b: Booted, id: string, offset: number | 'end', data: string): Promise<void> => {
  const el = editableOf(b, id);

  mod(b).blockManager.currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data, bubbles: true }));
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
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  // Blocks Tab-nested under a list item.
  'list-nested': kids => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  // Blocks Tab-nested under a paragraph.
  'paragraph-nested': kids => [
    { ...P('box', 'Parent'), content: topIds(kids) },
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
const typeOf = (blocks: unknown[], id: string): string | undefined => saved(blocks).find(x => x.id === id)?.type;

const T = (id: string, text: string, content: string[]): OutputBlockData =>
  ({ id, type: 'toggle', data: { text, isOpen: true }, content });
const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });

describe('undo exactness, KB part 4: move, duplicate, markdown', () => {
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

  // Containers are covered by CORE-42 (exact-core-2.test.ts); these move past a subtree.
  exactIt('KB-85 Cmd+Shift+Down moves a block past an open toggle with a child (top)', async () => {
    const b = await boot([P('a', 'alpha'), T('t', 'Fold', ['k']), P('k', 'kid', 't'), P('c', 'gamma')]);
    const { before, after } = await expectExactUndo(b, () => keyInBlock(b, 'a', MOVE_DOWN));

    expect(after.saved).not.toEqual(before.saved);
  });

  exactIt('KB-85 Cmd+Shift+Up moves a block past an open toggle with a child (top)', async () => {
    const b = await boot([P('a', 'alpha'), T('t', 'Fold', ['k']), P('k', 'kid', 't'), P('c', 'gamma')]);
    const { before, after } = await expectExactUndo(b, () => keyInBlock(b, 'c', MOVE_UP));

    expect(after.saved).not.toEqual(before.saved);
  });

  exactIt('KB-85 Cmd+Shift+Up moves a block past a list item with a nested item (list-nested)', async () => {
    const b = await boot([P('a', 'alpha'), { ...L('l1', 'one'), content: ['l2'] }, L('l2', 'two', {}, 'l1'), P('c', 'gamma')]);
    const { before, after } = await expectExactUndo(b, () => keyInBlock(b, 'c', MOVE_UP));

    expect(after.saved).not.toEqual(before.saved);
  });

  // CORE-43 covers the group move up.
  exactIt('KB-86 Cmd+Shift+Down moves a two-block selection as a group (top)', async () => {
    const b = await boot([P('a', 'a'), P('b', 'b'), P('c', 'c'), P('d', 'd')]);
    const { after } = await expectExactUndo(b, () => keyOnSelection(b, ['b', 'c'], MOVE_DOWN));

    expect(saved(after.saved).map(x => x.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  exactIt('KB-86 Cmd+Shift+Down moves a two-block selection as a group (toggle)', async () => {
    const b = await boot(CONTAINERS.toggle([P('c1', 'one'), P('c2', 'two'), P('c3', 'three')]));
    const { before, after } = await expectExactUndo(b, () => keyOnSelection(b, ['c1', 'c2'], MOVE_DOWN));

    expect(after.saved).not.toEqual(before.saved);
  });

  // CORE-78 covers Cmd+D on a paragraph in top, toggle, callout, column.
  exactIt('KB-87 Cmd+D on a toggle title duplicates the toggle with its child (top)', async () => {
    const b = await boot([T('t', 'Fold', ['k']), P('k', 'kid', 't'), P('out', 'outside')]);
    const { before, after } = await expectExactUndo(b, async () => {
      keyInBlock(b, 't', DUPLICATE);
      await settle();
      await settle();
    });

    expect(after.saved.length).toBe(before.saved.length + 2);
  });

  exactIt('KB-87 Cmd+D with two blocks selected duplicates both (top)', async () => {
    const b = await boot([P('a', 'alpha'), P('b', 'beta'), P('out', 'outside')]);
    const { before, after } = await expectExactUndo(b, async () => {
      keyOnSelection(b, ['a', 'b'], DUPLICATE);
      await settle();
      await settle();
    });

    expect(after.saved.length).toBe(before.saved.length + 2);
  });

  exactIt('KB-87 Cmd+D on a paragraph in an open row page (database-row-page)', async () => {
    const b = await boot(CONTAINERS['database-row-page']([P('c1', 'one'), P('c2', 'two')]));

    // The caret can only be in c1 while its row page is open.
    (b.editor.blocks.getById('db') as { call: (m: string, a: unknown) => void }).call('openRow', { rowId: 'box' });
    await settle();
    const { before, after } = await expectExactUndo(b, async () => {
      keyInBlock(b, 'c1', DUPLICATE);
      await settle();
      await settle();
    });

    expect(after.saved.length).toBe(before.saved.length + 1);
  });

  exactIt('KB-87 Cmd+D on a selected database copies it titled " (1)" (top)', async () => {
    const b = await boot([P('a', 'alpha'), ...CONTAINERS['database-row-page']([P('c1', 'one')])]);
    const { before, after } = await expectExactUndo(b, async () => {
      keyOnSelection(b, ['db'], DUPLICATE);
      await settle();
      await settle();
    });

    expect(after.saved.length).toBeGreaterThan(before.saved.length);
    expect(JSON.stringify(after.saved)).toContain('Tasks (1)');
  });

  // Only a tool with contentBlockIds (the database) has content to leave out; block/index.ts hasContentBlocks.
  exactIt('KB-88 Cmd+Shift+D on a selected toggle does nothing and records no step (top)', async () => {
    const b = await boot([T('t', 'Fold', ['k1', 'k2']), P('k1', 'kid one', 't'), P('k2', 'kid two', 't'), P('out', 'outside')]);
    const before = await snapshot(b.editor, b.root);

    keyOnSelection(b, ['t'], DUPLICATE_BARE);
    await settle();
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    expect((await snapshot(b.editor, b.root)).saved).toEqual(before.saved);
    expect(b.editor.history.canUndo()).toBe(false);
  });

  exactIt('KB-88 Cmd+Shift+D on a selected database copies it without rows (top)', async () => {
    const b = await boot([P('a', 'alpha'), ...CONTAINERS['database-row-page']([P('c1', 'one')])]);
    const { before, after } = await expectExactUndo(b, async () => {
      keyOnSelection(b, ['db'], DUPLICATE_BARE);
      await settle();
      await settle();
    });

    expect(after.saved.length).toBe(before.saved.length + 1);
    expect(JSON.stringify(after.saved)).toContain('Tasks (1)');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    exactIt(`KB-90 "# " turns a paragraph into a heading (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '# rest'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

      expect(typeOf(after.saved, 'c1')).toBe('header');
    });
  }

  exactIt('KB-90 "### " turns an empty paragraph into a level 3 heading (top)', async () => {
    const b = await boot(CONTAINERS.top([P('c1', '### '), P('c2', 'two')]));
    const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', ' '));

    expect(saved(after.saved).find(x => x.id === 'c1')?.data.level).toBe(3);
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    exactIt(`KB-91 ">## " turns a paragraph into a toggle heading (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '&gt;## Head'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 4, ' '));

      expect(saved(after.saved).find(x => x.id === 'c1')?.data.isToggleable).toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    exactIt(`KB-92 "> " turns a paragraph into a toggle (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '&gt; Fold'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

      expect(typeOf(after.saved, 'c1')).toBe('toggle');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    exactIt(`KB-93 "- " turns a paragraph into a bulleted list (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '- item'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

      expect(typeOf(after.saved, 'c1')).toBe('list');
    });
  }

  for (const marker of ['*', '+']) {
    exactIt(`KB-93 "${marker} " turns a paragraph into a bulleted list (top)`, async () => {
      const b = await boot(CONTAINERS.top([P('c1', `${marker} `), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', ' '));

      expect(typeOf(after.saved, 'c1')).toBe('list');
    });
  }

  for (const marker of ['5.', '1.', '5)', 'a.', 'i.']) {
    exactIt(`KB-94 "${marker} " turns a paragraph into an ordered list (top)`, async () => {
      const b = await boot(CONTAINERS.top([P('c1', `${marker} item`), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', marker.length + 1, ' '));

      expect(saved(after.saved).find(x => x.id === 'c1')?.data.style).toBe('ordered');
    });
  }

  for (const ctx of ['toggle', 'table-cell']) {
    exactIt(`KB-94 "5. " turns a paragraph into a list starting at 5 (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '5. item'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 3, ' '));

      expect(saved(after.saved).find(x => x.id === 'c1')?.data.start).toBe(5);
    });
  }

  for (const [marker, ctx] of [['[]', 'top'], ['[x]', 'top'], ['[x]', 'toggle']] as const) {
    exactIt(`KB-95 "${marker} " turns a paragraph into a to-do (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', `${marker} task`), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', marker.length + 1, ' '));

      expect(saved(after.saved).find(x => x.id === 'c1')?.data.style).toBe('checklist');
    });
  }

  exactIt('KB-96 "- " in a large quote turns it into a list (top)', async () => {
    const b = await boot(CONTAINERS.top([{ id: 'c1', type: 'quote', data: { text: '- said', size: 'large' } }, P('c2', 'two')]));
    const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

    expect(typeOf(after.saved, 'c1')).toBe('list');
  });

  for (const ctx of ['paragraph-nested', 'list-nested', 'toggle']) {
    exactIt(`KB-97 "- " in a nested paragraph keeps its place (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '- item'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

      expect(typeOf(after.saved, 'c1')).toBe('list');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    exactIt(`KB-98 '" ' turns a paragraph into a quote (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '" said'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

      expect(typeOf(after.saved, 'c1')).toBe('quote');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    exactIt(`KB-99 the third backtick turns a paragraph into a code block (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '```'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', '`'));

      expect(typeOf(after.saved, 'c1')).toBe('code');
    });
  }

  exactIt('KB-99 "``` " with text after it turns a paragraph into a code block (top)', async () => {
    const b = await boot(CONTAINERS.top([P('c1', '``` let a'), P('c2', 'two')]));
    const { after } = await expectExactUndo(b, () => typed(b, 'c1', 4, ' '));

    expect(typeOf(after.saved, 'c1')).toBe('code');
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    exactIt(`KB-100 "\u2014-" turns a paragraph into a divider and a new paragraph (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', '\u2014-'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', '-'));

      expect(typeOf(after.saved, 'c1')).toBe('divider');
    });
  }

  exactIt('KB-100 "---" turns a paragraph into a divider (top)', async () => {
    const b = await boot(CONTAINERS.top([P('c1', '---'), P('c2', 'two')]));
    const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', '-'));

    expect(typeOf(after.saved, 'c1')).toBe('divider');
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    exactIt(`KB-101 "--" becomes an em dash (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'Note --'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 7, '-'));

      expect(JSON.stringify(after.saved)).toContain('Note \u2014');
    });
  }

  // Saved text is rich-text runs: the inner text becomes its own run with marks.
  const INLINE: Array<[string, string, string]> = [
    ['**b**', '*', '"text":"b","marks"'],
    ['*i*', '*', '"text":"i","marks"'],
    ['_i_', '_', '"text":"i","marks"'],
    ['`c`', '`', '"text":"c","marks"'],
    ['~s~', '~', '"text":"s","marks"'],
    ['***bi***', '*', '"text":"bi","marks"'],
  ];

  for (const [text, data, html] of INLINE) {
    exactIt(`KB-102 inline markdown ${text} (top)`, async () => {
      const b = await boot(CONTAINERS.top([P('c1', `x ${text}`), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', data));

      expect(JSON.stringify(after.saved)).toContain(html);
    });
  }

  for (const ctx of ['toggle', 'callout', 'table-cell', 'list-nested']) {
    exactIt(`KB-102 inline markdown **b** (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'x **b**'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', '*'));

      expect(JSON.stringify(after.saved)).toContain('"text":"b","marks":{"bold":true}');
    });
  }

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    exactIt(`KB-103 [label](url) becomes a link (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('c1', 'see [a](https://x.io)'), P('c2', 'two')]));
      const { after } = await expectExactUndo(b, () => typed(b, 'c1', 'end', ')'));

      expect(JSON.stringify(after.saved)).toContain('"href":"https://x.io"');
    });
  }

  exactIt('KB-104 "- " in a table cell turns the cell paragraph into a list (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('c1', '- item')]));
    const { after } = await expectExactUndo(b, () => typed(b, 'c1', 2, ' '));

    expect(typeOf(after.saved, 'c1')).toBe('list');
  });

  exactIt('KB-104 "# " in a table cell stays text and records no step (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('c1', '# item')]));
    const before = await snapshot(b.editor, b.root);

    await typed(b, 'c1', 2, ' ');
    b.editor.module.yjsManager.stopCapturing();

    expect(await snapshot(b.editor, b.root)).toEqual(before);
    expect(b.editor.history.canUndo()).toBe(false);
  });
});
