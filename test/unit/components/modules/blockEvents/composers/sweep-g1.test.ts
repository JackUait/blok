import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import type { OutputBlockData } from '../../../../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Paste (plain lines, HTML blocks, Blok blocks) and typing over a block
 * selection inside every kind of container. What arrives lands where the
 * caret is, in the container the caret is in, visible, and undoes in one step.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

interface LiveBlock {
  id: string;
  name: string;
  parentId: string | null;
  contentIds: string[];
  holder: HTMLElement;
  selected: boolean;
}

interface Modules {
  blockManager: {
    blocks: LiveBlock[];
    getBlockById: (id: string) => LiveBlock | undefined;
    setCurrentBlockByChildNode: (node: Node) => unknown;
  };
  blockSelection: {
    selectBlock: (block: LiveBlock) => void;
    clearSelection: () => void;
    copySelectedBlocks: (event: ClipboardEvent) => Promise<void>;
  };
  blockEvents: { keydown: (event: KeyboardEvent) => void };
  paste: { load: () => Promise<void> };
}

const mods = (b: Booted): Modules => b.editor.module as unknown as Modules;

const live = (b: Booted, id: string): LiveBlock => {
  const block = mods(b).blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

const ownEditable = (b: Booted, id: string): HTMLElement => {
  const { holder } = live(b, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const textOf = (b: Booted, id: string): string => {
  const { holder } = live(b, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  return (editable?.textContent ?? '').trim();
};

/** Hidden by itself or by anything above it (collapsed toggle, inactive tab, closed row). */
const concealed = (b: Booted, id: string): boolean => {
  for (let element: HTMLElement | null = live(b, id).holder; element !== null && element !== document.body; element = element.parentElement) {
    if (element.hidden || element.classList.contains('hidden') || element.style.display === 'none') {
      return true;
    }
  }

  return false;
};

const ids = (b: Booted): string[] => mods(b).blockManager.blocks.map(block => block.id);
const parentOf = (b: Booted, id: string): string | null => live(b, id).parentId;
const childrenOf = (b: Booted, id: string): string[] => live(b, id).contentIds;

const ancestors = (b: Booted, id: string): string[] => {
  const out: string[] = [];

  for (let parent = parentOf(b, id); parent !== null; parent = parentOf(b, parent)) {
    out.push(parent);
  }

  return out;
};

const caretBlock = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const openState = (b: Booted, id: string): string | null => {
  const { holder } = live(b, id);

  return Array.from(holder.querySelectorAll('[data-blok-toggle-open]'))
    .find(element => element.closest('[data-blok-id]') === holder)
    ?.getAttribute('data-blok-toggle-open') ?? null;
};

/** Waits until the block list stops changing: the paste handler is not awaited by its event. */
const untilStable = async (b: Booted): Promise<void> => {
  const signature = (): string => JSON.stringify(mods(b).blockManager.blocks.map(block => [block.id, block.parentId, textOf(b, block.id)]));
  let last = '';

  for (let i = 0; i < 40; i++) {
    await settle();
    const now = signature();

    if (now === last) {
      return;
    }
    last = now;
  }
};

const caretAt = (b: Booted, id: string, where: 'start' | 'end'): HTMLElement => {
  const editable = ownEditable(b, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(where === 'start');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way a click would.
  mods(b).blockManager.setCurrentBlockByChildNode(editable);

  return editable;
};

const pasteEvent = async (b: Booted, target: HTMLElement, data: Record<string, string>): Promise<void> => {
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => data[type] ?? '', types: Object.keys(data), files: [] },
  });
  target.dispatchEvent(event);
  await untilStable(b);
};

const pasteAt = async (b: Booted, id: string, where: 'start' | 'end', data: Record<string, string>): Promise<void> => {
  await pasteEvent(b, caretAt(b, id, where), data);
};

const LINES = { 'text/plain': 'one\ntwo' };

/** The first line joins the line at the caret; the second is one new line right after it. */
const expectMergedAfter = (b: Booted, fresh: string[], at: string, parent: string | null): void => {
  expect(textOf(b, at)).toMatch(/one$/);
  expect(fresh).toHaveLength(1);
  expect(textOf(b, fresh[0])).toBe('two');
  expect(parentOf(b, fresh[0])).toBe(parent);
  expect(ids(b).indexOf(fresh[0])).toBe(ids(b).indexOf(at) + 1);
  expectVisible(b, fresh);
};

/** Copies blocks with the real copy handler, then leaves no selection and no undo step. */
const copyBlocks = async (b: Booted, blockIds: string[]): Promise<Record<string, string>> => {
  const written = new Map<string, string>();
  const { blockSelection } = mods(b);

  blockIds.forEach(id => blockSelection.selectBlock(live(b, id)));
  await blockSelection.copySelectedBlocks({
    preventDefault: () => undefined,
    clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
  } as unknown as ClipboardEvent);
  blockSelection.clearSelection();
  await settle();
  b.editor.module.yjsManager.stopCapturing();

  expect(written.get('application/x-blok') ?? '').not.toBe('');

  return Object.fromEntries(written);
};

const selectBlocks = (b: Booted, blockIds: string[]): void => {
  window.getSelection()?.removeAllRanges();
  blockIds.forEach(id => mods(b).blockSelection.selectBlock(live(b, id)));
};

const typeOverSelection = async (b: Booted, key: string): Promise<void> => {
  mods(b).blockEvents.keydown(new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true }));
  await untilStable(b);
};

