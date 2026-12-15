import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import type { Block } from '../../../../../../src/components/block';
import { getConvertibleToolsForBlock } from '../../../../../../src/components/utils/blocks';
import type { BlockAPI } from '../../../../../../types/api/block';
import type { BlockToolAdapter } from '../../../../../../src/components/tools/block';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot } from '../../../../undo-audit/helpers/exactness';

/**
 * Turn into, duplicate, block-menu delete and API ops on containers.
 * Each case checks one-step exact undo and that no content is hidden or lost.
 */

type Api = Record<string, (...args: unknown[]) => unknown>;
type Saved = OutputBlockData & { parent?: string; content?: string[] };

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const find = (saved: unknown[], id: string): Saved | undefined => (saved as Saved[]).find(block => block.id === id);
const parentOf = (saved: unknown[], id: string): string | undefined => find(saved, id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] | undefined => find(saved, id)?.content;
const typeOf = (saved: unknown[], id: string): string | undefined => find(saved, id)?.type;

const hiddenEl = (el: HTMLElement): boolean => el.classList.contains('hidden') || el.hasAttribute('hidden');

/** True when the block or any element above it in the editor hides it. */
const concealed = (b: Booted, id: string): boolean => {
  for (let el: HTMLElement | null = holderOf(b.root, id); el !== null && el !== b.root; el = el.parentElement) {
    if (hiddenEl(el)) {
      return true;
    }
  }

  return false;
};

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

const caretIn = (b: Booted, id: string): void => {
  const editable = ownEditable(b.root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);
};

const caretBlockId = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const focusBlockId = (): string | null =>
  document.activeElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;

const blockOf = (b: Booted, id: string): Block => {
  const block = b.editor.module.blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

interface Dragger { duplicateBlocksInPlace: (block: Block, options?: { leaveOut?: readonly string[]; numberCopies?: boolean }) => Promise<Block[]> }

/** What the block menu's Duplicate runs. */
const duplicate = async (b: Booted, id: string): Promise<void> => {
  const dragger = (b.editor.module as unknown as { dragManager: Dragger }).dragManager;

  await dragger.duplicateBlocksInPlace(blockOf(b, id), { leaveOut: [], numberCopies: true });
};

/** What the block menu's Delete runs. */
const del = async (b: Booted, id: string): Promise<void> => {
  await api(b).delete(api(b).getBlockIndex(id), false);
};

const showTab = async (b: Booted, title: string): Promise<void> => {
  const pill = Array.from(b.root.querySelectorAll<HTMLElement>('[role="tab"]')).find(element => element.textContent?.includes(title));

  if (pill === undefined) {
    throw new Error(`no tab ${title}`);
  }
  pill.click();
  await settle();
};

/** The names the block menu's Turn into list offers for this block. */
const turnIntoNames = async (b: Booted, id: string): Promise<string[]> => {
  const tools = Array.from((b.editor.module as unknown as { tools: { blockTools: Map<string, BlockToolAdapter> } }).tools.blockTools.values());
  const blockApi = (b.editor.blocks as unknown as { getById: (id: string) => BlockAPI }).getById(id);

  return (await getConvertibleToolsForBlock(blockApi, tools)).map(tool => tool.name);
};

const QUOTE_WITH_KIDS: OutputBlockData[] = [
  { id: 'q', type: 'quote', data: { text: 'Said', size: 'default' }, content: ['q1', 'q2'] },
  P('q1', 'first kid', 'q'),
  P('q2', 'second kid', 'q'),
  P('x', 'after'),
];

const CALLOUT_WITH_KIDS: OutputBlockData[] = [
  { id: 'co', type: 'callout', data: { emoji: '' }, content: ['co1', 'co2', 'co3'] },
  P('co1', 'title line', 'co'),
  P('co2', 'second', 'co'),
  P('co3', 'third', 'co'),
  P('x', 'after'),
];

const OPEN_TOGGLE: OutputBlockData[] = [
  { id: 't', type: 'toggle', data: { text: 'T', isOpen: true }, content: ['tk'] },
  P('tk', 'kid', 't'),
  P('x', 'after'),
];

const TABS = (): OutputBlockData[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['ta', 'tbb'] },
  { id: 'ta', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
  P('a1', 'alpha', 'ta'),
  { id: 'tbb', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1'] },
  P('b1', 'beta', 'tbb'),
];

const TABLE = (): OutputBlockData[] => [
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [[{ blocks: ['c1'] }, { blocks: ['c2'] }], [{ blocks: ['c3'] }, { blocks: ['c4'] }]],
    },
    content: ['c1', 'c2', 'c3', 'c4'],
  },
  P('c1', 'A', 'tbl'),
  P('c2', 'B', 'tbl'),
  P('c3', 'C', 'tbl'),
  P('c4', 'D', 'tbl'),
];

