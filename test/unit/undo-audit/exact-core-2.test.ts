import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Undo exactness for core structural writes: container deletes, selection
 * deletes, clear, index moves, keyboard moves, reparenting and converts.
 */

type Fn = (...args: unknown[]) => unknown;

const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
const indexOf = (b: Booted, id: string): number => api(b).getBlockIndex(id) as number;

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSelection: { selectBlock: (block: Block) => void };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const block = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const key = (target: EventTarget, init: KeyboardEventInit): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
};

/** Block-selects the ids, then presses Backspace the way a user does with no text selection. */
const selectAndBackspace = (b: Booted, ids: string[]): void => {
  for (const id of ids) {
    mod(b).blockSelection.selectBlock(block(b, id));
  }
  window.getSelection()?.removeAllRanges();
  key(document.body, { key: 'Backspace', code: 'Backspace' });
};

const editableOf = (b: Booted, id: string): HTMLElement =>
  holderOf(b.root, id).querySelector<HTMLElement>('[contenteditable="true"]') ?? holderOf(b.root, id);

/** Caret-style move: the block is current and the key comes from inside it. */
const moveKey = (b: Booted, id: string, dir: 'ArrowUp' | 'ArrowDown'): void => {
  mod(b).blockManager.currentBlock = block(b, id);
  key(editableOf(b, id), { key: dir, code: dir, metaKey: true, shiftKey: true });
};

/** A refused call must leave the document unchanged and record no step. */
const expectRefused = async (b: Booted, action: () => unknown): Promise<void> => {
  const before = await snapshot(b.editor, b.root);

  try {
    await action();
  } catch {
    // A refusal may throw (BlockPlacementError); the document is what counts.
  }
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(await snapshot(b.editor, b.root)).toEqual(before);
  expect(b.editor.history.canUndo()).toBe(false);
};

const toggle = (id: string, content: string[], parent?: string, isOpen = true): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: `T ${id}`, isOpen }, content, ...(parent === undefined ? {} : { parent }) });
const callout = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content, ...(parent === undefined ? {} : { parent }) });
const list = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }) });
const columns = (left: string[], right: string[]): OutputBlockData[] => [
  { id: 'row', type: 'column_list', data: {}, content: ['col1', 'col2'] },
  { id: 'col1', type: 'column', data: {}, parent: 'row', content: left },
  { id: 'col2', type: 'column', data: {}, parent: 'row', content: right },
];
const table = (cells: string[][]): OutputBlockData => ({
  id: 'tbl',
  type: 'table',
  data: { withHeadings: false, content: [cells.map(ids => ({ blocks: ids }))] },
  content: cells.flat(),
});
const headerToggle = (id: string, content: string[], isOpen = true): OutputBlockData =>
  ({ id, type: 'header', data: { text: `H ${id}`, level: 2, isToggleable: true, isOpen }, content });

