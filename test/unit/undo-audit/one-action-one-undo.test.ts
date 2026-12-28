import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { loadPasteEngine } from '../helpers/paste-engine';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * One user action is one undo step, however much time passes between its
 * writes: a slow machine, a big document, tool code that loads.
 */

interface Transaction { origin: unknown; changed: Map<unknown, unknown> }

interface Internals {
  blockManager: { setCurrentBlockByChildNode: (node: Node) => void; removeBlock: (...args: unknown[]) => Promise<void> };
  blockSelection: { selectBlock: (block: unknown) => void; adoptSelectionIntoNavigationMode: () => boolean };
  blockSettings: { open: (block: unknown) => Promise<void> };
  yjsManager: {
    applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
    encodeStateAsUpdate: (vector?: Uint8Array) => Uint8Array;
    getStateVector: () => Uint8Array;
    undoHistory: {
      undoManager: {
        lastChange: number;
        captureTimeout: number;
        trackedOrigins: Set<unknown>;
        doc: { on: (event: 'afterTransaction', listener: (transaction: Transaction) => void) => void };
      };
    };
  };
}

const internals = (b: Booted): Internals => b.editor.module as unknown as Internals;
const undoManager = (b: Booted): Internals['yjsManager']['undoHistory']['undoManager'] => internals(b).yjsManager.undoHistory.undoManager;

/** Longer than the typing window after which the clock opens a new step. */
const SLOW_WRITE_MS = 800;

/** Dates every write back, as if the next one came that much later. */
const slowWrites = (b: Booted): void => {
  const manager = undoManager(b);

  manager.doc.on('afterTransaction', ({ origin, changed }) => {
    if (changed.size > 0 && manager.trackedOrigins.has(origin) && manager.lastChange > 0) {
      manager.lastChange -= SLOW_WRITE_MS;
    }
  });
};

const block = (id: string, type: string, data: OutputBlockData['data'], content?: string[], parent?: string): OutputBlockData => ({
  id, type, data, ...(content === undefined ? {} : { content }), ...(parent === undefined ? {} : { parent }),
});

const ALPHA = P('a', 'alpha one');
const ZETA = P('z', 'zeta end');
const PARAGRAPHS = [ALPHA, P('b', 'beta two'), ZETA];
const TABLE = [
  block('tbl', 'table', { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] }, ['x1', 'x2']),
  P('x1', 'cell one', 'tbl'), P('x2', 'cell two', 'tbl'),
];
const COLUMNS = [
  block('cl', 'column_list', {}, ['c1', 'c2']),
  block('c1', 'column', {}, ['x', 'w'], 'cl'), P('x', 'left one', 'c1'), P('w', 'left two', 'c1'),
  block('c2', 'column', {}, ['y'], 'cl'), P('y', 'right one', 'c2'),
];
const CALLOUT = [block('co', 'callout', {}, ['k']), P('k', 'kid', 'co')];

/** [what the selection covers, document, first block, last block] */
const RANGES: Array<[string, OutputBlockData[], string, string]> = [
  ['three paragraphs', PARAGRAPHS, 'a', 'z'],
  ['a toggle', [ALPHA, block('t', 'toggle', { text: 'Title', isOpen: true }, ['k']), P('k', 'kid', 't'), ZETA], 'a', 'z'],
  ['a callout', [ALPHA, ...CALLOUT, ZETA], 'a', 'z'],
  ['columns', [ALPHA, ...COLUMNS, ZETA], 'a', 'z'],
  ['column to column', [ALPHA, ...COLUMNS, ZETA], 'x', 'y'],
  ['a table', [ALPHA, ...TABLE, ZETA], 'a', 'z'],
  ['cell to cell', [ALPHA, ...TABLE, ZETA], 'x1', 'x2'],
  ['a cell to a line below', [ALPHA, ...TABLE, P('f', 'between'), ZETA], 'x2', 'z'],
  ['tabs', [
    ALPHA,
    block('tb', 'tabs', {}, ['t1', 't2']),
    block('t1', 'tab', { title: 'One' }, ['p1'], 'tb'), P('p1', 'tab one', 't1'),
    block('t2', 'tab', { title: 'Two' }, ['p2'], 'tb'), P('p2', 'tab two', 't2'),
    ZETA,
  ], 'a', 'z'],
];