const COLUMNS = (): OutputBlockData[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['col1', 'col2'] },
  { id: 'col1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2'] },
  P('l1', 'left one', 'col1'),
  P('l2', 'left two', 'col1'),
  { id: 'col2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
  P('r1', 'right', 'col2'),
];

const DATABASE = (): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'tt', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['tt'] }],
      activeViewId: 'v',
    },
    content: ['row1', 'row2'],
  },
  { id: 'row1', type: 'database-row', parent: 'db', content: ['rb'], data: { properties: { tt: 'One' }, position: 'a0' } },
  P('rb', 'row body', 'row1'),
  { id: 'row2', type: 'database-row', parent: 'db', data: { properties: { tt: 'Two' }, position: 'a1' } },
];

/** Blocks of a snapshot under `id`, depth first. */
const subtree = (saved: unknown[], id: string): string[] =>
  (contentOf(saved, id) ?? []).flatMap(child => [child, ...subtree(saved, child)]);

const hiddenIn = (snap: Snapshot, id: string): boolean | undefined =>
  (snap.dom as Array<{ id: string; hidden: boolean }>).find(entry => entry.id === id)?.hidden;

/** expectExactUndo, with `check` run right after the action, before any undo. */
const exact = (
  b: Booted,
  action: () => unknown,
  check?: () => void | Promise<void>
): Promise<{ before: Snapshot; after: Snapshot }> => expectExactUndo(b, async () => {
  await action();
  await settle();
  await check?.();
});

