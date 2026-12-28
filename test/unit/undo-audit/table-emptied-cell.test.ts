import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * A delete that empties a table cell leaves one empty line in it. Undo and redo
 * take that line away and bring it back in the same step as the delete, and the
 * page, the document's cells and the table's child list name the same lines.
 */

interface Cell { blocks: string[]; colspan?: number; mergedInto?: [number, number] }

const table = (content: Cell[][]): OutputBlockData => ({
  id: 'tbl',
  type: 'table',
  data: { withHeadings: false, withHeadingColumn: false, content },
  content: content.flat().flatMap(cell => cell.blocks),
});
const lines = (...ids: string[]): OutputBlockData[] => ids.map(id => P(id, `cell ${id}`, 'tbl'));
const cell = (...blocks: string[]): Cell => ({ blocks });

const TABLE = (): OutputBlockData[] => [
  table([[cell('x1'), cell('x2')], [cell('x3'), cell('x4')]]),
  ...lines('x1', 'x2', 'x3', 'x4'),
];

/**
 * [what the delete covers, document, first line, last line, lines left in each cell].
 * Text of the last line joins the first one; whole cells between the two keep their lines.
 */
const SHAPES: Array<[string, () => OutputBlockData[], string, string, number[]]> = [
  ['the last two cells', TABLE, 'x3', 'x4', [1, 1, 1, 1]],
  ['three cells', TABLE, 'x1', 'x3', [1, 1, 1, 1]],
  ['a whole row between two cells', () => [
    table([[cell('x1'), cell('x2')], [cell('r1'), cell('r2')], [cell('x3'), cell('x4')]]),
    ...lines('x1', 'x2', 'r1', 'r2', 'x3', 'x4'),
  ], 'x2', 'x3', [1, 1, 1, 1, 1, 1]],
  ['a merged cell', () => [
    table([[cell('x1'), cell('x2')], [{ blocks: ['m'], colspan: 2 }, { blocks: [], mergedInto: [1, 0] }], [cell('x3'), cell('x4')]]),
    ...lines('x1', 'x2', 'm', 'x3', 'x4'),
  ], 'x2', 'x3', [1, 1, 1, 1, 1]],
  ['an end in a merged cell', () => [
    table([[cell('x1'), cell('x2')], [{ blocks: ['m'], colspan: 2 }, { blocks: [], mergedInto: [1, 0] }]]),
    ...lines('x1', 'x2', 'm'),
  ], 'x2', 'm', [1, 1, 1]],
  ['a cell of several lines', () => [
    table([[cell('x1'), cell('a', 'b', 'c')], [cell('x3'), cell('x4')]]),
    ...lines('x1', 'a', 'b', 'c', 'x3', 'x4'),
  ], 'x1', 'x3', [1, 3, 1, 1]],
  ['the first lines of the last cell', () => [
    table([[cell('x1'), cell('a', 'b', 'c')], [cell('x3'), cell('x4')]]),
    ...lines('x1', 'a', 'b', 'c', 'x3', 'x4'),
  ], 'x1', 'b', [1, 1, 1, 1]],
  ['all lines of the last cell', () => [
    table([[cell('x1'), cell('a', 'b', 'c')], [cell('x3'), cell('x4')]]),
    ...lines('x1', 'a', 'b', 'c', 'x3', 'x4'),
  ], 'x1', 'c', [1, 1, 1, 1]],
  ['a nested list in the last cell', () => [
    table([[cell('x1'), cell('l1')], [cell('x3'), cell('x4')]]),
    ...lines('x1'),
    { id: 'l1', type: 'list', data: { text: 'item', style: 'unordered' }, parent: 'tbl', content: ['l2'] },
    { id: 'l2', type: 'list', data: { text: 'nested', style: 'unordered', depth: 1 }, parent: 'l1' },
    ...lines('x3', 'x4'),
  ], 'x1', 'l2', [1, 1, 1, 1]],
  ['a cell with a nested list', () => [
    table([[cell('x1'), cell('l1')], [cell('x3'), cell('x4')]]),
    ...lines('x1'),
    { id: 'l1', type: 'list', data: { text: 'item', style: 'unordered' }, parent: 'tbl', content: ['l2'] },
    { id: 'l2', type: 'list', data: { text: 'nested', style: 'unordered', depth: 1 }, parent: 'l1' },
    ...lines('x3', 'x4'),
  ], 'x1', 'x3', [1, 1, 1, 1]],
];

interface Internals {
  blockManager: {
    setCurrentBlockByChildNode: (node: Node) => void;
    getBlockById: (id: string) => { contentIds: readonly string[]; parentId: string | null } | undefined;
  };
  yjsManager: {
    encodeStateAsUpdate: () => Uint8Array;
    applyRemoteUpdate: (update: Uint8Array) => void;
    onDocUpdate: (fn: (update: Uint8Array, origin: unknown) => void) => () => void;
  };
}

