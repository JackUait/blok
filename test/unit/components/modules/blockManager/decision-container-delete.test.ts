import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../undo-audit/helpers/exactness';

/**
 * Deleting a callout or a toggle deletes everything inside it, wherever it
 * stands. Its children are never promoted. One undo brings it all back.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };
type Api = Record<string, (...args: unknown[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

const del = async (b: Booted, id: string): Promise<void> => {
  await api(b).delete(await api(b).getBlockIndex(id), false);
};

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const find = (saved: unknown[], id: string): Saved | undefined => (saved as Saved[]).find(block => block.id === id);

interface SelectionModules {
  blockSelection: { selectBlock: (block: unknown) => void };
  blockEvents: { keydown: (event: KeyboardEvent) => void };
  blockManager: { getBlockById: (id: string) => unknown };
}

const selectAndBackspace = (b: Booted, id: string): void => {
  const modules = b.editor.module as unknown as SelectionModules;

  window.getSelection()?.removeAllRanges();
  modules.blockSelection.selectBlock(modules.blockManager.getBlockById(id));
  modules.blockEvents.keydown(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
};

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

/** Puts the caret at the start or end of the block's own text and presses a key. */
const key = async (b: Booted, id: string, name: string, where: 'start' | 'end'): Promise<void> => {
  const holder = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
  const editable = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(where === 'start');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  await settle();
};

const CALLOUT_WITH_TOGGLE: OutputBlockData[] = [
  { id: 'co', type: 'callout', data: {}, content: ['co1', 'tg'] },
  P('co1', 'one', 'co'),
  { id: 'tg', type: 'toggle', data: { text: 'T' }, parent: 'co', content: ['tk'] },
  P('tk', 'deep', 'tg'),
];

describe('deleting a callout or a toggle deletes all its content', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('a root callout goes with every block inside it, nested ones too', async () => {
    booted = await bootExact([...structuredClone(CALLOUT_WITH_TOGGLE), P('x', 'x')]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 'co'));

    expect(ids(after.saved)).toEqual(['x']);
  });

  it('a collapsed root toggle goes with its hidden children and their children', async () => {
    booted = await bootExact([
      { id: 't', type: 'toggle', data: { text: 'T' }, content: ['k1', 'k2'] },
      P('k1', 'one', 't'),
      { id: 'k2', type: 'toggle', data: { text: 'inner' }, parent: 't', content: ['k3'] },
      P('k3', 'deep', 'k2'),
      P('x', 'x'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 't'));

    expect(ids(after.saved)).toEqual(['x']);
  });

  it('a callout in a column goes with its text; the column keeps its other line', async () => {
    booted = await bootExact([
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['co', 'z'] },
      { id: 'co', type: 'callout', data: {}, parent: 'c1', content: ['in'] },
      P('in', 'inside', 'co'),
      P('z', 'z', 'c1'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      P('r', 'right', 'c2'),
      P('below', 'below'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 'co'));

    expect(ids(after.saved)).toEqual(['cl', 'c1', 'z', 'c2', 'r', 'below']);
    expect(find(after.saved, 'c1')?.content).toEqual(['z']);
  });

  it('the only toggle in a column goes with its children and the columns dissolve', async () => {
    booted = await bootExact([
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t'] },
      { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'c1', content: ['tk'] },
      P('tk', 'kid', 't'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      P('r', 'right', 'c2'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 't'));

    expect(ids(after.saved)).toEqual(['r']);
    expect(find(after.saved, 'r')?.parent).toBeUndefined();
  });

  it('a toggle in a tab goes with its children; the tab stays', async () => {
    booted = await bootExact([
      { id: 'tabs', type: 'tabs', data: {}, content: ['ta', 'tb'] },
      { id: 'ta', type: 'tab', data: { title: 'A' }, parent: 'tabs', content: ['t', 'a2'] },
      { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'ta', content: ['tk'] },
      P('tk', 'kid', 't'),
      P('a2', 'alpha', 'ta'),
      { id: 'tb', type: 'tab', data: { title: 'B' }, parent: 'tabs', content: ['b1'] },
      P('b1', 'beta', 'tb'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 't'));

    expect(find(after.saved, 'ta')?.content).toEqual(['a2']);
    expect(ids(after.saved)).not.toContain('tk');
  });

  it('a toggle inside an open toggle goes with its children; the outer toggle keeps its other line', async () => {
    booted = await bootExact([
      { id: 'o', type: 'toggle', data: { text: 'O', isOpen: true }, content: ['t', 'sib'] },
      { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'o', content: ['tk'] },
      P('tk', 'kid', 't'),
      P('sib', 'sib', 'o'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => del(b, 't'));

    expect(ids(after.saved)).toEqual(['o', 'sib']);
    expect(find(after.saved, 'o')?.content).toEqual(['sib']);
  });

  it('Backspace after an empty collapsed toggle never deletes its hidden children', async () => {
    booted = await bootExact([
      { id: 't', type: 'toggle', data: { text: '' }, content: ['tk'] },
      P('tk', 'kid', 't'),
      P('x', 'x'),
    ]);
    const b = booted;

    await expectExactUndo(b, () => key(b, 'x', 'Backspace', 'start'));
    const saved = (await b.editor.save()).blocks;

    expect(ids(saved)).toContain('tk');
  });

  it('Backspace in the empty title of a toggle never deletes its children', async () => {
    booted = await bootExact([
      P('a', 'a'),
      { id: 't', type: 'toggle', data: { text: '', isOpen: true }, content: ['tk'] },
      P('tk', 'kid', 't'),
    ]);
    const b = booted;

    await key(b, 't', 'Backspace', 'start');
    const saved = (await b.editor.save()).blocks;

    expect(ids(saved)).toContain('tk');
  });

  it('Delete before an empty collapsed toggle never deletes its hidden children', async () => {
    booted = await bootExact([
      P('a', 'a'),
      { id: 't', type: 'toggle', data: { text: '' }, content: ['tk'] },
      P('tk', 'kid', 't'),
    ]);
    const b = booted;

    await key(b, 'a', 'Delete', 'end');
    const saved = (await b.editor.save()).blocks;

    expect(ids(saved)).toContain('tk');
  });

  it('Delete in the empty title of a toggle never deletes its children: the first child joins the title', async () => {
    booted = await bootExact([
      { id: 't', type: 'toggle', data: { text: '', isOpen: true }, content: ['tk', 'tk2'] },
      P('tk', 'kid', 't'),
      P('tk2', 'kid2', 't'),
      P('x', 'x'),
    ]);
    const b = booted;

    await key(b, 't', 'Delete', 'end');
    const saved = (await b.editor.save()).blocks;

    expect(ids(saved)).toEqual(['t', 'tk2', 'x']);
    expect(find(saved, 't')?.data).toMatchObject({ text: [{ text: 'kid' }] });
  });

  it('a selected callout deleted with Backspace goes with every block inside it', async () => {
    booted = await bootExact([P('a', 'a'), ...structuredClone(CALLOUT_WITH_TOGGLE), P('x', 'x')]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => selectAndBackspace(b, 'co'));

    expect(ids(after.saved)).toEqual(['a', 'x']);
  });
});