describe('sweep G4: turn into, duplicate, delete and API ops on containers', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('turn into a tool that may not hold the children', () => {
    // Current behaviour: the kids stay nested under the code block. Whether a
    // leaf tool keeps children is an open choice (G4-1 question).
    it('G4-1 quote with nested children into code: the children stay, visible, and undo is one exact step', async () => {
      booted = await bootExact(structuredClone(QUOTE_WITH_KIDS));
      const b = booted;

      const { after } = await exact(b, () => api(b).convert('q', 'code'), () => {
        expect(concealed(b, 'q1')).toBe(false);
        expect(concealed(b, 'q2')).toBe(false);
      });

      expect(typeOf(after.saved, 'q')).toBe('code');
      expect(ids(after.saved)).toEqual(['q', 'q1', 'q2', 'x']);
      expect(contentOf(after.saved, 'q')).toEqual(['q1', 'q2']);
    });

    it('G4-2 quote with nested children into divider: Turn into does not offer it, and the API refuses with no change', async () => {
      booted = await bootExact(structuredClone(QUOTE_WITH_KIDS));
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      expect(await turnIntoNames(b, 'q')).not.toContain('divider');
      await expect(api(b).convert('q', 'divider')).rejects.toThrow();
      await settle();
      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    // Current behaviour, as G4-1: the kid stays nested under the divider.
    it('G4-2b an empty line with nested children replaced by a divider (slash menu): the child stays, visible, one exact undo', async () => {
      booted = await bootExact([
        { id: 'e', type: 'paragraph', data: { text: '' }, content: ['e1'] },
        P('e1', 'kid', 'e'),
        P('x', 'after'),
      ]);
      const b = booted;

      const { after } = await exact(b, () => {
        api(b).insert('divider', undefined, undefined, api(b).getBlockIndex('e'), undefined, true, undefined, undefined, 'user');
      }, () => {
        expect(concealed(b, 'e1')).toBe(false);
      });
      const divider = (after.saved as Saved[]).find(block => block.type === 'divider');

      expect(divider?.content).toEqual(['e1']);
      expect(ids(after.saved)).toEqual([divider?.id, 'e1', 'x']);
    });

    it('G4-3 quote with nested children into image: Turn into does not offer it, and the API refuses with no change', async () => {
      booted = await bootExact(structuredClone(QUOTE_WITH_KIDS));
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      expect(await turnIntoNames(b, 'q')).not.toContain('image');
      await expect(api(b).convert('q', 'image')).rejects.toThrow();
      await settle();
      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    // Current behaviour, as G4-1: the kid stays nested under the image.
    it('G4-3b an empty line with nested children replaced by an image (slash menu): the child stays, visible, one exact undo', async () => {
      booted = await bootExact([
        { id: 'e', type: 'paragraph', data: { text: '' }, content: ['e1'] },
        P('e1', 'kid', 'e'),
        P('x', 'after'),
      ]);
      const b = booted;

      const { after } = await exact(b, () => {
        api(b).insert('image', { url: 'https://example.com/a.png' }, undefined, api(b).getBlockIndex('e'), undefined, true, undefined, undefined, 'user');
      }, () => {
        expect(concealed(b, 'e1')).toBe(false);
      });
      const image = (after.saved as Saved[]).find(block => block.type === 'image');

      expect(image?.content).toEqual(['e1']);
    });

    it('G4-4 open toggle with children into table or database: Turn into does not offer them, and the API refuses with no change', async () => {
      booted = await bootExact(structuredClone(OPEN_TOGGLE));
      const b = booted;
      const before = await snapshot(b.editor, b.root);
      const names = await turnIntoNames(b, 't');

      expect(names).not.toContain('table');
      expect(names).not.toContain('database');
      await expect(api(b).convert('t', 'table')).rejects.toThrow();
      await expect(api(b).convert('t', 'database')).rejects.toThrow();
      await settle();
      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-4b an empty line with nested children replaced by a table (slash menu): the child does not become a table cell and stays visible', async () => {
      booted = await bootExact([
        { id: 'e', type: 'paragraph', data: { text: '' }, content: ['e1'] },
        P('e1', 'kid', 'e'),
        P('x', 'after'),
      ]);
      const b = booted;

      const { after } = await exact(b, () => {
        api(b).insert('table', undefined, undefined, api(b).getBlockIndex('e'), undefined, true, undefined, undefined, 'user');
      }, () => {
        expect(concealed(b, 'e1')).toBe(false);
      });
      const table = (after.saved as Saved[]).find(block => block.type === 'table');

      expect(table).toBeDefined();
      expect(parentOf(after.saved, 'e1')).toBeUndefined();
      expect(ids(after.saved)).toContain('e1');
    });

    for (const tool of ['table', 'database']) {
      it(`G4-4c an empty open toggle with a child replaced by a ${tool} (slash menu): the child is not taken in, stays visible, one exact undo`, async () => {
        booted = await bootExact([
          { id: 't', type: 'toggle', data: { text: '', isOpen: true }, content: ['tk'] },
          P('tk', 'kid', 't'),
          P('x', 'after'),
        ]);
        const b = booted;

        const { after } = await exact(b, () => {
          api(b).insert(tool, undefined, undefined, api(b).getBlockIndex('t'), undefined, true, undefined, undefined, 'user');
        }, () => {
          expect(concealed(b, 'tk')).toBe(false);
        });
        const made = (after.saved as Saved[]).find(block => block.type === tool);

        expect(made).toBeDefined();
        expect(made?.content ?? []).not.toContain('tk');
        expect(ids(after.saved)).toContain('tk');
      });
    }
  });

  describe('turn a container into a text block', () => {
    it('G4-5 callout with children into paragraph: the first line becomes the text, the rest stay visible, one exact undo', async () => {
      booted = await bootExact(structuredClone(CALLOUT_WITH_KIDS));
      const b = booted;

      const { after } = await exact(b, () => api(b).convert('co', 'paragraph'), () => {
        expect(concealed(b, 'co2')).toBe(false);
        expect(concealed(b, 'co3')).toBe(false);
      });

      expect(typeOf(after.saved, 'co')).toBe('paragraph');
      expect(JSON.stringify(find(after.saved, 'co')?.data)).toContain('title line');
      expect(ids(after.saved)).toEqual(expect.arrayContaining(['co2', 'co3', 'x']));
      expect(ids(after.saved)).not.toContain('co1');
      expect(ids(after.saved).indexOf('co3')).toBeLessThan(ids(after.saved).indexOf('x'));
    });

    it('G4-6 callout with children into heading: the first line becomes the text, the rest stay visible, one exact undo', async () => {
      booted = await bootExact(structuredClone(CALLOUT_WITH_KIDS));
      const b = booted;

      const { after } = await exact(b, () => api(b).convert('co', 'header', { level: 2 }), () => {
        expect(concealed(b, 'co2')).toBe(false);
        expect(concealed(b, 'co3')).toBe(false);
      });

      expect(typeOf(after.saved, 'co')).toBe('header');
      expect(JSON.stringify(find(after.saved, 'co')?.data)).toContain('title line');
      expect(ids(after.saved)).not.toContain('co1');
      expect(ids(after.saved).indexOf('co3')).toBeLessThan(ids(after.saved).indexOf('x'));
    });

    it('G4-7 list item with sub-items at depth 2 into a toggle: the sub-items stay visible under it', async () => {
      const item = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData => ({
        id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
      });

      booted = await bootExact([
        item('l0', 'top', undefined, ['l1']),
        item('l1', 'middle', 'l0', ['l2a', 'l2b']),
        item('l2a', 'deep a', 'l1'),
        item('l2b', 'deep b', 'l1'),
        P('x', 'after'),
      ]);
      const b = booted;

      const { after } = await exact(b, () => api(b).convert('l1', 'toggle'), () => {
        expect(concealed(b, 'l2a')).toBe(false);
        expect(concealed(b, 'l2b')).toBe(false);
      });

      expect(typeOf(after.saved, 'l1')).toBe('toggle');
      expect(parentOf(after.saved, 'l1')).toBe('l0');
      expect(contentOf(after.saved, 'l1')).toEqual(['l2a', 'l2b']);
    });
  });

  describe('turn into inside a table cell', () => {
    it('G4-8 a cell line into a heading (a cell refuses headings): the API changes nothing', async () => {
      booted = await bootExact([...TABLE(), P('x', 'after')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      try {
        await api(b).convert('c1', 'header', { level: 2 });
      } catch {
        // A refusal is fine too; only a change is wrong.
      }
      await settle();
      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-8b a cell line into a heading by Ctrl+Shift+2: the cell keeps its paragraph and the table is unchanged', async () => {
      booted = await bootExact([...TABLE(), P('x', 'after')]);
      const b = booted;
      const press2 = (id: string): void => {
        caretIn(b, id);
        ownEditable(b.root, id).dispatchEvent(new KeyboardEvent('keydown', {
          key: '2', code: 'Digit2', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
        }));
      };
      const before = await snapshot(b.editor, b.root);

      press2('c1');
      await settle();
      const now = await snapshot(b.editor, b.root);

      expect(typeOf(now.saved, 'c1')).toBe('paragraph');
      expect(now).toEqual(before);

      // Control: the same keys do turn a line outside the table into a heading.
      press2('x');
      await settle();
      expect(typeOf((await b.editor.save()).blocks, 'x')).toBe('header');
    });
  });

  describe('turn into inside tabs', () => {
    it('G4-9 a line in the open tab turned into a toggle, collapsed, then the other tab shown: undo restores the line and only one tab shows', async () => {
      booted = await bootExact([
        ...TABS().slice(0, 2),
        { id: 'a1', type: 'paragraph', data: { text: 'alpha' }, parent: 'ta', content: ['ak'] },
        P('ak', 'alpha kid', 'a1'),
        ...TABS().slice(3),
      ].map(block => (block.id === 'ta' ? { ...block, content: ['a1'] } : block)));
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await api(b).convert('a1', 'toggle');
      await settle();
      (blockOf(b, 'a1') as unknown as { call: (m: string) => void }).call('collapse');
      await settle();
      expect(concealed(b, 'ak'), 'the collapse did not hide the kid').toBe(true);
      await showTab(b, 'Beta');
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
      expect(b.editor.history.canUndo()).toBe(false);
      // Exactly one tab shows, and a1's kid shows with it.
      expect(concealed(b, 'a1') === concealed(b, 'b1')).toBe(false);
      expect(concealed(b, 'ak')).toBe(concealed(b, 'a1'));

      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
      expect(concealed(b, 'a1') === concealed(b, 'b1')).toBe(false);
    });
  });

  describe('duplicate', () => {
    // No rule picks the copy's open tab. Redo opens the tab that holds the caret (open question 1).
    it('G4-10 tabs block with the second tab open: the copy holds both tabs\' content, at root after the source, and shows one tab', async () => {
      booted = await bootExact([...TABS(), P('x', 'after')]);
      const b = booted;

      await showTab(b, 'Beta');
      await duplicate(b, 'tb');
      await settle();
      const saved = (await b.editor.save()).blocks;
      const order = ids(saved);
      const copy = order.find(id => typeOf(saved, id) === 'tabs' && id !== 'tb') ?? '';
      const [copyA, copyB] = contentOf(saved, copy) ?? [];
      const copyA1 = contentOf(saved, copyA)?.[0] ?? '';
      const copyB1 = contentOf(saved, copyB)?.[0] ?? '';

      expect(concealed(b, copyA1) === concealed(b, copyB1), 'exactly one tab of the copy shows').toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
      expect(concealed(b, 'b1')).toBe(false);
      expect(parentOf(saved, copy)).toBeUndefined();
      expect(order.indexOf(copy)).toBeGreaterThan(order.indexOf('b1'));
      expect(order.indexOf(copy)).toBeLessThan(order.indexOf('x'));
      expect(contentOf(saved, copy)).toHaveLength(2);
      expect(find(saved, copyA1)?.data).toEqual(find(saved, 'a1')?.data);
      expect(find(saved, copyB1)?.data).toEqual(find(saved, 'b1')?.data);
    });

    it('G4-11 a column line: the copy stays in that column, right after it', async () => {
      booted = await bootExact([...COLUMNS(), P('x', 'after')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => duplicate(b, 'l1'));
      const kids = contentOf(after.saved, 'col1') ?? [];

      expect(kids).toHaveLength(3);
      expect(kids[0]).toBe('l1');
      expect(kids[2]).toBe('l2');
      expect(find(after.saved, kids[1])?.data).toEqual(find(after.saved, 'l1')?.data);
      expect(contentOf(after.saved, 'col2')).toEqual(['r1']);
      expect(hiddenIn(after, kids[1])).toBe(false);
    });

    it('G4-12 a table: the copy\'s cells are copied once, not doubled', async () => {
      booted = await bootExact([...TABLE(), P('x', 'after')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => duplicate(b, 'tbl'));
      const tables = (after.saved as Saved[]).filter(block => block.type === 'table');
      const copy = tables.find(block => block.id !== 'tbl');

      expect(tables).toHaveLength(2);
      expect(copy?.content).toHaveLength(4);
      expect(after.saved).toHaveLength(1 + 4 + 1 + 4 + 1);
      expect(contentOf(after.saved, 'tbl')).toEqual(['c1', 'c2', 'c3', 'c4']);
      expect((copy?.content ?? []).map(id => JSON.stringify(find(after.saved, id)?.data)))
        .toEqual(['c1', 'c2', 'c3', 'c4'].map(id => JSON.stringify(find(after.saved, id)?.data)));
      expect(ids(after.saved).at(-1)).toBe('x');
    });

    it('G4-13 a database: the copy has its own rows with their bodies, once each', async () => {
      booted = await bootExact([...DATABASE(), P('x', 'after')]);
      const b = booted;

      const { after } = await exact(b, () => duplicate(b, 'db'), async () => {
        const saved = (await b.editor.save()).blocks;
        const copy = (saved as Saved[]).find(block => block.type === 'database' && block.id !== 'db')?.id ?? '';
        const body = subtree(saved, copy).filter(id => typeOf(saved, id) === 'paragraph');

        expect(body).toHaveLength(1);
        // A row body shows only in the row's page, never in the document.
        expect(concealed(b, 'rb')).toBe(true);
        expect(concealed(b, body[0])).toBe(true);
      });
      const dbs = (after.saved as Saved[]).filter(block => block.type === 'database');
      const copy = dbs.find(block => block.id !== 'db');

      expect(dbs).toHaveLength(2);
      expect(copy?.content).toHaveLength(2);
      expect(subtree(after.saved, copy?.id ?? '')).toHaveLength(3);
      expect(contentOf(after.saved, 'db')).toEqual(['row1', 'row2']);
      expect(after.saved).toHaveLength(4 + 4 + 1);
      expect(ids(after.saved).at(-1)).toBe('x');
    });

    it('G4-14 a callout nested 3 deep: the copy stays in its parent callout, with its own children', async () => {
      booted = await bootExact([
        { id: 'o1', type: 'callout', data: { emoji: '' }, content: ['o2'] },
        { id: 'o2', type: 'callout', data: { emoji: '' }, parent: 'o1', content: ['o3', 'z'] },
        { id: 'o3', type: 'callout', data: { emoji: '' }, parent: 'o2', content: ['k1', 'k2'] },
        P('k1', 'deep one', 'o3'),
        P('k2', 'deep two', 'o3'),
        P('z', 'sibling', 'o2'),
        P('x', 'after'),
      ]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => duplicate(b, 'o3'));
      const kids = contentOf(after.saved, 'o2') ?? [];

      expect(kids).toHaveLength(3);
      expect(kids[0]).toBe('o3');
      expect(kids[2]).toBe('z');
      expect(typeOf(after.saved, kids[1])).toBe('callout');
      expect(contentOf(after.saved, kids[1])).toHaveLength(2);
      expect(contentOf(after.saved, 'o3')).toEqual(['k1', 'k2']);
      expect(after.saved).toHaveLength(7 + 3);
      for (const id of subtree(after.saved, kids[1])) {
        expect(hiddenIn(after, id)).toBe(false);
      }
    });
  });

  describe('block-menu delete', () => {
    it('G4-15 tabs block with the second tab open: one undo brings it back exactly, on the same tab', async () => {
      booted = await bootExact([P('p', 'before'), ...TABS(), P('x', 'after')]);
      const b = booted;

      await showTab(b, 'Beta');
      b.editor.module.yjsManager.stopCapturing();

      const { after } = await expectExactUndo(b, () => del(b, 'tb'));

      expect(ids(after.saved)).toEqual(['p', 'x']);
      expect(concealed(b, 'b1')).toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
    });

    it('G4-16 a callout in a column holding a collapsed toggle: everything inside goes, the tree stays sound', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['col1', 'col2'] },
        { id: 'col1', type: 'column', data: {}, parent: 'cl', content: ['co', 'l2'] },
        { id: 'co', type: 'callout', data: { emoji: '' }, parent: 'col1', content: ['t', 'cz'] },
        { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'co', content: ['k'] },
        P('k', 'kid', 't'),
        P('cz', 'callout line', 'co'),
        P('l2', 'left two', 'col1'),
        { id: 'col2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
        P('r1', 'right', 'col2'),
      ]);
      const b = booted;

      await del(b, 'co');
      await settle();
      const flat = b.editor.module.blockManager.blocks.map(block => block.id);
      // save() throws in tests when the flat order and the tree disagree.
      const saved = (await b.editor.save()).blocks;

      expect(flat).toEqual(ids(saved));
      expect(ids(saved)).toEqual(['cl', 'col1', 'l2', 'col2', 'r1']);
    });

    it('G4-16b the same delete: one undo brings the callout back exactly', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['col1', 'col2'] },
        { id: 'col1', type: 'column', data: {}, parent: 'cl', content: ['co', 'l2'] },
        { id: 'co', type: 'callout', data: { emoji: '' }, parent: 'col1', content: ['t', 'cz'] },
        { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'co', content: ['k'] },
        P('k', 'kid', 't'),
        P('cz', 'callout line', 'co'),
        P('l2', 'left two', 'col1'),
        { id: 'col2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
        P('r1', 'right', 'col2'),
      ]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await del(b, 'co');
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      b.editor.history.undo();
      await settle();

      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-17 a table: the table and its cell lines go, and one undo brings them back exactly', async () => {
      booted = await bootExact([P('p', 'before'), ...TABLE(), P('x', 'after')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => del(b, 'tbl'));

      expect(ids(after.saved)).toEqual(['p', 'x']);
    });
  });

  describe('API ops on an inactive tab', () => {
    it('G4-18 insert into the hidden tab while the caret is in the open tab: the caret stays put, the new block is hidden', async () => {
      booted = await bootExact([...TABS(), P('x', 'after')]);
      const b = booted;

      caretIn(b, 'a1');
      const { after } = await exact(b, () => {
        api(b).insert('paragraph', { text: 'new' }, undefined, undefined, false, false, 'n', undefined, undefined, 'tbb');
      }, () => {
        expect(caretBlockId()).toBe('a1');
        expect(concealed(b, 'n')).toBe(true);
        expect(concealed(b, 'a1')).toBe(false);
      });

      expect(contentOf(after.saved, 'tbb')).toEqual(['b1', 'n']);
    });

    it('G4-18b insertAt into the hidden tab while the caret is in the open tab: the caret and focus stay put, the new block is hidden', async () => {
      booted = await bootExact([...TABS(), P('x', 'after')]);
      const b = booted;

      caretIn(b, 'a1');
      const { after } = await exact(b, () => {
        api(b).insertAt('paragraph', { text: 'new' }, { parentId: 'tbb', position: 'end', id: 'n' });
      }, () => {
        expect(caretBlockId()).toBe('a1');
        expect(focusBlockId()).toBe('a1');
        expect(concealed(b, 'n')).toBe(true);
        expect(concealed(b, 'a1')).toBe(false);
      });

      expect(contentOf(after.saved, 'tbb')).toEqual(['b1', 'n']);
    });

    /**
     * Lab 3 answer 4 (USER, 2026-12-12): undo and redo of an API change show the
     * changed line, so they switch to its tab. Data and model still undo exactly.
     */
    const expectUndoShowsHiddenTab = async (b: Booted, action: () => unknown): Promise<Snapshot> => {
      const before = await snapshot(b.editor, b.root);

      await action();
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      expect(caretBlockId()).toBe('a1');
      expect(concealed(b, 'b1')).toBe(true);
      expect(concealed(b, 'a1')).toBe(false);
      const after = await snapshot(b.editor, b.root);

      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.saved, 'undo: saved').toEqual(before.saved);
      expect(undone.model, 'undo: model').toEqual(before.model);
      expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
      expect(concealed(b, 'b1'), 'undo: the changed line shows').toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
      const caret = caretBlockId();

      expect(caret === null ? false : concealed(b, caret), `undo: the caret stayed in hidden ${caret}`).toBe(false);

      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved, 'redo: saved').toEqual(after.saved);
      expect(redone.model, 'redo: model').toEqual(after.model);
      expect(concealed(b, 'b1'), 'redo: the changed line shows').toBe(false);

      return after;
    };

    it('G4-19 update of a line in the hidden tab: it changes there, stays hidden, the caret stays put; undo shows that tab (lab 3 answer 4)', async () => {
      booted = await bootExact([...TABS(), P('x', 'after')]);
      const b = booted;

      caretIn(b, 'a1');
      const after = await expectUndoShowsHiddenTab(b, () => api(b).update('b1', { text: 'changed' }));

      expect(JSON.stringify(find(after.saved, 'b1')?.data)).toContain('changed');
      expect(parentOf(after.saved, 'b1')).toBe('tbb');
    });

    it('G4-20 convert of a line in the hidden tab: it changes there, stays hidden, the caret stays put; undo shows that tab (lab 3 answer 4)', async () => {
      booted = await bootExact([...TABS(), P('x', 'after')]);
      const b = booted;

      caretIn(b, 'a1');
      const after = await expectUndoShowsHiddenTab(b, () => api(b).convert('b1', 'quote'));

      expect(typeOf(after.saved, 'b1')).toBe('quote');
      expect(parentOf(after.saved, 'b1')).toBe('tbb');
    });

  });

  describe('API flat moves and index inserts next to containers', () => {
    it('G4-21 move by flat index into the middle of a table\'s cell run: the table keeps its cells and takes no stranger', async () => {
      booted = await bootExact([...TABLE(), P('x', 'outside')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      // Index 2 sits between c1 and c2.
      api(b).move(2, api(b).getBlockIndex('x'));
      await settle();
      const now = await snapshot(b.editor, b.root);

      expect(contentOf(now.saved, 'tbl')).toEqual(contentOf(before.saved, 'tbl'));
      expect(parentOf(now.saved, 'x')).toBeUndefined();
      expect(find(now.saved, 'tbl')?.data).toEqual(find(before.saved, 'tbl')?.data);
      expect(concealed(b, 'x')).toBe(false);
      // Refused outright, as the API docs say.
      expect(now).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-22 move by flat index into the middle of a column list\'s run: refused, nothing changes and nothing is undoable', async () => {
      booted = await bootExact([...COLUMNS(), P('x', 'outside')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      // Index 3 sits between l1 and l2 in the first column.
      api(b).move(3, api(b).getBlockIndex('x'));
      await settle();

      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-23 flat move of a column\'s only child out of the column: refused like moveTo, nothing changes', async () => {
      booted = await bootExact([...COLUMNS(), P('x', 'outside')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      api(b).move(api(b).getBlockIndex('x'), api(b).getBlockIndex('r1'));
      await settle();

      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G4-25 insert at the flat index right after a table: lands after the table, at root, visible', async () => {
      booted = await bootExact([...TABLE(), P('x', 'after')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => {
        api(b).insert('paragraph', { text: 'new' }, undefined, Number(api(b).getBlockIndex('tbl')) + 1, false, false, 'n');
      });

      expect(ids(after.saved)).toEqual(['tbl', 'c1', 'c2', 'c3', 'c4', 'n', 'x']);
      expect(parentOf(after.saved, 'n')).toBeUndefined();
      expect(contentOf(after.saved, 'tbl')).toEqual(['c1', 'c2', 'c3', 'c4']);
      expect(hiddenIn(after, 'n')).toBe(false);
    });

    it('G4-26 insert at the flat index right after a database: lands after the database, at root, visible', async () => {
      booted = await bootExact([...DATABASE(), P('x', 'after')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => {
        api(b).insert('paragraph', { text: 'new' }, undefined, Number(api(b).getBlockIndex('db')) + 1, false, false, 'n');
      });

      expect(ids(after.saved)).toEqual(['db', 'row1', 'rb', 'row2', 'n', 'x']);
      expect(parentOf(after.saved, 'n')).toBeUndefined();
      expect(contentOf(after.saved, 'db')).toEqual(['row1', 'row2']);
      expect(hiddenIn(after, 'n')).toBe(false);
    });
  });
});