/** Runs the gesture as one undo step; `look` checks the result live, before any undo. */
const exact = async (b: Booted, action: () => Promise<void>, look: (added: string[]) => void): Promise<string[]> => {
  const known = new Set(ids(b));
  let added: string[] = [];

  await expectExactUndo(b, async () => {
    await action();
    added = ids(b).filter(id => !known.has(id));
    look(added);
  });

  return added;
};

const expectVisible = (b: Booted, blockIds: string[]): void => {
  blockIds.forEach(id => expect(concealed(b, id), `${id} is hidden`).toBe(false));
};

const boot = async (blocks: OutputBlockData[], config: Parameters<typeof bootExact>[1] = {}): Promise<Booted> => {
  const b = await bootExact(blocks, config);

  // Loads the paste pipeline now, so every paste runs the same way.
  await mods(b).paste.load();

  return b;
};

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const callout = (id: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'callout', data: { emoji: '' }, content, ...(parent === undefined ? {} : { parent }),
});

const COLUMNS = (): OutputBlockData[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['a', 'b'] },
  P('a', 'left', 'c1'),
  P('b', 'left2', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['c', 'd'] },
  P('c', 'right', 'c2'),
  P('d', 'right2', 'c2'),
  P('z', 'zed'),
];

const TABS = (): OutputBlockData[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a', 'b'] },
  P('a', 'one body', 't1'),
  P('b', 'two body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['s'] },
  P('s', 'secret', 't2'),
  P('z', 'zed'),
];

const TABLE = (): OutputBlockData[] => [
  P('a', 'alpha'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }], [{ blocks: ['y1'] }, { blocks: ['y2'] }]] },
    content: ['x1', 'x2', 'y1', 'y2'],
  },
  P('x1', 'A', 'tbl'),
  P('x2', 'B', 'tbl'),
  P('y1', 'C', 'tbl'),
  P('y2', 'D', 'tbl'),
  P('z', 'zed'),
];

const database = (openPagesIn: string, rows: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn }],
      activeViewId: 'v',
    },
    content: rows.filter(row => row.parent === 'db').map(row => String(row.id)),
  },
  ...rows,
];

