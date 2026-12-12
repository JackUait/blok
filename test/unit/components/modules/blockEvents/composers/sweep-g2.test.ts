import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import type { OutputBlockData } from '../../../../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, settle, type Booted, type Snapshot } from '../../../../undo-audit/helpers/exactness';

/**
 * Insert entry points that pick a spot by flat index: the slash menu, the +
 * button (below, and Alt/Ctrl+click for above) and markdown shortcuts.
 * Each new block must land in the visible spot and container, its follow-up
 * line in the same container, nothing hidden, and undo in one exact step.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };

const at = (parent?: string): { parent?: string } => (parent === undefined ? {} : { parent });
const kids = (content?: string[]): { content?: string[] } => (content === undefined ? {} : { content });

const toggle = (id: string, content: string[], parent?: string, isOpen = false): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: id.toUpperCase(), ...(isOpen ? { isOpen } : {}) }, content, ...at(parent) });
const heading = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'header', data: { text: 'H', level: 2, isToggleable: true }, content, ...at(parent) });
const callout = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content, ...at(parent) });
const list = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...at(parent), ...kids(content) });
const Pk = (id: string, text: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, content, ...at(parent) });

const columns = (id: string, left: string[], right: string[], parent?: string): OutputBlockData[] => [
  { id, type: 'column_list', data: {}, content: [`${id}1`, `${id}2`], ...at(parent) },
  { id: `${id}1`, type: 'column', data: {}, parent: id, content: left },
  { id: `${id}2`, type: 'column', data: {}, parent: id, content: right },
];
const tabs = (id: string, first: string[], second: string[]): OutputBlockData[] => [
  { id, type: 'tabs', data: {}, content: [`${id}1`, `${id}2`] },
  { id: `${id}1`, type: 'tab', data: { title: 'Alpha' }, parent: id, content: first },
  { id: `${id}2`, type: 'tab', data: { title: 'Beta' }, parent: id, content: second },
];
const table = (id: string, cells: [string, string, string, string]): OutputBlockData => ({
  id,
  type: 'table',
  data: {
    withHeadings: false,
    withHeadingColumn: false,
    content: [
      [{ blocks: [cells[0]] }, { blocks: [cells[1]] }],
      [{ blocks: [cells[2]] }, { blocks: [cells[3]] }],
    ],
  },
  content: [...cells],
});
const database = (id: string, rows: Array<{ id: string; body?: string[] }>): OutputBlockData[] => [
  {
    id,
    type: 'database',
    data: {
      schema: [{ id: 'nm', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: rows.map(row => row.id),
  },
  ...rows.map((row, index) => ({
    id: row.id,
    type: 'database-row',
    parent: id,
    data: { properties: { nm: `Row ${index}` }, position: `a${index}` },
    ...kids(row.body),
  })),
];

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const find = (saved: unknown[], id: string): Saved | undefined => (saved as Saved[]).find(block => block.id === id);
const parentOf = (saved: unknown[], id: string): string | undefined => find(saved, id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] | undefined => find(saved, id)?.content;
const typeOf = (saved: unknown[], id: string): string | undefined => find(saved, id)?.type;
/** Ids in `after` that `before` did not have, in saved order. */
const added = (before: Snapshot, after: Snapshot): string[] => {
  const old = new Set(ids(before.model.blocks));

  return ids(after.model.blocks).filter(id => !old.has(id));
};

const holderIn = (id: string): HTMLElement => {
  const holder = document.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (holder === null) {
    throw new Error(`no holder for ${id}`);
  }

  return holder;
};

const concealed = (holder: Element): boolean => holder.closest('[hidden], .hidden') !== null;