const textOf = (b: Booted, id: string): Node => {
  const holder = holderOf(b.root, id);
  const field = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(el => el.closest('[data-blok-id]') === holder);

  if (field === undefined || field.firstChild === null) {
    throw new Error(`no text in ${id}`);
  }
  field.focus();

  return field.firstChild;
};

/** Selects from the third letter of `from` to the third letter of `to`. */
const selectAcross = (b: Booted, from: string, to: string): void => {
  const end = textOf(b, to);
  const start = textOf(b, from);
  const range = document.createRange();

  range.setStart(start, 2);
  range.setEnd(end, 2);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  internals(b).blockManager.setCurrentBlockByChildNode(start);
};

const target = (): Element => document.activeElement ?? document.body;
const press = (key: string, init: KeyboardEventInit = {}): void => {
  target().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
};
const clipboard = (type: 'cut' | 'paste', data: Record<string, string>): void => {
  target().dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (format: string): string => data[format] ?? '', setData: () => undefined, types: Object.keys(data), files: [] },
  }));
};

const PAGE = { 'text/html': '<p>First</p><ul><li>one</li><li>two</li></ul><p>Last</p>', 'text/plain': 'First\n\n- one\n- two\n\nLast' };
const ACTIONS: Array<[string, () => void]> = [
  ['Backspace', (): void => press('Backspace')],
  ['Delete', (): void => press('Delete')],
  ['a letter', (): void => press('x')],
  ['Enter', (): void => press('Enter')],
  ['cut', (): void => clipboard('cut', {})],
  ['paste of a word', (): void => clipboard('paste', { 'text/plain': 'new' })],
  ['paste of several blocks', (): void => clipboard('paste', PAGE)],
];

const selectBlocks = async (b: Booted, ids: string[]): Promise<void> => {
  ids.forEach(id => internals(b).blockSelection.selectBlock(b.editor.module.blockManager.getBlockById(id)));
  internals(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

const pickRow = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    throw new Error(`no menu row "${name}"`);
  }
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  row.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  row.dispatchEvent(new MouseEvent('mousedown', init));
  row.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  row.dispatchEvent(new MouseEvent('mouseup', init));
  row.click();
  await settle();
  await settle();
};

const pickInMenu = async (b: Booted, id: string, rows: string[]): Promise<void> => {
  await internals(b).blockSettings.open(b.editor.module.blockManager.getBlockById(id));
  await settle();
  for (const row of rows) {
    await pickRow(row);
  }
};

const textsOf = (b: Booted): unknown[] => b.editor.module.yjsManager.toJSON().map(({ data }) => data.text);

const booted: Booted[] = [];
const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
  const b = await bootExact(blocks);

  booted.push(b);
  slowWrites(b);

  return b;
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  // jsdom has no layout; a press on a menu row asks for the element under it.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  await loadPasteEngine();
});

afterEach(async () => {
  for (const b of booted.splice(0)) {
    await b.destroy();
  }
  document.querySelectorAll('[data-blok-popover]').forEach(menu => menu.remove());
  Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
});