const ROW_PAGE = (openPagesIn: string): OutputBlockData[] => database(openPagesIn, [
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' }, content: ['b1', 'b2', 'cm'] },
  P('b1', 'row body', 'r1'),
  P('b2', 'row body two', 'r1'),
  { id: 'cm', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
]);

const WITH_COMMENTS = { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } };

const openRow = async (b: Booted, rowId: string): Promise<void> => {
  b.root.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-blok-database-table-open]`)?.click();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

/** Ids of the blocks in a table cell, from the table's saved grid. */
const cellBlocks = async (b: Booted, tableId: string, row: number, col: number): Promise<string[]> => {
  const saved = (await b.editor.save()).blocks.find(block => block.id === tableId);
  const content = (saved?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content;

  return content?.[row]?.[col]?.blocks ?? [];
};

describe('sweep G1: paste and typing over a selection in containers', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    document.querySelectorAll('[data-blok-database-drawer]').forEach(element => element.remove());
    vi.restoreAllMocks();
  });

  describe('multi-line plain paste at the end of the last line', () => {
    it('G1-control: at the root the first line joins the line, the second comes right after it', async () => {
      booted = await boot([P('a', 'alpha'), P('z', 'zed')]);
      const b = booted;

      await exact(b, () => pasteAt(b, 'a', 'end', LINES), fresh => {
        expectMergedAfter(b, fresh, 'a', null);
        expect(ids(b)).toEqual(['a', ...fresh, 'z']);
      });
    });

    it('G1-01 callout: the lines stay in the callout', async () => {
      booted = await boot([callout('co', ['a', 'b']), P('a', 'alpha', 'co'), P('b', 'beta', 'co'), P('z', 'zed')]);
      const b = booted;

      // A container child never splits at the caret (canSplitAtCaret in paste/handlers/base.ts): both lines are new.
      await exact(b, () => pasteAt(b, 'b', 'end', LINES), fresh => {
        expect(fresh.map(id => textOf(b, id))).toEqual(['one', 'two']);
        expect(childrenOf(b, 'co')).toEqual(['a', 'b', ...fresh]);
        expect(parentOf(b, 'z')).toBeNull();
        expectVisible(b, fresh);
      });
    });

    it('G1-02 open toggle: the lines stay in the toggle', async () => {
      booted = await boot([toggle('tg', 'Title', ['a', 'b'], true), P('a', 'alpha', 'tg'), P('b', 'beta', 'tg'), P('z', 'zed')]);
      const b = booted;

      await exact(b, () => pasteAt(b, 'b', 'end', LINES), fresh => {
        expect(fresh.map(id => textOf(b, id))).toEqual(['one', 'two']);
        expect(childrenOf(b, 'tg')).toEqual(['a', 'b', ...fresh]);
        expectVisible(b, fresh);
      });
    });

    it('G1-03 first of two columns: the lines stay in that column', async () => {
      booted = await boot(COLUMNS());
      const b = booted;

      await exact(b, () => pasteAt(b, 'b', 'end', LINES), fresh => {
        expectMergedAfter(b, fresh, 'b', 'c1');
        expect(childrenOf(b, 'c1')).toEqual(['a', 'b', ...fresh]);
        expect(childrenOf(b, 'c2')).toEqual(['c', 'd']);
        expect(childrenOf(b, 'cl')).toEqual(['c1', 'c2']);
        expectVisible(b, fresh);
      });
    });

    it('G1-04 active tab with a hidden tab after it: the lines stay in the active tab', async () => {
      booted = await boot(TABS());
      const b = booted;

      await exact(b, () => pasteAt(b, 'b', 'end', LINES), fresh => {
        expectMergedAfter(b, fresh, 'b', 't1');
        expect(childrenOf(b, 't1')).toEqual(['a', 'b', ...fresh]);
        expect(childrenOf(b, 't2')).toEqual(['s']);
        expectVisible(b, fresh);
      });
    });

    it('G1-05 table cell: the lines stay in the cell, nothing goes under the table or to another cell', async () => {
      booted = await boot(TABLE());
      const b = booted;

      await exact(b, () => pasteAt(b, 'x1', 'end', LINES), fresh => {
        expectMergedAfter(b, fresh, 'x1', 'tbl');
        expect(ids(b).filter(id => parentOf(b, id) === null)).toEqual(['a', 'tbl', 'z']);
        expectVisible(b, fresh);
      });
      b.editor.history.redo();
      await untilStable(b);

      const cell = await cellBlocks(b, 'tbl', 0, 0);

      expect(cell).toEqual(['x1', expect.any(String)]);
      expect(await cellBlocks(b, 'tbl', 0, 1)).toEqual(['x2']);
      expect(await cellBlocks(b, 'tbl', 1, 0)).toEqual(['y1']);
      expect(['x2', 'y1', 'y2'].map(id => textOf(b, id))).toEqual(['B', 'C', 'D']);
    });

    it.each(['side', 'center', 'full'])('G1-06 last body line of a row page (%s): the lines go before the comment, visible', async (mode) => {
      booted = await boot(ROW_PAGE(mode), WITH_COMMENTS);
      const b = booted;

      await openRow(b, 'r1');
      expect(concealed(b, 'b2'), 'the row page opened').toBe(false);

      await exact(b, () => pasteAt(b, 'b2', 'end', LINES), fresh => {
        expectMergedAfter(b, fresh, 'b2', 'r1');
        expect(childrenOf(b, 'r1')).toEqual(['b1', 'b2', ...fresh, 'cm']);
        expectVisible(b, fresh);
      });
    });
  });

  describe('multi-line plain paste into an empty line', () => {
    it('G1-07 right after a collapsed toggle: the lines go after the toggle at the root, visible', async () => {
      booted = await boot([toggle('tg', 'Title', ['k'], false), P('k', 'kid', 'tg'), P('e', ''), P('z', 'zed')]);
      const b = booted;

      await exact(b, () => pasteAt(b, 'e', 'start', LINES), () => {
        expect(childrenOf(b, 'tg')).toEqual(['k']);
        const roots = ids(b).filter(id => parentOf(b, id) === null);

        expect(roots[0]).toBe('tg');
        expect(roots.at(-1)).toBe('z');
        const pasted = roots.slice(1, -1);

        expect(pasted.map(id => textOf(b, id)).filter(text => text !== '')).toEqual(['one', 'two']);
        expectVisible(b, pasted);
        expect(concealed(b, 'k')).toBe(true);
      });
      expect(openState(b, 'tg')).toBe('false');
    });

    it('G1-08 first child of an open toggle heading: the lines stay in the heading, visible', async () => {
      booted = await boot([
        { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true, isOpen: true }, content: ['e', 'q'] },
        P('e', '', 'h'),
        P('q', 'que', 'h'),
        P('z', 'zed'),
      ]);
      const b = booted;

      await exact(b, () => pasteAt(b, 'e', 'start', LINES), () => {
        const kids = childrenOf(b, 'h');

        expect(kids.at(-1)).toBe('q');
        expect(kids.map(id => textOf(b, id)).filter(text => text !== '')).toEqual(['one', 'two', 'que']);
        expectVisible(b, kids);
        expect(parentOf(b, 'z')).toBeNull();
      });
    });
  });

  it('G1-09 end of a paragraph with nested children: the children stay under the paragraph, and the flat order stays the tree walk', async () => {
    booted = await boot([{ ...P('p', 'para'), content: ['k1', 'k2'] }, P('k1', 'kid one', 'p'), P('k2', 'kid two', 'p'), P('z', 'zed')]);
    const b = booted;

    // Each block sits right after its parent's subtree so far, as the tree walk puts it.
    const walk = (parent: string | null): string[] => ids(b)
      .filter(id => parentOf(b, id) === parent)
      .flatMap(id => [id, ...walk(id)]);

    await exact(b, () => pasteAt(b, 'p', 'end', LINES), () => {
      expect(ids(b)).toEqual(walk(null));
      expect(parentOf(b, 'k1')).toBe('p');
      expect(parentOf(b, 'k2')).toBe('p');
      expectVisible(b, ids(b));
    });
  });

  describe('Blok blocks: a collapsed toggle with a hidden child', () => {
    const SOURCE = (): OutputBlockData[] => [toggle('src', 'Copied', ['sk'], false), P('sk', 'hidden kid', 'src')];

    /** The pasted toggle: lands in `parent`, keeps its child, stays collapsed. */
    const expectWholeCollapsed = (b: Booted, fresh: string[], parent: string): void => {
      const pastedToggle = fresh.find(id => live(b, id).name === 'toggle');

      expect(pastedToggle, 'no toggle arrived').toBeDefined();
      if (pastedToggle === undefined) {
        return;
      }
      const kids = childrenOf(b, pastedToggle);

      expect(parentOf(b, pastedToggle)).toBe(parent);
      expect(kids.map(id => textOf(b, id))).toEqual(['hidden kid']);
      expect(concealed(b, pastedToggle)).toBe(false);
      expect(openState(b, pastedToggle)).toBe('false');
      expect(concealed(b, kids[0])).toBe(true);
      expect(fresh.filter(id => id !== pastedToggle && !kids.includes(id))).toEqual([]);
    };

    it('G1-10 into a callout: the subtree arrives whole and stays collapsed', async () => {
      booted = await boot([...SOURCE(), callout('co', ['a']), P('a', 'alpha', 'co'), P('z', 'zed')]);
      const b = booted;
      const data = await copyBlocks(b, ['src']);

      await exact(b, () => pasteAt(b, 'a', 'end', data), fresh => expectWholeCollapsed(b, fresh, 'co'));
    });

    it('G1-11 into a column: the subtree arrives whole and stays collapsed', async () => {
      booted = await boot([...SOURCE(), ...COLUMNS()]);
      const b = booted;
      const data = await copyBlocks(b, ['src']);

      await exact(b, () => pasteAt(b, 'a', 'end', data), fresh => {
        expectWholeCollapsed(b, fresh, 'c1');
        expect(childrenOf(b, 'cl')).toEqual(['c1', 'c2']);
      });
    });

    it('G1-12 into the active tab: the subtree arrives whole and stays collapsed', async () => {
      booted = await boot([...SOURCE(), ...TABS()]);
      const b = booted;
      const data = await copyBlocks(b, ['src']);

      await exact(b, () => pasteAt(b, 'a', 'end', data), fresh => expectWholeCollapsed(b, fresh, 't1'));
    });

    it('G1-13 into a table cell: the subtree stays in the cell, nothing leaks out', async () => {
      booted = await boot([...SOURCE(), ...TABLE()]);
      const b = booted;
      const data = await copyBlocks(b, ['src']);

      await exact(b, () => pasteAt(b, 'x1', 'end', data), fresh => {
        expect(fresh.length).toBeGreaterThan(0);
        fresh.forEach(id => expect(ancestors(b, id), `${id} left the table`).toContain('tbl'));
        expect(ids(b).filter(id => parentOf(b, id) === null)).toEqual(['src', 'a', 'tbl', 'z']);
        expect(['x2', 'y1', 'y2'].map(id => textOf(b, id))).toEqual(['B', 'C', 'D']);
      });
    });
  });

  describe('Blok blocks: containers that a table cell refuses', () => {
    const SOURCE_TABLE = (): OutputBlockData[] => [
      {
        id: 'st',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['sp'] }, { blocks: ['sq'] }]] },
        content: ['sp', 'sq'],
      },
      P('sp', 'SP', 'st'),
      P('sq', 'SQ', 'st'),
    ];
    const SOURCE_TABS = (): OutputBlockData[] => [
      { id: 'sb', type: 'tabs', data: {}, content: ['s1'] },
      { id: 's1', type: 'tab', data: { title: 'Only' }, parent: 'sb', content: ['sp'] },
      P('sp', 'SP', 's1'),
    ];

    it.each([
      ['table', SOURCE_TABLE, 'st'],
      ['tabs', SOURCE_TABS, 'sb'],
    ])('G1-14 a copied %s pasted into a cell: it lands outside the table, nothing merged into it, one undo step', async (_name, source, sourceId) => {
      booted = await boot([...source(), ...TABLE()]);
      const b = booted;
      const data = await copyBlocks(b, [sourceId]);

      await exact(b, () => pasteAt(b, 'x1', 'end', data), fresh => {
        const inTable = ids(b).filter(id => ancestors(b, id).includes('tbl'));

        expect(inTable.filter(id => ['table', 'tabs', 'tab'].includes(live(b, id).name))).toEqual([]);
        expect(inTable.filter(id => !fresh.includes(id)).map(id => textOf(b, id))).toEqual(['A', 'B', 'C', 'D']);
        expect(inTable.filter(id => fresh.includes(id))).toEqual([]);
        expectVisible(b, fresh);
      });
    });
  });

  it('G1-15 Blok-data paste of a database into a callout: the database and its rows arrive in the callout, one undo step', async () => {
    booted = await boot([
      ...database('side', [{ id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } }]),
      callout('co', ['a']),
      P('a', 'alpha', 'co'),
      P('z', 'zed'),
    ]);
    const b = booted;
    const data = await copyBlocks(b, ['db']);

    await exact(b, () => pasteAt(b, 'a', 'end', data), fresh => {
      const pastedDb = fresh.find(id => live(b, id).name === 'database');

      expect(pastedDb, 'no database arrived').toBeDefined();
      if (pastedDb === undefined) {
        return;
      }
      expect(parentOf(b, pastedDb)).toBe('co');
      expect(concealed(b, pastedDb)).toBe(false);
      expect(childrenOf(b, pastedDb)).toHaveLength(1);
      expect(fresh.filter(id => !ancestors(b, id).includes('co') && id !== pastedDb)).toEqual([]);
    });
  });

  it('G1-16 HTML list nested 3 levels pasted into a list item at depth 2: depths are right, nothing hidden', async () => {
    const item = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData => ({
      id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
    });

    booted = await boot([item('l0', 'top', undefined, ['l1']), item('l1', 'mid', 'l0', ['l2']), item('l2', 'deep', 'l1'), P('z', 'zed')]);
    const b = booted;

    await exact(b, () => pasteAt(b, 'l2', 'end', {
      'text/html': '<ul><li>A<ul><li>B<ul><li>C</li></ul></li></ul></li></ul>',
      'text/plain': 'A\nB\nC',
    }), fresh => {
      const byText = (text: string): string => fresh.find(id => textOf(b, id) === text) ?? `missing ${text}`;
      const [a, bb, c] = ['A', 'B', 'C'].map(byText);

      expect(fresh.map(id => live(b, id).name)).toEqual(['list', 'list', 'list']);
      expect(parentOf(b, a)).toBe('l1');
      expect(parentOf(b, bb)).toBe(a);
      expect(parentOf(b, c)).toBe(bb);
      expectVisible(b, fresh);
    });
  });

  describe('paste over a block selection', () => {
    it('G1-17 one collapsed toggle selected: undo brings back the toggle and its hidden child, collapsed', async () => {
      booted = await boot([P('a', 'alpha'), toggle('tg', 'Title', ['k'], false), P('k', 'kid', 'tg'), P('z', 'zed')]);
      const b = booted;

      await exact(b, async () => {
        selectBlocks(b, ['tg']);
        await pasteEvent(b, live(b, 'tg').holder, LINES);
      }, fresh => {
        expect(fresh.map(id => textOf(b, id)).filter(text => text !== '')).toEqual(['one', 'two']);
        expectVisible(b, fresh);
      });
      expect(openState(b, 'tg')).toBe('false');
      expect(concealed(b, 'k')).toBe(true);
    });

    it('G1-18 last block of column 1 and first of column 2 selected: columns stay whole, nothing hidden', async () => {
      booted = await boot(COLUMNS());
      const b = booted;

      await exact(b, async () => {
        selectBlocks(b, ['b', 'c']);
        await pasteEvent(b, live(b, 'b').holder, LINES);
      }, fresh => {
        expect(fresh.map(id => textOf(b, id)).filter(text => text !== '')).toEqual(['one', 'two']);
        expect(childrenOf(b, 'cl')).toEqual(['c1', 'c2']);
        expect(parentOf(b, 'a')).toBe('c1');
        expect(parentOf(b, 'd')).toBe('c2');
        fresh.forEach(id => expect(['c1', 'c2']).toContain(parentOf(b, id)));
        expectVisible(b, fresh);
      });
    });

    it('G1-19 blocks in the active tab selected: the lines land in that tab, visible', async () => {
      booted = await boot(TABS());
      const b = booted;

      await exact(b, async () => {
        selectBlocks(b, ['a', 'b']);
        await pasteEvent(b, live(b, 'a').holder, LINES);
      }, fresh => {
        expect(fresh.map(id => textOf(b, id)).filter(text => text !== '')).toEqual(['one', 'two']);
        fresh.forEach(id => expect(parentOf(b, id)).toBe('t1'));
        expect(childrenOf(b, 't2')).toEqual(['s']);
        expectVisible(b, fresh);
      });
    });
  });

  describe('typing a letter over a block selection', () => {
    /** The one line holding the letter: in `parent`, visible, with the caret. Returns its id. */
    const expectLetterIn = (b: Booted, parent: string | null): string => {
      const typed = ids(b).filter(id => textOf(b, id) === 'x');

      expect(typed).toHaveLength(1);
      expect(parentOf(b, typed[0])).toBe(parent);
      expect(caretBlock()).toBe(typed[0]);
      expectVisible(b, typed);

      return typed[0];
    };

    it('G1-typing-control: two root lines, the letter replaces them in one new line', async () => {
      booted = await boot([P('a', 'alpha'), P('b', 'beta'), P('z', 'zed')]);
      const b = booted;

      await exact(b, async () => {
        selectBlocks(b, ['a', 'b']);
        await typeOverSelection(b, 'x');
      }, () => {
        expect(ids(b).filter(id => parentOf(b, id) === null)).toEqual([expectLetterIn(b, null), 'z']);
      });
    });

    // In jsdom an in-place replacement inside a container undoes to an empty line, but
    // in Chromium one undo brings the text back (sweep-g1.spec.ts G1-20). So undo is
    // checked there, and these rows check only where the letter lands.
    const typeOver = async (b: Booted, blockIds: string[]): Promise<void> => {
      selectBlocks(b, blockIds);
      await typeOverSelection(b, 'x');
    };

    it('G1-20 a callout\'s children: the letter stays in the callout', async () => {
      booted = await boot([callout('co', ['a', 'b']), P('a', 'alpha', 'co'), P('b', 'beta', 'co'), P('z', 'zed')]);
      const b = booted;

      await typeOver(b, ['a', 'b']);

      expect(childrenOf(b, 'co')).toEqual([expectLetterIn(b, 'co')]);
    });

    it('G1-21 blocks in the active tab: the letter stays in the tab', async () => {
      booted = await boot(TABS());
      const b = booted;

      await typeOver(b, ['a', 'b']);

      expect(childrenOf(b, 't1')).toEqual([expectLetterIn(b, 't1')]);
      expect(childrenOf(b, 't2')).toEqual(['s']);
    });

    it('G1-22 a block in a table cell: the letter stays in that cell', async () => {
      booted = await boot(TABLE());
      const b = booted;

      await typeOver(b, ['x1']);

      const typed = expectLetterIn(b, 'tbl');

      expect(ids(b).filter(id => parentOf(b, id) === null)).toEqual(['a', 'tbl', 'z']);
      expect(await cellBlocks(b, 'tbl', 0, 0)).toEqual([typed]);
      expect(await cellBlocks(b, 'tbl', 0, 1)).toEqual(['x2']);
    });

    it.each(['side', 'center', 'full'])('G1-23 row page body (%s): the letter stays in the page, before the comment', async (mode) => {
      booted = await boot(ROW_PAGE(mode), WITH_COMMENTS);
      const b = booted;

      await openRow(b, 'r1');
      expect(concealed(b, 'b1'), 'the row page opened').toBe(false);

      await typeOver(b, ['b1', 'b2']);

      expect(childrenOf(b, 'r1')).toEqual([expectLetterIn(b, 'r1'), 'cm']);
    });

    /** Cmd+A until the whole document is block-selected. */
    const selectAll = async (b: Booted, from: string): Promise<void> => {
      const target = caretAt(b, from, 'end');
      const cmdA = async (): Promise<void> => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', metaKey: true, bubbles: true, cancelable: true }));
        await settle();
      };

      await cmdA();
      // jsdom has no native select-all, so the first press's text selection is made by hand.
      const range = document.createRange();

      range.selectNodeContents(target);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      for (let i = 0; i < 3 && !live(b, 'z').selected; i++) {
        await cmdA();
      }
      expect(ids(b).filter(id => parentOf(b, id) === null).every(id => live(b, id).selected)).toBe(true);
    };

    const WHOLE_DOC = (): OutputBlockData[] => [
      P('top', 'alpha'),
      ...TABS().filter(block => block.id !== 'z'),
      toggle('tg', 'Title', ['k'], false),
      P('k', 'kid', 'tg'),
    ];

    it('G1-24a the whole document (Cmd+A twice) with tabs and a collapsed toggle: one undo restores all', async () => {
      booted = await boot([...WHOLE_DOC(), P('z', 'zed')]);
      const b = booted;

      await exact(b, async () => {
        await selectAll(b, 'top');
        await typeOverSelection(b, 'x');
      }, () => {
        expect(ids(b).map(id => textOf(b, id))).toEqual(['x']);
        expect(caretBlock()).toBe(ids(b)[0]);
      });
      expect(openState(b, 'tg')).toBe('false');
      expect(concealed(b, 'k')).toBe(true);
      expect(concealed(b, 's')).toBe(true);
    });

    it('G1-24b the whole document holding a database: typing changes nothing, the database is never replaced', async () => {
      booted = await boot([
        ...WHOLE_DOC(),
        ...database('side', [{ id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } }]),
        P('z', 'zed'),
      ]);
      const b = booted;
      const before = ids(b).map(id => `${id}:${parentOf(b, id) ?? ''}:${textOf(b, id)}`);

      await selectAll(b, 'top');
      await typeOverSelection(b, 'x');

      expect(ids(b).map(id => `${id}:${parentOf(b, id) ?? ''}:${textOf(b, id)}`)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });
  });

  it('G1-25 plain lines pasted at the end of an open toggle title: everything pasted is visible, the child stays', async () => {
    booted = await boot([toggle('tg', 'Title', ['k'], true), P('k', 'kid', 'tg'), P('z', 'zed')]);
    const b = booted;

    await exact(b, () => pasteAt(b, 'tg', 'end', LINES), fresh => {
      const shown = [textOf(b, 'tg'), ...fresh.map(id => textOf(b, id))].join('|');

      expect(shown).toMatch(/one/);
      expect(shown).toMatch(/two/);
      expectVisible(b, [...fresh, 'k']);
      expect(parentOf(b, 'k')).toBe('tg');
    });
  });
});