const ownEditable = (id: string): HTMLElement => {
  const holder = holderIn(id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

const caretIn = (b: Booted, id: string, atEnd = false): HTMLElement => {
  const editable = ownEditable(id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(!atEnd);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);

  return editable;
};

/** "/" on a line. jsdom fires no input for the "/", so it never reaches the model: slash and pick are one step here. */
const slash = async (b: Booted, id: string): Promise<void> => {
  const editable = caretIn(b, id);

  editable.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
  await settle();
};

/** The newest toolbox entry with this name; popovers of earlier editors stay in the body. */
const toolboxItem = (name: string): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(
  `[data-blok-testid="toolbox-popover"] [data-blok-testid="popover-item"][data-blok-item-name="${name}"]`
)).at(-1);

const pick = async (name: string): Promise<void> => {
  const item = toolboxItem(name);

  if (item === undefined) {
    throw new Error(`no toolbox item ${name}`);
  }
  item.click();
  await settle();
  await settle();
};

interface ToolbarLike { moveAndOpen: (block: unknown) => void }

/** Hover a block, then click its + button. `above` holds Alt (mac) and Ctrl (win) on release. */
const plus = async (b: Booted, id: string, above = false): Promise<void> => {
  const block = b.editor.module.blockManager.getBlockById(id);

  (b.editor.module as unknown as { toolbar: ToolbarLike }).toolbar.moveAndOpen(block);
  const button = b.root.querySelector<HTMLElement>('[data-blok-testid="plus-button"]');

  if (button === null) {
    throw new Error('no plus button');
  }
  // Not bubbling: the body's rectangle selection needs elementFromPoint, which jsdom lacks.
  button.dispatchEvent(new MouseEvent('mousedown', { bubbles: false, cancelable: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, altKey: above, ctrlKey: above }));
  await settle();
};

/** Types `data` right after the line's text, as a markdown trigger. */
const typeAtEnd = async (b: Booted, id: string, data: string): Promise<void> => {
  const editable = caretIn(b, id, true);

  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data }));
  await settle();
};

interface Look {
  /** Concealed by itself or an ancestor, per block id, right after the action. */
  hidden: Map<string, boolean>;
  /** Block holding the caret right after the action. */
  caret: string | null;
}

const look = (): Look => {
  const hidden = new Map<string, boolean>();

  document.querySelectorAll<HTMLElement>('[data-blok-id]').forEach(holder => {
    hidden.set(holder.getAttribute('data-blok-id') ?? '', concealed(holder));
  });
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return { hidden, caret: element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null };
};

/** Runs the gesture through the exact-undo harness and records the look right after it. */
const run = async (
  b: Booted,
  action: () => Promise<void>,
  freshLoad = true
): Promise<{ before: Snapshot; after: Snapshot; tree: unknown[]; treeBefore: unknown[]; look: Look; added: string[] }> => {
  const seen: { look: Look } = { look: { hidden: new Map(), caret: null } };
  const result = await expectExactUndo(b, async () => {
    await action();
    await settle();
    seen.look = look();
  }, { freshLoad });

  // The model keeps empty lines; save() drops them.
  return {
    ...result,
    tree: result.after.model.blocks,
    treeBefore: result.before.model.blocks,
    look: seen.look,
    added: added(result.before, result.after),
  };
};

/** "/" then a toolbox pick, as one gesture. */
const slashPick = (b: Booted, id: string, name: string): ReturnType<typeof run> => run(b, async () => {
  await slash(b, id);
  await pick(name);
});

const COMMENT_TOOLS = { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } };

const openRow = async (b: Booted, rowId: string, bodyId: string): Promise<void> => {
  expect(concealed(holderIn(bodyId)), 'the row body starts hidden').toBe(true);
  b.root.querySelector(`[data-row-id="${rowId}"] [data-blok-database-table-open]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(concealed(holderIn(bodyId)), 'the row page opened').toBe(false);
};

describe('sweep G2: insert entry points next to containers', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config = {}): Promise<Booted> => {
    booted = await bootExact(blocks, config);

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

  describe('controls at the root', () => {
    it('G2-control-slash-divider-last: "/divider" on the last line adds a follow-up line at root', async () => {
      const b = await boot([P('a', 'a'), P('x', '')]);
      const out = await slashPick(b, 'x', 'divider');

      expect(out.added.map(id => typeOf(out.tree, id))).toEqual(['divider', 'paragraph']);
      expect(out.added.map(id => parentOf(out.tree, id))).toEqual([undefined, undefined]);
      expect(out.look.caret).toBe(out.added[1]);
    });

    it('G2-control-slash-divider-mid: "/divider" mid-document puts the caret on the next line', async () => {
      const b = await boot([P('x', ''), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'divider');

      expect(ids(out.tree)).toEqual([out.added[0], 'z']);
      expect(out.look.caret).toBe('z');
    });

    it('G2-control-slash-code-last: "/code" on the last line adds no follow-up line', async () => {
      const b = await boot([P('a', 'a'), P('x', '')]);
      const out = await slashPick(b, 'x', 'code');

      expect(out.added.map(id => typeOf(out.tree, id))).toEqual(['code']);
    });

    it('G2-control-slash-table-last: "/table" on the last line keeps every cell line in the table', async () => {
      const b = await boot([P('a', 'a'), P('x', '')]);
      const out = await slashPick(b, 'x', 'table');
      const tableId = out.added.find(id => typeOf(out.tree, id) === 'table') ?? '';

      expect(out.added.filter(id => id !== tableId).every(id => parentOf(out.tree, id) === tableId)).toBe(true);
    });
  });

  describe('slash menu', () => {
    it('G2-slash-divider-after-collapsed-toggle: divider and its follow-up line stay at root after the toggle subtree', async () => {
      const b = await boot([toggle('t', ['tk']), P('tk', 'kid', 't'), P('x', '')]);
      const out = await slashPick(b, 'x', 'divider');
      const [divider, follow] = out.added;

      expect(ids(out.tree)).toEqual(['t', 'tk', divider, follow]);
      expect(typeOf(out.tree, divider)).toBe('divider');
      expect(parentOf(out.tree, divider)).toBeUndefined();
      expect(parentOf(out.tree, follow)).toBeUndefined();
      expect(contentOf(out.tree, 't')).toEqual(['tk']);
      expect(out.look.hidden.get(divider)).toBe(false);
      expect(out.look.hidden.get(follow)).toBe(false);
      expect(out.look.caret).toBe(follow);
    });

    it('G2-slash-divider-after-collapsed-toggle-mid: the caret goes to the next visible line, not the hidden child', async () => {
      const b = await boot([toggle('t', ['tk']), P('tk', 'kid', 't'), P('x', ''), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'divider');
      const [divider] = out.added;

      expect(ids(out.tree)).toEqual(['t', 'tk', divider, 'z']);
      expect(parentOf(out.tree, divider)).toBeUndefined();
      expect(out.look.caret).toBe('z');
    });

    it('G2-slash-toggle-in-callout-last-child: the new toggle stays the callout\'s last line, visible', async () => {
      const b = await boot([callout('co', ['co1', 'x']), P('co1', 'one', 'co'), P('x', '', 'co'), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'toggle');
      const made = out.added.find(id => typeOf(out.tree, id) === 'toggle') ?? '';

      expect(parentOf(out.tree, made)).toBe('co');
      expect(contentOf(out.tree, 'co')).toEqual(['co1', made]);
      expect(out.added.every(id => id === made || parentOf(out.tree, id) === made)).toBe(true);
      expect(out.look.hidden.get(made)).toBe(false);
      expect(out.look.caret).toBe(made);
    });

    it('G2-slash-divider-last-in-callout-at-doc-end: the follow-up line stays in the callout', async () => {
      const b = await boot([callout('co', ['co1', 'x']), P('co1', 'one', 'co'), P('x', '', 'co')]);
      const out = await slashPick(b, 'x', 'divider');
      const [divider, follow] = out.added;

      expect(parentOf(out.tree, divider)).toBe('co');
      expect(follow, 'a follow-up line exists').toBeDefined();
      expect(parentOf(out.tree, follow)).toBe('co');
      expect(contentOf(out.tree, 'co')).toEqual(['co1', divider, follow]);
      expect(out.look.caret).toBe(follow);
    });

    it('G2-slash-table-in-column: the table and all its cell lines stay in the column', async () => {
      const b = await boot([...columns('cl', ['l', 'x'], ['r']), P('l', 'left', 'cl1'), P('x', '', 'cl1'), P('r', 'right', 'cl2'), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'table');
      const tableId = out.added.find(id => typeOf(out.tree, id) === 'table') ?? '';

      expect(parentOf(out.tree, tableId)).toBe('cl1');
      expect(contentOf(out.tree, 'cl1')).toEqual(['l', tableId]);
      expect(contentOf(out.tree, 'cl2')).toEqual(['r']);
      expect(out.added.filter(id => id !== tableId).every(id => parentOf(out.tree, id) === tableId)).toBe(true);
      expect(out.look.hidden.get(tableId)).toBe(false);
    });

    it('G2-slash-table-in-last-column-at-doc-end: nothing leaks to the root', async () => {
      const b = await boot([...columns('cl', ['l'], ['r', 'x']), P('l', 'left', 'cl1'), P('r', 'right', 'cl2'), P('x', '', 'cl2')]);
      const out = await slashPick(b, 'x', 'table');
      const tableId = out.added.find(id => typeOf(out.tree, id) === 'table') ?? '';

      expect(parentOf(out.tree, tableId)).toBe('cl2');
      expect(out.added.filter(id => parentOf(out.tree, id) === undefined)).toEqual([]);
    });

    it('G2-slash-columns-in-active-tab: the new columns and their lines stay in the open tab', async () => {
      const b = await boot([...tabs('tb', ['a1', 'x'], ['b1']), P('a1', 'alpha', 'tb1'), P('x', '', 'tb1'), P('b1', 'beta', 'tb2'), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'column_list-2');
      const listId = out.added.find(id => typeOf(out.tree, id) === 'column_list') ?? '';

      expect(parentOf(out.tree, listId)).toBe('tb1');
      expect(contentOf(out.tree, 'tb1')).toEqual(['a1', listId]);
      expect(contentOf(out.tree, 'tb2')).toEqual(['b1']);
      expect(out.added.filter(id => parentOf(out.tree, id) === undefined || parentOf(out.tree, id) === 'tb2')).toEqual([]);
      expect(out.added.every(id => out.look.hidden.get(id) === false)).toBe(true);
    });

    it('G2-slash-code-in-table-cell: code is offered in a cell (not restricted) and stays in that cell', async () => {
      const b = await boot([table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A', 'tbl'), P('c2', '', 'tbl'), P('c3', 'C', 'tbl'), P('c4', 'D', 'tbl'), P('z', 'z')]);
      const out = await run(b, async () => {
        await slash(b, 'c2');
        // Control: a restricted tool's entry reads as hidden here.
        expect(toolboxItem('header-2')?.getAttribute('data-blok-hidden'), 'header is hidden in a cell').toBe('true');
        expect(toolboxItem('code')?.hasAttribute('data-blok-hidden'), 'code is offered in a cell').toBe(false);
        await pick('code');
      });
      const codeId = out.added.find(id => typeOf(out.tree, id) === 'code') ?? '';
      const cells = (find(out.tree, 'tbl')?.data as { content: Array<Array<{ blocks: string[] }>> }).content;

      expect(parentOf(out.tree, codeId)).toBe('tbl');
      expect(cells[0][1].blocks).toContain(codeId);
      expect(out.added.filter(id => parentOf(out.tree, id) !== 'tbl')).toEqual([]);
      expect(ids(out.tree).at(-1)).toBe('z');
    });

    it('G2-slash-divider-row-page-last-line: the caret and follow-up line stay in the row page, never in the comment', async () => {
      const b = await boot([
        ...database('db', [{ id: 'r1', body: ['b1', 'b2', 'c1'] }]),
        P('b1', 'first', 'r1'),
        P('b2', '', 'r1'),
        { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
        P('z', 'z'),
      ], COMMENT_TOOLS);

      await openRow(b, 'r1', 'b1');
      const out = await slashPick(b, 'b2', 'divider');
      const [divider, follow] = out.added;

      expect(parentOf(out.tree, divider)).toBe('r1');
      expect(out.look.caret, 'the caret is in some line after the pick').not.toBeNull();
      expect(out.look.caret, 'the caret is not in the comment').not.toBe('c1');
      expect(out.look.hidden.get(out.look.caret ?? '')).toBe(false);
      expect(parentOf(out.tree, out.look.caret ?? '')).toBe('r1');
      expect(follow === undefined || parentOf(out.tree, follow) === 'r1').toBe(true);
      expect(find(out.tree, 'c1')).toEqual(find(out.treeBefore, 'c1'));
    });

    it('G2-slash-image-after-collapsed-heading: the image sits at root after the heading subtree; caret not hidden', async () => {
      const b = await boot([heading('h', ['hk']), P('hk', 'kid', 'h'), P('x', ''), P('z', 'z')]);
      const out = await slashPick(b, 'x', 'image');
      const [image] = out.added;

      expect(typeOf(out.tree, image)).toBe('image');
      expect(ids(out.tree)).toEqual(['h', 'hk', image, 'z']);
      expect(parentOf(out.tree, image)).toBeUndefined();
      expect(out.look.hidden.get(image)).toBe(false);
      expect(out.look.caret, 'the caret is in some line').not.toBeNull();
      expect(out.look.hidden.get(out.look.caret ?? '')).toBe(false);
    });
  });

  describe('+ button', () => {
    /** + then a header pick: placement right after the click, exact undo over both. */
    const plusThenHeader = async (b: Booted, id: string, above = false): Promise<{ out: Awaited<ReturnType<typeof run>>; placed: { id: string; parent: string | null; hidden: boolean; index: number } }> => {
      const placed = { id: '', parent: null as string | null, hidden: true, index: -1 };
      const out = await run(b, async () => {
        const before = new Set(b.editor.module.blockManager.blocks.map(block => block.id));

        await plus(b, id, above);
        const blocks = b.editor.module.blockManager.blocks;
        const index = blocks.findIndex(block => !before.has(block.id));
        const made = blocks[index];

        placed.id = made?.id ?? '';
        placed.parent = made?.parentId ?? null;
        placed.hidden = made === undefined ? true : concealed(made.holder);
        placed.index = index;
        await pick('header-2');
      });

      return { out, placed };
    };

    it('G2-plus-below-collapsed-toggle: the new line goes after the hidden subtree, at root, visible', async () => {
      const b = await boot([toggle('t', ['tk']), P('tk', 'kid', 't'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 't');
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(placed.index).toBe(2);
      expect(placed.hidden).toBe(false);
      expect(ids(out.tree)).toEqual(['t', 'tk', made, 'z']);
      expect(parentOf(out.tree, made)).toBeUndefined();
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-collapsed-heading: the new line goes after the hidden subtree, at root, visible', async () => {
      const b = await boot([heading('h', ['hk']), P('hk', 'kid', 'h'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 'h');
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(placed.hidden).toBe(false);
      expect(ids(out.tree)).toEqual(['h', 'hk', made, 'z']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-paragraph-with-children: the new line\'s flat place matches its tree place, and it shows', async () => {
      const b = await boot([Pk('x', 'x', ['m']), P('m', 'milk', 'x'), P('z', 'z')]);

      await plus(b, 'x');
      // Saver.assertTreePlacement throws in tests when the flat order is not the tree walk.
      await expect(b.editor.save(), 'the tree stays consistent after the + click').resolves.toBeDefined();
      b.editor.module.yjsManager.stopCapturing();
      await pick('header-2');
      const tree = b.editor.module.yjsManager.toJSON();
      const made = ids(tree).find(id => !['x', 'm', 'z'].includes(id)) ?? '';

      // First child of x or a root line after m. Enter makes it the first child (card 16); no rule picks the + line's place yet.
      expect([['x', made, 'm', 'z'], ['x', 'm', made, 'z']]).toContainEqual(ids(tree));
      expect(concealed(holderIn(made))).toBe(false);
    });

    it('G2-plus-below-tabs: the new line goes after the whole tabs block, at root, not into a hidden tab', async () => {
      const b = await boot([...tabs('tb', ['a1'], ['b1']), P('a1', 'alpha', 'tb1'), P('b1', 'beta', 'tb2'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 'tb');
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(placed.hidden).toBe(false);
      expect(ids(out.tree)).toEqual(['tb', 'tb1', 'a1', 'tb2', 'b1', made, 'z']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-database: the new line goes after the database and its rows, at root', async () => {
      const b = await boot([
        ...database('db', [{ id: 'r1', body: ['b1'] }, { id: 'r2' }]),
        P('b1', 'body', 'r1'),
        P('z', 'z'),
      ]);
      const { out, placed } = await plusThenHeader(b, 'db');
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(placed.hidden).toBe(false);
      expect(ids(out.tree)).toEqual(['db', 'r1', 'b1', 'r2', made, 'z']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-table: the new line goes after the table\'s cell lines, at root', async () => {
      const b = await boot([table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A', 'tbl'), P('c2', 'B', 'tbl'), P('c3', 'C', 'tbl'), P('c4', 'D', 'tbl'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 'tbl');
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(ids(out.tree)).toEqual(['tbl', 'c1', 'c2', 'c3', 'c4', made, 'z']);
      expect(parentOf(out.tree, made)).toBeUndefined();
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-last-in-column: the new line stays in the column after the hovered line', async () => {
      const b = await boot([...columns('cl', ['l1', 'l2'], ['r']), P('l1', 'one', 'cl1'), P('l2', 'two', 'cl1'), P('r', 'right', 'cl2'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 'l2');
      const [made] = out.added;

      expect(placed.parent).toBe('cl1');
      expect(contentOf(out.tree, 'cl1')).toEqual(['l1', 'l2', made]);
      expect(contentOf(out.tree, 'cl2')).toEqual(['r']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-below-last-in-last-column-at-doc-end: the new line stays in the column', async () => {
      const b = await boot([...columns('cl', ['l'], ['r1', 'r2']), P('l', 'left', 'cl1'), P('r1', 'one', 'cl2'), P('r2', 'two', 'cl2')]);
      const { out, placed } = await plusThenHeader(b, 'r2');
      const [made] = out.added;

      expect(placed.parent).toBe('cl2');
      expect(contentOf(out.tree, 'cl2')).toEqual(['r1', 'r2', made]);
    });

    /** + then a header pick, placement only. Exact undo for these is checked in Chromium (sweep-g2.spec.ts). */
    const plusPickTree = async (b: Booted, id: string): Promise<{ tree: unknown[]; made: string }> => {
      const before = new Set(b.editor.module.blockManager.blocks.map(block => block.id));

      await plus(b, id);
      await pick('header-2');
      const tree = b.editor.module.yjsManager.toJSON();

      return { tree, made: ids(tree).find(blockId => !before.has(blockId)) ?? '' };
    };

    it('G2-plus-below-callout-in-open-toggle-in-column: the new line goes after the callout, inside the toggle', async () => {
      const b = await boot([
        ...columns('cl', ['tg'], ['r']),
        toggle('tg', ['co'], 'cl1', true),
        callout('co', ['co1'], 'tg'),
        P('co1', 'inside', 'co'),
        P('r', 'right', 'cl2'),
        P('z', 'z'),
      ]);
      const { tree, made } = await plusPickTree(b, 'co');

      expect(parentOf(tree, made)).toBe('tg');
      expect(contentOf(tree, 'tg')).toEqual(['co', made]);
      expect(contentOf(tree, 'co')).toEqual(['co1']);
      expect(concealed(holderIn(made))).toBe(false);
    });

    it('G2-plus-below-callout-in-open-toggle: the new line goes after the nested callout, before the next child', async () => {
      const b = await boot([toggle('tg', ['co', 'k'], undefined, true), callout('co', ['co1'], 'tg'), P('co1', 'inside', 'co'), P('k', 'kid', 'tg'), P('z', 'z')]);
      const { tree, made } = await plusPickTree(b, 'co');

      expect(parentOf(tree, made)).toBe('tg');
      expect(contentOf(tree, 'tg')).toEqual(['co', made, 'k']);
      expect(concealed(holderIn(made))).toBe(false);
    });

    it('G2-plus-above-first-child-of-open-toggle: the new line goes before the hovered child, inside the toggle', async () => {
      const b = await boot([toggle('tg', ['k1', 'k2'], undefined, true), P('k1', 'one', 'tg'), P('k2', 'two', 'tg'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 'k1', true);
      const [made] = out.added;

      expect(placed.parent).toBe('tg');
      expect(ids(out.tree)).toEqual(['tg', made, 'k1', 'k2', 'z']);
      expect(contentOf(out.tree, 'tg')).toEqual([made, 'k1', 'k2']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-above-first-line-of-column: the new line goes before the hovered line, inside the column', async () => {
      const b = await boot([...columns('cl', ['l1', 'l2'], ['r']), P('l1', 'one', 'cl1'), P('l2', 'two', 'cl1'), P('r', 'right', 'cl2')]);
      const { out, placed } = await plusThenHeader(b, 'l1', true);
      const [made] = out.added;

      expect(placed.parent).toBe('cl1');
      expect(contentOf(out.tree, 'cl1')).toEqual([made, 'l1', 'l2']);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-plus-above-first-block-collapsed-toggle: the new line goes first, at root, visible', async () => {
      const b = await boot([toggle('t', ['tk']), P('tk', 'kid', 't'), P('z', 'z')]);
      const { out, placed } = await plusThenHeader(b, 't', true);
      const [made] = out.added;

      expect(placed.parent).toBeNull();
      expect(placed.index).toBe(0);
      expect(ids(out.tree)).toEqual([made, 't', 'tk', 'z']);
      expect(out.look.hidden.get(made)).toBe(false);
    });
  });

  describe('markdown shortcuts', () => {
    it('G2-md-divider-after-collapsed-toggle: "---" makes a divider and follow-up line at root, after the toggle subtree', async () => {
      const b = await boot([toggle('t', ['tk']), P('tk', 'kid', 't'), P('x', '---'), P('z', 'z')]);
      const out = await run(b, () => typeAtEnd(b, 'x', '-'));
      const [follow] = out.added;
      const divider = ids(out.tree)[2];

      expect(typeOf(out.tree, divider)).toBe('divider');
      expect(ids(out.tree)).toEqual(['t', 'tk', divider, follow, 'z']);
      expect(parentOf(out.tree, divider)).toBeUndefined();
      expect(parentOf(out.tree, follow)).toBeUndefined();
      expect(out.look.caret).toBe(follow);
      expect(out.look.hidden.get(follow)).toBe(false);
    });

    it('G2-md-code-in-callout: "```" makes a code block in the callout, in the line\'s place', async () => {
      const b = await boot([callout('co', ['co1', 'x', 'co2']), P('co1', 'one', 'co'), P('x', '```', 'co'), P('co2', 'two', 'co'), P('z', 'z')]);
      const out = await run(b, () => typeAtEnd(b, 'x', '`'));
      const code = (out.tree as Saved[]).find(block => block.type === 'code')?.id ?? '';

      expect(parentOf(out.tree, code)).toBe('co');
      expect(contentOf(out.tree, 'co')).toEqual(['co1', code, 'co2']);
      expect(out.look.hidden.get(code)).toBe(false);
      expect(out.look.caret).toBe(code);
    });

    it('G2-md-heading-on-line-with-children: "# " keeps the nested children visible, in order', async () => {
      const b = await boot([Pk('x', '# abc', ['m']), P('m', 'milk', 'x'), P('z', 'z')]);
      const out = await run(b, () => typeAtEnd(b, 'x', ' '));
      const head = ids(out.tree)[0];

      expect(typeOf(out.tree, head)).toBe('header');
      expect(ids(out.tree)).toEqual([head, 'm', 'z']);
      expect(out.look.hidden.get('m')).toBe(false);
      expect(out.look.caret).toBe(head);
    });

    it('G2-md-checklist-3-deep: "[] " on a line 3 deep keeps its parent and place', async () => {
      const b = await boot([
        list('l1', 'one', undefined, ['l2']),
        list('l2', 'two', 'l1', ['x']),
        P('x', '[] task', 'l2'),
        P('z', 'z'),
      ]);
      const ed = caretIn(b, 'x');
      const text = ed.firstChild;
      const out = await run(b, async () => {
        const range = document.createRange();

        if (text === null) {
          throw new Error('no text in x');
        }
        range.setStart(text, 3);
        range.collapse(true);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
        await settle();
      });
      const made = ids(out.tree)[2];

      expect(typeOf(out.tree, made)).toBe('list');
      expect((find(out.tree, made)?.data as { style?: string }).style).toBe('checklist');
      expect(parentOf(out.tree, made)).toBe('l2');
      expect(contentOf(out.tree, 'l2')).toEqual([made]);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-md-ordered-list-in-active-tab: "1. " makes a list item in the open tab', async () => {
      const b = await boot([...tabs('tb', ['a1', 'x'], ['b1']), P('a1', 'alpha', 'tb1'), P('x', '1. x', 'tb1'), P('b1', 'beta', 'tb2'), P('z', 'z')]);
      const ed = caretIn(b, 'x');
      const out = await run(b, async () => {
        const range = document.createRange();

        range.setStart(ed.firstChild ?? ed, 3);
        range.collapse(true);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
        await settle();
      });
      const made = out.added[0] ?? ids(out.tree)[3];

      expect(typeOf(out.tree, made)).toBe('list');
      expect(parentOf(out.tree, made)).toBe('tb1');
      expect(contentOf(out.tree, 'tb1')).toEqual(['a1', made]);
      expect(out.look.hidden.get(made)).toBe(false);
    });

    it('G2-md-toggle-in-table-cell: "> " in a cell is refused; the line stays a paragraph in its cell', async () => {
      const b = await boot([table('tbl', ['c1', 'c2', 'c3', 'c4']), P('c1', 'A', 'tbl'), P('c2', '> x', 'tbl'), P('c3', 'C', 'tbl'), P('c4', 'D', 'tbl'), P('z', 'z')]);
      const ed = caretIn(b, 'c2');
      const range = document.createRange();

      range.setStart(ed.firstChild ?? ed, 2);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
      await settle();
      const saved = (await b.editor.save()).blocks;

      expect(typeOf(saved, 'c2')).toBe('paragraph');
      expect(parentOf(saved, 'c2')).toBe('tbl');
      expect(saved.some(block => block.type === 'toggle')).toBe(false);
    });

    it('G2-md-toggle-heading-last-child-of-open-toggle: ">## " makes a toggle heading in the toggle, in place', async () => {
      const b = await boot([toggle('tg', ['k1', 'x'], undefined, true), P('k1', 'one', 'tg'), P('x', '>## x', 'tg'), P('z', 'z')]);
      const ed = caretIn(b, 'x');
      const out = await run(b, async () => {
        const range = document.createRange();

        range.setStart(ed.firstChild ?? ed, 4);
        range.collapse(true);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
        await settle();
      });
      const made = ids(out.tree)[2];

      expect(typeOf(out.tree, made)).toBe('header');
      expect((find(out.tree, made)?.data as { isToggleable?: boolean }).isToggleable).toBe(true);
      expect(parentOf(out.tree, made)).toBe('tg');
      expect(contentOf(out.tree, 'tg')).toEqual(['k1', made]);
      expect(out.look.hidden.get(made)).toBe(false);
      expect(out.look.caret).toBe(made);
    });

    it('G2-md-heading-row-page-only-line: "# " on the only body line keeps it in the row page', async () => {
      const b = await boot([
        ...database('db', [{ id: 'r1', body: ['b1', 'c1'] }]),
        P('b1', '# x', 'r1'),
        { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
        P('z', 'z'),
      ], COMMENT_TOOLS);

      await openRow(b, 'r1', 'b1');
      const ed = caretIn(b, 'b1');
      const out = await run(b, async () => {
        const range = document.createRange();

        range.setStart(ed.firstChild ?? ed, 2);
        range.collapse(true);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
        await settle();
      });
      const made = (out.tree as Saved[]).find(block => block.type === 'header')?.id ?? '';

      expect(parentOf(out.tree, made)).toBe('r1');
      expect(contentOf(out.tree, 'r1')).toEqual([made, 'c1']);
      expect(out.look.hidden.get(made)).toBe(false);
      expect(out.look.caret).toBe(made);
    });
  });
});