type Cells = string[][][];

const internals = (b: Booted): Internals => b.editor.module as unknown as Internals;

const cellsOf = (blocks: OutputBlockData[]): Cells => {
  const { content } = blocks.find(block => block.id === 'tbl')?.data as { content: Cell[][] };

  // A cell under a merged one is not drawn.
  return content.map(row => row.filter(({ mergedInto }) => mergedInto === undefined).map(({ blocks: ids }) => ids));
};

const shownCells = (b: Booted): Cells =>
  Array.from(b.root.querySelectorAll('[data-blok-table-row]')).map(row =>
    Array.from(row.querySelectorAll('[data-blok-table-cell]')).map(shown =>
      Array.from(shown.querySelectorAll('[data-blok-id]')).map(line => line.getAttribute('data-blok-id') ?? '')
        // A nested list item shows in the cell, but belongs to its list.
        .filter(id => internals(b).blockManager.getBlockById(id)?.parentId === 'tbl')));

/** The page, the document and the save name the same lines in the same cells. */
const expectAgreement = async (b: Booted, when: string): Promise<Cells> => {
  await settle();
  const doc = b.editor.module.yjsManager.toJSON();
  const cells = cellsOf(doc);
  const named = cells.flat(2).sort();

  expect(shownCells(b), `${when}: page and document`).toEqual(cells);
  expect([...doc.find(block => block.id === 'tbl')?.content ?? []].sort(), `${when}: document's child list`).toEqual(named);
  expect([...internals(b).blockManager.getBlockById('tbl')?.contentIds ?? []].sort(), `${when}: page's child list`).toEqual(named);
  expect(cellsOf((await b.editor.save()).blocks), `${when}: save`).toEqual(cells);
  expect(cells.flat().filter(ids => ids.length === 0), `${when}: cells with no line`).toEqual([]);

  return cells;
};

const fieldOf = (b: Booted, id: string): HTMLElement => {
  const field = holderOf(b.root, id).querySelector<HTMLElement>('[contenteditable="true"]');

  if (field === null) {
    throw new Error(`no field in ${id}`);
  }

  return field;
};

