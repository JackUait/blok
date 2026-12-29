import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';
import { UndoHistory } from '../../../../../src/components/modules/yjs/undo-history';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

const storeOf = (clientId: number): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());

  (store.blocksMap.doc as Y.Doc).clientID = clientId;

  return store;
};
const sync = (a: DocumentStore, b: DocumentStore): void => {
  b.applyRemoteUpdate(a.encodeStateAsUpdate(b.getStateVector()));
  a.applyRemoteUpdate(b.encodeStateAsUpdate(a.getStateVector()));
};
const cell = (row: number, col: number, more = {}): Record<string, unknown> => ({ id: `c${col}`, rowId: `r${row}`, blocks: [`l${row}${col}`], ...more });
const line = (id: string): { id: string; type: string; data: { text: string } } => ({ id, type: 'paragraph', data: { text: id } });

const blok = (): BlokModules => ({
  BlockManager: { currentBlock: undefined, getBlockById: vi.fn(), getBlockByChildNode: vi.fn(), blocks: [] },
  Caret: { setToBlock: vi.fn(), setToInput: vi.fn(), positions: { START: 'start', END: 'end', DEFAULT: 'default' } },
} as unknown as BlokModules);

/** One page inserts a table, the other writes into it, the first one undoes. */
describe('undo of a table another page wrote into', () => {
  let mine: DocumentStore;
  let other: DocumentStore;
  let history: UndoHistory;

  const ids = (): string[][] => [mine, other].map((store) => store.toJSON().map(({ id }) => id ?? ''));
  const undoAfter = (write: () => void): string[][] => {
    write();
    sync(mine, other);
    history.undo();
    sync(mine, other);

    return ids();
  };

  beforeEach(() => {
    mine = storeOf(1);
    other = storeOf(2);
    mine.fromJSON([line('first')]);
    sync(mine, other);
    history = new UndoHistory(mine.undoScope, blok());
    mine.transact(() => {
      mine.addBlock({ id: 'table', type: 'table', data: { withHeadings: false, content: [[cell(0, 0), cell(0, 1)], [cell(1, 0), cell(1, 1)]] } });
      ['l00', 'l01', 'l10', 'l11'].forEach((id) => mine.addBlock({ ...line(id), parent: 'table' }));
    }, 'local');
    sync(mine, other);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('takes the table away when the other page only measured its column width', () => {
    expect(undoAfter(() => other.updateBlockData('table', 'initialColWidth', 217.5))).toEqual([['first'], ['first']]);
  });

  it('takes the table away when two other pages measured it at the same time', () => {
    const third = storeOf(3);

    sync(mine, third);
    third.updateBlockData('table', 'initialColWidth', 180);
    expect(undoAfter(() => {
      other.updateBlockData('table', 'initialColWidth', 217.5);
      sync(mine, third);
    })).toEqual([['first'], ['first']]);
  });

  it('brings the table and its lines back with redo, and takes them away again', () => {
    const whole = [mine, other].map((store) => store.toJSON());

    undoAfter(() => other.updateBlockData('table', 'initialColWidth', 217.5));
    history.redo();
    sync(mine, other);
    [mine, other].forEach((store, at) => expect(store.toJSON()).toEqual(whole[at].map((block) => block.id === 'table'
      ? { ...block, data: { ...block.data, initialColWidth: 217.5 } }
      : block)));

    history.undo();
    sync(mine, other);
    expect(ids()).toEqual([['first'], ['first']]);
  });

  it('deletes the table again with redo when the other page measured it in between', () => {
    mine.transact(() => mine.removeBlocks(['table', 'l00', 'l01', 'l10', 'l11']), 'local');
    sync(mine, other);
    history.undo();
    sync(mine, other);
    other.updateBlockData('table', 'initialColWidth', 217.5);
    sync(mine, other);
    history.redo();
    sync(mine, other);

    expect(ids()).toEqual([['first'], ['first']]);
  });

  it.each<[string, () => void]>([
    ['dragged a column', () => other.updateBlockData('table', 'colWidths', [120, 300])],
    ['turned the header row on', () => other.updateBlockData('table', 'withHeadings', true)],
    ['changed a width that was there', () => {
      other.updateBlockData('table', 'initialColWidth', 217.5);
      other.updateBlockData('table', 'initialColWidth', 90);
    }],
    ['typed in a cell', () => other.updateBlockData('l00', 'text', 'l00 and more')],
    ['colored a cell', () => other.updateBlockData('table', 'content', [[cell(0, 0, { color: 'red' }), cell(0, 1)], [cell(1, 0), cell(1, 1)]])],
    ['added a line', () => { other.addBlock({ ...line('theirs'), parent: 'table' }); }],
    ['measured the width and typed', () => {
      other.updateBlockData('table', 'initialColWidth', 217.5);
      other.updateBlockData('l11', 'text', 'theirs');
    }],
  ])('keeps the table when somebody %s', (_name, write) => {
    undoAfter(write).forEach((left) => expect(left).toContain('table'));
  });
});

describe('undo of a block another page only filled in', () => {
  const empty = { ...line('theirs'), data: { text: '' } };
  const emptyTable = { id: 'x', type: 'table', data: { withHeadings: false, content: [[{ id: 'c0', rowId: 'r0', blocks: [] }]] } };
  const linesOf = (ids: string[]): Record<string, unknown> => ({ content: [[{ id: 'c0', rowId: 'r0', blocks: ids }]] });
  const setData = (store: DocumentStore, data: Record<string, unknown>): void => Object.entries(data).forEach(([key, value]) => store.updateBlockData('x', key, value));
  const fillCell = (store: DocumentStore, ids: string[], text = ''): void => {
    ids.forEach((id) => store.addBlock({ ...empty, id, data: { text }, parent: 'x' }));
    setData(store, linesOf(ids));
  };

  const leftAfterUndo = (block: YjsOutputBlockData, write: (store: DocumentStore) => void): string[][] => {
    const [mine, other] = [storeOf(1), storeOf(2)];

    mine.fromJSON([line('first')]);
    sync(mine, other);
    const history = new UndoHistory(mine.undoScope, blok());

    mine.addBlock(block);
    sync(mine, other);
    write(other);
    sync(mine, other);
    history.undo();
    sync(mine, other);

    return [mine, other].map((store) => store.toJSON().map(({ id }) => id ?? ''));
  };

  it.each<[string, YjsOutputBlockData, (store: DocumentStore) => void]>([
    ['the size of a picture', { id: 'x', type: 'image', data: { url: 'a.png' } }, (store) => setData(store, { naturalWidth: 320, naturalHeight: 200 })],
    ['an empty text', { id: 'x', type: 'toggle', data: {} }, (store) => setData(store, { text: '' })],
  ])('takes the block away: %s', (_name, block, write) => {
    expect(leftAfterUndo(block, write)).toEqual([['first'], ['first']]);
  });

  it.each<[string, YjsOutputBlockData, (store: DocumentStore) => void]>([
    ['resized a picture', { id: 'x', type: 'image', data: { url: 'a.png' } }, (store) => setData(store, { naturalWidth: 320, naturalHeight: 200, width: 40 })],
    ['resized a picture before its own size came', { id: 'x', type: 'image', data: { url: 'a.png' } }, (store) => {
      setData(store, { width: 40 });
      setData(store, { naturalWidth: 320, naturalHeight: 200 });
    }],
    // Kept to be safe: the last value replaced one a person set.
    ['turned the header row on and off again', { id: 'x', type: 'table', data: { content: [] } }, (store) => {
      setData(store, { withHeadings: true });
      setData(store, { withHeadings: false });
    }],
    ['wrote a caption', { id: 'x', type: 'image', data: { url: 'a.png' } }, (store) => setData(store, { caption: 'theirs' })],
    ['chose a code language', { id: 'x', type: 'code', data: { code: 'a' } }, (store) => setData(store, { language: 'json' })],
    // Where a host turns the header column on for new tables, this is a person's press.
    ['turned the header column off', emptyTable, (store) => setData(store, { withHeadingColumn: false })],
    ['turned the header column on', emptyTable, (store) => setData(store, { withHeadingColumn: true })],
    ['closed a toggle', { id: 'x', type: 'toggle', data: { text: 'x' } }, (store) => setData(store, { isOpen: false })],
    ['named a toggle', { id: 'x', type: 'toggle', data: {} }, (store) => setData(store, { text: 'theirs' })],
    ['typed in an empty cell', emptyTable, (store) => fillCell(store, ['theirs'], 'text')],
    ['pressed Enter in a cell', emptyTable, (store) => fillCell(store, ['theirs', 'second'])],
    ['added an empty line outside the cells', emptyTable, (store) => { store.addBlock({ ...empty, parent: 'x' }); }],
    ['added an empty line to a toggle', { id: 'x', type: 'toggle', data: { text: 'x' } }, (store) => { store.addBlock({ ...empty, parent: 'x' }); }],
  ])('keeps the block when somebody %s', (_name, block, write) => {
    leftAfterUndo(block, write).forEach((left) => expect(left).toContain('x'));
  });

  it('reads a big table once when another page measured its width', () => {
    const readsOf = (cells: number): number => {
      const [mine, other] = [storeOf(1), storeOf(2)];
      const ids = Array.from({ length: cells }, (_unused, at) => `l${at}`);

      mine.fromJSON([line('first')]);
      sync(mine, other);
      const history = new UndoHistory(mine.undoScope, blok());

      mine.transact(() => {
        mine.addBlock({ id: 'x', type: 'table', data: { content: [ids.map((id, at) => ({ id: `c${at}`, rowId: 'r0', blocks: [ id ] }))] } });
        ids.forEach((id) => mine.addBlock({ ...line(id), parent: 'x' }));
      }, 'local');
      sync(mine, other);
      other.updateBlockData('x', 'initialColWidth', 217.5);
      sync(mine, other);
      const reads = vi.spyOn(Y.Map.prototype, 'get');

      history.undo();
      const count = reads.mock.calls.length;

      reads.mockRestore();
      expect(mine.toJSON().map(({ id }) => id)).toEqual(['first']);

      return count;
    };

    expect(readsOf(120)).toBeLessThan(readsOf(30) * 5);
  });
});