describe('one action is one undo step when its writes are slow', () => {
  describe.each(RANGES)('text selected over %s', (_name, blocks, from, to) => {
    it.each(ACTIONS)('%s', async (_action, act) => {
      const b = await boot(blocks);

      await expectExactUndo(b, async () => {
        selectAcross(b, from, to);
        act();
        await settle();
      }, { dataOnly: true });
    });
  });

  it.each(['a word', 'several blocks'])('a paste of %s over selected blocks', async (what) => {
    const b = await boot(PARAGRAPHS);

    await selectBlocks(b, ['a', 'b']);
    await expectExactUndo(b, async () => {
      clipboard('paste', what === 'a word' ? { 'text/plain': 'new' } : PAGE);
      await settle();
    }, { dataOnly: true });
  });

  it.each(['header-2', 'bulleted-list', 'callout'])('the block menu turns three paragraphs into %s', async (kind) => {
    const b = await boot(PARAGRAPHS);

    await selectBlocks(b, ['a', 'b', 'z']);
    await expectExactUndo(b, () => pickInMenu(b, 'a', ['convert-to', kind]), { dataOnly: true });
  });

  it.each([false, true])('Tab over selected blocks, Shift: %s', async (shiftKey) => {
    const nested = [{ ...ALPHA, content: ['b', 'z'] }, P('b', 'beta two', 'a'), P('z', 'zeta end', 'a')];
    const b = await boot(shiftKey ? nested : PARAGRAPHS);

    await selectBlocks(b, shiftKey ? ['b', 'z'] : ['a', 'b', 'z']);
    await expectExactUndo(b, async () => {
      press('Tab', { shiftKey, code: 'Tab', keyCode: 9 });
      await settle();
    }, { dataOnly: true });
  });

  it('the block menu deletes columns with all they hold', async () => {
    const b = await boot([ALPHA, ...COLUMNS, ZETA]);

    await selectBlocks(b, ['cl']);
    await expectExactUndo(b, () => pickInMenu(b, 'cl', ['delete']), { dataOnly: true });
  });
});

describe('the step held for a delete ends with it', () => {
  it('a letter typed after the delete is a step of its own', async () => {
    const b = await boot(PARAGRAPHS);

    selectAcross(b, 'a', 'z');
    press('Backspace');
    await settle();
    const joined = await snapshot(b.editor, b.root);

    press('q');
    const field = textOf(b, 'a');

    field.textContent = `${field.textContent ?? ''}q`;
    field.parentElement?.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'q' }));
    await settle();
    expect(textsOf(b)).toEqual(['alta endq']);

    b.editor.history.undo();
    expect((await snapshot(b.editor, b.root)).model).toEqual(joined.model);
    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end']);
  });

  it('an edit by a peer during the delete stays when the delete is undone', async () => {
    const b = await boot([...PARAGRAPHS, P('p', 'peer line')]);
    const yjs = internals(b).yjsManager;
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
    selectAcross(b, 'a', 'z');
    press('Backspace');
    expect(undoManager(b).captureTimeout).toBe(Infinity);
    peer.updateBlockData('p', 'text', 'peer line, edited');
    yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
    await settle();
    expect(textsOf(b)).toEqual(['alta end', 'peer line, edited']);

    b.editor.history.undo();
    await settle();
    expect(textsOf(b)).toEqual(['alpha one', 'beta two', 'zeta end', 'peer line, edited']);
    expect(b.editor.history.canUndo()).toBe(false);

    b.editor.history.redo();
    await settle();
    expect(textsOf(b)).toEqual(['alta end', 'peer line, edited']);
  });

  it('a delete that fails half way does not leave the step held', async () => {
    const b = await boot(PARAGRAPHS);
    const { blockSelectionKeys } = (b.editor.module as unknown as {
      blockEvents: { blockSelectionKeys: { replaceCrossBlockTextSelection: (selection: unknown) => Promise<unknown> } };
    }).blockEvents;
    const { crossBlockSelection } = b.editor.module as unknown as { crossBlockSelection: { textSelection: unknown } };

    vi.spyOn(internals(b).blockManager, 'removeBlock').mockRejectedValueOnce(new Error('the tool failed'));
    selectAcross(b, 'a', 'z');
    await expect(blockSelectionKeys.replaceCrossBlockTextSelection(crossBlockSelection.textSelection)).rejects.toThrow('the tool failed');
    await settle();
    expect(undoManager(b).captureTimeout).not.toBe(Infinity);
  });

  it('an editor destroyed during the delete ends quietly', async () => {
    const b = await bootExact(PARAGRAPHS);
    const failures: unknown[] = [];
    const note = (reason: unknown): void => {
      failures.push(reason);
    };

    process.on('unhandledRejection', note);
    selectAcross(b, 'a', 'z');
    press('Backspace');
    await b.destroy();
    await settle();
    process.off('unhandledRejection', note);
    expect(failures).toEqual([]);
  });
});