describe('core structural writes undo exactly (part 2)', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(blocks);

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

  describe('CORE-29 delete a container that promotes its children', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top toggle', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['top callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['top paragraph with children', [{ ...P('box', 'parent'), content: ['c1', 'c2'] }, P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['inside a toggle', [toggle('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['inside a callout', [callout('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['inside a column', [...columns(['box'], ['x']), toggle('box', ['c1', 'c2'], 'col1'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('x', 'right', 'col2'), P('out', 'out')]],
      ['nested list', [list('box', 'parent', undefined, ['c1', 'c2']), list('c1', 'one', 'box'), list('c2', 'two', 'box'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-29 delete container promoting children: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'delete', indexOf(b, 'box')).then(() => undefined));

        expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'box' })]));
      });
    }
  });

  describe('CORE-30 delete a deletesChildren container with its subtree', () => {
    const cases: Array<[string, string, OutputBlockData[]]> = [
      ['column_list', 'row', [P('a', 'a'), ...columns(['x'], ['y']), P('x', 'left', 'col1'), P('y', 'right', 'col2'), P('out', 'out')]],
      ['tabs', 'tabs', [
        P('a', 'a'),
        { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['x'] },
        P('x', 'alpha body', 't1'),
        { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 't2'),
        P('out', 'out'),
      ]],
      ['one tab of two', 't2', [
        P('a', 'a'),
        { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['x'] },
        P('x', 'alpha body', 't1'),
        { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 't2'),
        P('out', 'out'),
      ]],
      ['database with rows', 'db', [
        P('a', 'a'),
        {
          id: 'db',
          type: 'database',
          content: ['r1', 'r2'],
          data: {
            title: 'Projects',
            schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
            views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
            activeViewId: 'v1',
          },
        },
        { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'First' }, position: 'a0' }, content: ['k'] },
        P('k', 'row page body', 'r1'),
        { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second' }, position: 'a1' } },
        P('out', 'out'),
      ]],
    ];

    for (const [name, target, blocks] of cases) {
      it(`CORE-30 delete deletesChildren container: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'delete', indexOf(b, target)).then(() => undefined));

        expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: target })]));
      });
    }
  });

  it('CORE-31 delete the last child of a column unwraps the column_list', async () => {
    const b = await boot([P('a', 'a'), ...columns(['x'], ['y']), P('x', 'left', 'col1'), P('y', 'right', 'col2'), P('out', 'out')]);

    const { after } = await expectExactUndo(b, () => call(b, 'delete', indexOf(b, 'x')).then(() => undefined));

    expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'x' })]));
  });

  describe('CORE-32 Backspace on a multi-block selection', () => {
    const cases: Array<[string, OutputBlockData[], string[]]> = [
      ['top', [P('a', 'a'), P('b', 'b'), P('c', 'c'), P('d', 'd')], ['b', 'c']],
      ['toggle', [toggle('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], ['c1', 'c2']],
      ['nested list', [list('l1', 'one', undefined, ['l2']), list('l2', 'two', 'l1'), list('l3', 'three'), P('out', 'out')], ['l2', 'l3']],
    ];

    for (const [name, blocks, ids] of cases) {
      it(`CORE-32 selection Backspace deletes several blocks: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => selectAndBackspace(b, ids));

        expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: ids[0] })]));
      });
    }
  });

  it('CORE-33 selection Backspace on every block inserts a replacement', async () => {
    const b = await boot([P('a', 'a'), P('b', 'b'), P('c', 'c')]);

    const { after } = await expectExactUndo(b, () => selectAndBackspace(b, ['a', 'b', 'c']));

    expect(after.model.blocks).toHaveLength(1);
  });

  describe('CORE-34 selection Backspace empties a container', () => {
    const cases: Array<[string, OutputBlockData[], string[]]> = [
      ['callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')], ['c1', 'c2']],
      ['toggle', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')], ['c1', 'c2']],
      ['table cell', [P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')], ['c1', 'c2']],
    ];

    for (const [name, blocks, ids] of cases) {
      it(`CORE-34 delete every child of a container via selection: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => selectAndBackspace(b, ids));

        expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1' })]));
      });
    }
  });

  it('CORE-36 blocks.clear() right after load', async () => {
    const b = await boot([P('a', 'a'), toggle('box', ['c1']), P('c1', 'one', 'box'), P('out', 'out')]);

    const { after } = await expectExactUndo(b, () => call(b, 'clear').then(() => undefined));

    expect(after.model.blocks).toHaveLength(1);
  });

  it('CORE-36 blocks.clear() right after an update opens its own step', async () => {
    const b = await boot([P('a', 'a'), P('out', 'out')]);

    await call(b, 'update', 'a', { text: 'edited' });
    const middle = await snapshot(b.editor, b.root);

    await call(b, 'clear');
    await settle();
    b.editor.history.undo();
    await settle();

    expect(await snapshot(b.editor, b.root)).toEqual(middle);
  });

  it('CORE-36 control: blocks.delete right after an update opens its own step', async () => {
    const b = await boot([P('a', 'a'), P('out', 'out')]);

    await call(b, 'update', 'a', { text: 'edited' });
    const middle = await snapshot(b.editor, b.root);

    await call(b, 'delete', indexOf(b, 'out'));
    await settle();
    b.editor.history.undo();
    await settle();

    expect(await snapshot(b.editor, b.root)).toEqual(middle);
  });

  describe('CORE-37 blocks.move within one parent', () => {
    const cases: Array<[string, OutputBlockData[], string, string]> = [
      ['top', [P('a', 'a'), P('b', 'b'), P('c', 'c')], 'a', 'c'],
      ['toggle', [P('a', 'a'), toggle('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], 'c1', 'c3'],
      ['callout', [P('a', 'a'), callout('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], 'c1', 'c3'],
      ['column', [P('a', 'a'), ...columns(['c1', 'c2', 'c3'], ['y']), P('c1', 'one', 'col1'), P('c2', 'two', 'col1'), P('c3', 'three', 'col1'), P('y', 'right', 'col2'), P('out', 'out')], 'c1', 'c3'],
    ];

    for (const [name, blocks, to, from] of cases) {
      it(`CORE-37 move by index within a parent: ${name}`, async () => {
        const b = await boot(blocks);

        const { after, before } = await expectExactUndo(b, () => {
          api(b).move(indexOf(b, to), indexOf(b, from));
        });

        expect(after.dom).not.toEqual(before.dom);
      });
    }
  });

  describe('CORE-38 blocks.move across a container edge', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['toggle', [P('a', 'a'), toggle('box', ['c1']), P('c1', 'one', 'box'), P('out', 'out')]],
      ['callout', [P('a', 'a'), callout('box', ['c1']), P('c1', 'one', 'box'), P('out', 'out')]],
      ['nested list', [P('a', 'a'), list('box', 'parent', undefined, ['c1']), list('c1', 'one', 'box'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-38 move a root block into a container by index: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => {
          api(b).move(indexOf(b, 'c1'), indexOf(b, 'a'));
        });

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'a', parent: 'box' })]));
      });
    }

    it('CORE-38 move into a column is refused with no step', async () => {
      const b = await boot([P('a', 'a'), ...columns(['c1'], ['y']), P('c1', 'one', 'col1'), P('y', 'right', 'col2'), P('out', 'out')]);

      await expectRefused(b, () => api(b).move(indexOf(b, 'c1'), indexOf(b, 'a')));
    });

    it('CORE-38 move into a table cell is refused with no step', async () => {
      const b = await boot([P('a', 'a'), table([['c1'], ['c2']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('out', 'out')]);

      await expectRefused(b, () => api(b).move(indexOf(b, 'c1'), indexOf(b, 'a')));
    });
  });

  describe('CORE-40 moveTo a block that has its own children', () => {
    const cases: Array<[string, OutputBlockData[], string]> = [
      ['toggle at the root', [toggle('t', ['k1', 'k2']), P('k1', 'one', 't'), P('k2', 'two', 't'), P('x', 'x')], 't'],
      ['toggle out of a toggle', [toggle('o', ['t']), toggle('t', ['k1', 'k2'], 'o'), P('k1', 'one', 't'), P('k2', 'two', 't'), P('x', 'x')], 't'],
      ['nested list', [list('t', 'parent', undefined, ['k1', 'k2']), list('k1', 'one', 't'), list('k2', 'two', 't'), P('x', 'x')], 't'],
      ['toggle heading', [headerToggle('t', ['k1', 'k2']), P('k1', 'one', 't'), P('k2', 'two', 't'), P('x', 'x')], 't'],
    ];

    for (const [name, blocks, id] of cases) {
      it(`CORE-40 moveTo carries a subtree: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => {
          api(b).moveTo(id, { parentId: null, position: 'end' });
        });

        expect((after.saved as Array<{ id: string }>).at(-1)?.id).not.toBe('x');
      });
    }
  });

  it('CORE-41 move a block inside a table cell', async () => {
    const b = await boot([P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')]);

    const { after, before } = await expectExactUndo(b, async () => {
      api(b).move(indexOf(b, 'c1'), indexOf(b, 'c2'));
      await settle();
    });

    expect(after.saved).not.toEqual(before.saved);
  });

  describe('CORE-42 Cmd+Shift+Up and Down on the current block', () => {
    const cases: Array<[string, OutputBlockData[], string]> = [
      ['top', [P('a', 'a'), P('b', 'b'), P('c', 'c')], 'b'],
      ['toggle', [P('a', 'a'), toggle('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], 'c2'],
      ['callout', [P('a', 'a'), callout('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], 'c2'],
      ['column', [P('a', 'a'), ...columns(['c1', 'c2', 'c3'], ['y']), P('c1', 'one', 'col1'), P('c2', 'two', 'col1'), P('c3', 'three', 'col1'), P('y', 'right', 'col2'), P('out', 'out')], 'c2'],
      ['nested list', [list('l1', 'one', undefined, ['c1', 'c2', 'c3']), list('c1', 'a', 'l1'), list('c2', 'b', 'l1'), list('c3', 'c', 'l1'), P('out', 'out')], 'c2'],
      ['table cell', [P('a', 'a'), table([['c1', 'c2', 'c3'], ['y']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('y', 'other', 'tbl'), P('out', 'out')], 'c2'],
    ];

    for (const [name, blocks, id] of cases) {
      for (const dir of ['ArrowUp', 'ArrowDown'] as const) {
        it(`CORE-42 Cmd+Shift+${dir === 'ArrowUp' ? 'Up' : 'Down'} moves the block: ${name}`, async () => {
          const b = await boot(blocks);

          const { after, before } = await expectExactUndo(b, () => moveKey(b, id, dir));

          expect(after.saved).not.toEqual(before.saved);
        });
      }
    }
  });

  describe('CORE-43 Cmd+Shift+Up with a multi-block selection', () => {
    const cases: Array<[string, OutputBlockData[], string[]]> = [
      ['top', [P('a', 'a'), P('b', 'b'), P('c', 'c'), P('d', 'd')], ['c', 'd']],
      ['toggle', [P('a', 'a'), toggle('box', ['c1', 'c2', 'c3']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('c3', 'three', 'box'), P('out', 'out')], ['c2', 'c3']],
    ];

    for (const [name, blocks, ids] of cases) {
      it(`CORE-43 group move up: ${name}`, async () => {
        const b = await boot(blocks);

        const { after, before } = await expectExactUndo(b, () => {
          for (const id of ids) {
            mod(b).blockSelection.selectBlock(block(b, id));
          }
          window.getSelection()?.removeAllRanges();
          key(document.body, { key: 'ArrowUp', code: 'ArrowUp', metaKey: true, shiftKey: true });
        });

        expect(after.saved).not.toEqual(before.saved);
      });
    }
  });

  describe('CORE-44 setBlockParent nests a root block', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['under a paragraph', [P('a', 'a'), P('b', 'b'), P('out', 'out')]],
      ['under a toggle', [toggle('a', ['x']), P('x', 'x', 'a'), P('b', 'b'), P('out', 'out')]],
      ['under a callout', [callout('a', ['x']), P('x', 'x', 'a'), P('b', 'b'), P('out', 'out')]],
      ['under a list item', [list('a', 'one'), list('b', 'two'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-44 setBlockParent nests: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => {
          api(b).setBlockParent('b', 'a');
        });

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', parent: 'a' })]));
      });
    }
  });

  describe('CORE-45 setBlockParent to null', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['toggle', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
      ['column', [...columns(['c1', 'c2'], ['y']), P('c1', 'one', 'col1'), P('c2', 'two', 'col1'), P('y', 'right', 'col2'), P('out', 'out')]],
      ['column, last child', [...columns(['c1'], ['y']), P('c1', 'one', 'col1'), P('y', 'right', 'col2'), P('out', 'out')]],
      ['nested list', [list('box', 'parent', undefined, ['c1', 'c2']), list('c1', 'one', 'box'), list('c2', 'two', 'box'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-45 setBlockParent unnests to the root: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => {
          api(b).setBlockParent('c1', null);
        });

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1' })]));
        expect((after.saved as Array<{ id: string; parent?: string }>).find(x => x.id === 'c1')?.parent).toBeUndefined();
      });
    }
  });

  describe('CORE-46 setBlockParent under a collapsed toggle', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['toggle', [toggle('t', ['k'], undefined, false), P('k', 'kid', 't'), P('b', 'b'), P('out', 'out')]],
      ['toggle heading', [headerToggle('t', ['k'], false), P('k', 'kid', 't'), P('b', 'b'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-46 nest under a closed container hides the block; redo opens it (lab 3 answer 4): ${name}`, async () => {
        const b = await boot(blocks);

        // Collapsed-parent hiding is the `hidden` class (hierarchy.ts hideUnderCollapsedParent); the harness DOM layer does not read classes.
        const hidden = (): boolean => holderOf(b.root, 'b').classList.contains('hidden');
        const before = await snapshot(b.editor, b.root);

        api(b).setBlockParent('b', 't');
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const after = await snapshot(b.editor, b.root);

        expect(hidden(), 'after').toBe(true);

        b.editor.history.undo();
        await settle();
        expect(await snapshot(b.editor, b.root), 'undo').toEqual(before);
        expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

        // Lab 3 answer 4 (USER, 2026-12-12): redo of an API change opens the container so b shows.
        b.editor.history.redo();
        await settle();
        const redone = await snapshot(b.editor, b.root);

        expect(redone.saved, 'redo: saved').toEqual(after.saved);
        expect(redone.model, 'redo: model').toEqual(after.model);
        expect(hidden(), 'redo').toBe(false);

        b.editor.history.undo();
        await settle();
        const undoneAgain = await snapshot(b.editor, b.root);

        expect(undoneAgain.saved, 'undo again: saved').toEqual(before.saved);
        expect(undoneAgain.model, 'undo again: model').toEqual(before.model);
        expect(hidden(), 'undo again').toBe(false);
        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', parent: 't' })]));
      });
    }
  });

  it('CORE-47 setBlockParent onto a page block is refused with no step', async () => {
    const b = await boot([{ id: 'pg', type: 'page', data: { pageId: 'p1' } }, P('b', 'b')]);

    await expectRefused(b, () => api(b).setBlockParent('b', 'pg'));
  });

  describe('CORE-49 convert inside a table cell', () => {
    // A cell refuses a heading; table-cell-restricted-convert.test.ts covers that.
    for (const target of ['quote', 'list']) {
      it(`CORE-49 convert a table-cell paragraph to ${target}`, async () => {
        const b = await boot([P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')]);

        const { after } = await expectExactUndo(b, async () => {
          await call(b, 'convert', 'c1', target);
          await settle();
        });

        expect(after.model.blocks).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1', type: target })]));
      });
    }
  });

  describe('CORE-50 convert keeps colour and checked state', () => {
    const checklist = (id: string, parent?: string, content?: string[]): OutputBlockData => ({
      id,
      type: 'list',
      data: { text: 'x', style: 'checklist', checked: true, textColor: 'red' },
      ...(parent === undefined ? {} : { parent }),
      ...(content === undefined ? {} : { content }),
    });
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [checklist('l'), P('out', 'out')]],
      ['nested list', [list('p', 'parent', undefined, ['l']), checklist('l', 'p'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-50 checklist to bulleted keeps carried fields: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'convert', 'l', 'list', { style: 'unordered' }).then(() => undefined));

        expect(after.saved).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: 'l', data: expect.objectContaining({ style: 'unordered' }) }),
        ]));
      });
    }
  });

  describe('CORE-51 convert a container with children into text', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [toggle('t', ['k']), P('k', 'kid', 't'), P('out', 'out')]],
      ['inside a toggle', [toggle('o', ['t']), toggle('t', ['k'], 'o'), P('k', 'kid', 't'), P('out', 'out')]],
      ['inside a callout', [callout('o', ['t']), toggle('t', ['k'], 'o'), P('k', 'kid', 't'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-51 toggle to paragraph keeps children nested: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'convert', 't', 'paragraph').then(() => undefined));

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 't', type: 'paragraph' })]));
      });
    }
  });

  describe('CORE-52 toggle heading to plain heading releases children', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [headerToggle('h', ['k1', 'k2']), P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')]],
      ['inside a callout', [callout('o', ['h']), { ...headerToggle('h', ['k1', 'k2']), parent: 'o' }, P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-52 children become siblings: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'convert', 'h', 'header', { isToggleable: false }).then(() => undefined));

        expect((after.saved as Array<{ id: string; parent?: string }>).find(x => x.id === 'k1')?.parent).not.toBe('h');
      });
    }
  });

  describe('CORE-53 heading to toggle heading adopts the following section', () => {
    const section = (parent?: string): OutputBlockData[] => {
      const at = (x: OutputBlockData): OutputBlockData => (parent === undefined ? x : { ...x, parent });

      return [
        at({ id: 'h', type: 'header', data: { text: 'Head', level: 2 } }),
        at(P('a', 'a')),
        at(P('b', 'b')),
        at({ id: 'h2', type: 'header', data: { text: 'Next', level: 2 } }),
      ];
    };
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [...section(), P('out', 'out')]],
      ['inside a callout', [callout('o', ['h', 'a', 'b', 'h2']), ...section('o'), P('out', 'out')]],
      ['inside a column', [...columns(['h', 'a', 'b', 'h2'], ['y']), ...section('col1'), P('y', 'right', 'col2'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-53 adopt the section: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'convert', 'h', 'header', { isToggleable: true }).then(() => undefined));

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'a', parent: 'h' })]));
      });
    }
  });

  it('CORE-54 convert a callout whose text lives in its first child', async () => {
    const b = await boot([callout('co', ['f', 'k']), P('f', 'Hi', 'co'), P('k', 'kid', 'co'), P('out', 'out')]);

    const { after } = await expectExactUndo(b, () => call(b, 'convert', 'co', 'paragraph').then(() => undefined));

    expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'co', type: 'paragraph' })]));
  });

  describe('CORE-55 convert a paragraph into a callout', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [P('a', 'hello'), P('out', 'out')]],
      ['inside a toggle', [toggle('o', ['a']), P('a', 'hello', 'o'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-55 paragraph to callout: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'convert', 'a', 'callout').then(() => undefined));

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'a', type: 'callout' })]));
      });
    }
  });
});