const pressOver = async (b: Booted, key: string, from: string, to: string): Promise<void> => {
  const start = fieldOf(b, from);
  const end = fieldOf(b, to);
  const range = document.createRange();

  if (start.firstChild === null || end.firstChild === null) {
    throw new Error('no text to select');
  }
  start.focus();
  range.setStart(start.firstChild, 2);
  range.setEnd(end.firstChild, 2);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  internals(b).blockManager.setCurrentBlockByChildNode(start);
  start.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

const typeInto = async (b: Booted, id: string, text: string): Promise<void> => {
  const field = fieldOf(b, id);

  field.focus();
  field.textContent = text;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  await settle();
};

describe('a cell a delete emptied', () => {
  const booted: Booted[] = [];
  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    const b = await bootExact(blocks);

    booted.push(b);

    return b;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const b of booted.splice(0)) {
      await b.destroy();
    }
    vi.restoreAllMocks();
  });

  for (const key of ['x', 'Backspace', 'Delete']) {
    for (const [name, blocks, from, to, left] of SHAPES) {
      it(`${key} over ${name}: every undo and redo is exact`, async () => {
        const b = await boot(blocks());
        const { history } = b.editor;
        const before = await snapshot(b.editor, b.root);

        await pressOver(b, key, from, to);
        expect((await expectAgreement(b, 'the delete')).flat().map(ids => ids.length)).toEqual(left);
        const after = await snapshot(b.editor, b.root);

        for (const round of [1, 2, 3]) {
          history.undo();
          await expectAgreement(b, `undo ${round}`);
          expect(await snapshot(b.editor, b.root), `undo ${round}`).toEqual(before);
          expect(history.canUndo(), `undo ${round}: a step is left`).toBe(false);

          history.redo();
          await expectAgreement(b, `redo ${round}`);
          expect(await snapshot(b.editor, b.root), `redo ${round}`).toEqual(after);
          expect(history.canRedo(), `redo ${round}: a step is left`).toBe(false);
        }
      });
    }
  }

  it('survives a burst of undos and redos', async () => {
    const b = await boot(TABLE());
    const { history } = b.editor;

    await pressOver(b, 'Backspace', 'x1', 'x4');
    const after = await expectAgreement(b, 'the delete');

    history.undo();
    await settle();
    history.redo();
    await settle();
    history.undo();
    await settle();
    history.undo();
    history.undo();
    history.undo();
    history.redo();
    expect(await expectAgreement(b, 'the redos')).toEqual(after);
    history.redo();
    history.redo();
    await expectAgreement(b, 'the redos past the end');
    history.undo();
    expect(await expectAgreement(b, 'the last undo')).toEqual([[['x1'], ['x2']], [['x3'], ['x4']]]);
  });

  it('keeps text typed into the line in its cell', async () => {
    const b = await boot(TABLE());
    const { history } = b.editor;

    await pressOver(b, 'x', 'x3', 'x4');
    for (const step of ['undo', 'redo', 'undo', 'redo'] as const) {
      history[step]();
      await settle();
    }

    const line = (await expectAgreement(b, 'the redo'))[1][1][0];

    await typeInto(b, line, 'typed there');
    await expectAgreement(b, 'the typing');

    const saved = (await b.editor.save()).blocks.find(block => block.id === line);

    expect(saved?.parent).toBe('tbl');
    expect(JSON.stringify(saved?.data.text)).toContain('typed there');
  });

  it('leaves the caret where the text was joined', async () => {
    const b = await boot(TABLE());

    await pressOver(b, 'x', 'x3', 'x4');

    const caret = window.getSelection()?.getRangeAt(0);
    const before = document.createRange();

    before.setStart(fieldOf(b, 'x3'), 0);
    before.setEnd(caret?.startContainer ?? b.root, caret?.startOffset ?? 0);

    expect(fieldOf(b, 'x3')).toHaveFocus();
    expect(before.toString()).toBe('cex');
  });

  it('opens a saved cell with no line, and that writes nothing', async () => {
    const onChange = vi.fn();
    const stored = [table([[cell('x1'), cell()], [cell('x3'), cell('x4')]]), ...lines('x1', 'x3', 'x4')];
    const b = await bootExact(stored, { onChange });

    booted.push(b);
    await settle();

    expect(onChange).not.toHaveBeenCalled();
    expect(b.editor.history.canUndo()).toBe(false);
    expect((await expectAgreement(b, 'the open')).flat().map(ids => ids.length)).toEqual([1, 1, 1, 1]);
  });

  describe('with a second editor', () => {
    const connect = async (blocks: OutputBlockData[]): Promise<{ a: Booted; b: Booted }> => {
      const a = await boot(blocks);
      const b = await boot([]);
      const [one, two] = [internals(a).yjsManager, internals(b).yjsManager];

      // Both ways: an edit by B stays pending in A until A has all of B's earlier ones.
      two.applyRemoteUpdate(one.encodeStateAsUpdate());
      one.applyRemoteUpdate(two.encodeStateAsUpdate());
      one.onDocUpdate((update, origin) => {
        if (origin !== 'remote') {
          two.applyRemoteUpdate(update);
        }
      });
      two.onDocUpdate((update, origin) => {
        if (origin !== 'remote') {
          one.applyRemoteUpdate(update);
        }
      });
      await settle();

      return { a, b };
    };

    it.each(SHAPES)('shows the same lines in both editors at every step: %s', async (_name, blocks, from, to, left) => {
      const { a, b } = await connect(blocks());

      await pressOver(a, 'x', from, to);
      expect((await expectAgreement(b, 'B, the delete')).flat().map(ids => ids.length)).toEqual(left);
      expect(await expectAgreement(b, 'B, the delete')).toEqual(await expectAgreement(a, 'A, the delete'));

      for (const step of ['undo', 'redo', 'undo', 'redo'] as const) {
        a.editor.history[step]();
        await settle();
        expect(await expectAgreement(b, `B, ${step}`)).toEqual(await expectAgreement(a, `A, ${step}`));
      }
    });

    // An undo never deletes another person's words, so the step waits until they are gone.
    it('keeps what the other person typed into the line, and undoes the delete once it is gone', async () => {
      const { a, b } = await connect(TABLE());

      await pressOver(a, 'x', 'x3', 'x4');
      const line = (await expectAgreement(a, 'the delete'))[1][1][0];

      await typeInto(b, line, 'from B');
      a.editor.history.undo();

      for (const editor of [a, b]) {
        expect(await expectAgreement(editor, 'the undo')).toEqual([[['x1'], ['x2']], [['x3'], [line]]]);
        const kept = (await editor.editor.save()).blocks.find(block => block.id === line);

        expect(kept?.parent).toBe('tbl');
        expect(JSON.stringify(kept?.data.text)).toContain('from B');
      }

      await typeInto(b, line, '');
      a.editor.history.undo();
      for (const editor of [a, b]) {
        expect(await expectAgreement(editor, 'the second undo')).toEqual([[['x1'], ['x2']], [['x3'], ['x4']]]);
        expect(JSON.stringify((await editor.editor.save()).blocks.find(block => block.id === 'x4')?.data.text)).toContain('cell x4');
      }
    });
  });
});
