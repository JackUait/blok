import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { BlocksAPI } from '../../../../src/components/modules/api/blocks';
import { ListItem } from '../../../../src/tools/list';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  destroy: () => void;
  module: { blockSelection: { allBlocksSelected: boolean } };
  render: (data: OutputData) => Promise<void>;
  blocks: { insert: (type: string, data: Record<string, unknown>, config: Record<string, unknown>, index: number) => unknown };
}

type Item = [style: string, depth: number, start?: number];

const editors: TestEditor[] = [];

const listOf = (items: Array<Item | null>): OutputBlockData[] => items.map((item, index) => item === null
  ? { id: `b${index}`, type: 'paragraph', data: { text: 'text' } }
  : { id: `b${index}`, type: 'list', data: { text: `item ${index}`, style: item[0], depth: item[1], ...(item[2] === undefined ? {} : { start: item[2] }) } });

const boot = async (items: Array<Item | null>): Promise<{ editor: TestEditor; markers: () => string[] }> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({ holder, tools: { paragraph: Paragraph, list: ListItem }, data: { blocks: listOf(items) } }) as unknown as TestEditor;

  editors.push(editor);
  await editor.isReady;

  return {
    editor,
    markers: () => [...holder.querySelectorAll('[data-list-style]')].map(item => item.querySelector('[aria-hidden="true"]')?.textContent ?? '-'),
  };
};

/** How many blocks the numbering looks at while `items` load. */
const readsToOpen = async (items: Item[]): Promise<number> => {
  const reads = vi.spyOn(BlocksAPI.prototype, 'getBlockByIndex');

  await boot(items);
  // Items draw once more in the frame after they are made.
  await new Promise(resolve => {
    setTimeout(resolve, 60);
  });
  const count = reads.mock.calls.length;

  reads.mockRestore();

  return count;
};

const press = (code: string, shiftKey: boolean): void => {
  // Not on the document: the editor takes no key there for its own, and each convert becomes an undo step.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { code, key: code.slice(-1).toLowerCase(), metaKey: true, shiftKey, bubbles: true, cancelable: true }));
};

/** How many blocks the numbering looks at while `count` lines of text turn into items, and again on redo. */
const readsToTurn = async (count: number, code: string): Promise<{ turn: number; redo: number; shown: string[]; redone: string[] }> => {
  const { editor, markers } = await boot(Array.from({ length: count }, () => null));

  editor.module.blockSelection.allBlocksSelected = true;
  const spy = vi.spyOn(BlocksAPI.prototype, 'getBlockByIndex');
  const readsOf = async (act: () => void, items: number): Promise<number> => {
    spy.mockClear();
    act();
    await vi.waitFor(() => expect(markers()).toHaveLength(items), { timeout: 10_000 });
    await new Promise(resolve => {
      setTimeout(resolve, 100);
    });

    return spy.mock.calls.length;
  };
  const turn = await readsOf(() => press(code, true), count);
  const shown = markers();

  await readsOf(() => press('KeyZ', false), 0);
  const redo = await readsOf(() => press('KeyZ', true), count);
  const redone = markers();

  spy.mockRestore();
  editors.splice(0).forEach(booted => booted.destroy());
  document.body.innerHTML = '';

  return { turn, redo, shown, redone };
};

describe('numbering a long list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    editors.splice(0).forEach(editor => editor.destroy());
    document.body.innerHTML = '';
  });

  it.each(['ordered', 'unordered'])('opens four times the %s items with about four times the work', async (style) => {
    const items = (count: number): Item[] => Array.from({ length: count }, () => [style, 0]);
    const few = await readsToOpen(items(50));
    const many = await readsToOpen(items(200));

    expect(few).toBeGreaterThan(0);
    expect(many).toBeLessThanOrEqual(few * 5);
  });

  it.each([['Digit6', ['1.', '2.', '3.']], ['Digit5', ['•', '•', '•']]])('turns four times the lines into items with about four times the work (%s)', async (code, first) => {
    // Chrome ends a task's work after each frame callback. jsdom runs them all in one task.
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(() => run(performance.now()), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
    const few = await readsToTurn(20, code);
    const many = await readsToTurn(80, code);

    expect(few.shown.slice(0, 3)).toEqual(first);
    expect(many.redone).toEqual(many.shown);
    expect(many.turn).toBeLessThanOrEqual(few.turn * 5);
    expect(many.redo).toBeLessThanOrEqual(few.redo * 5);
  }, 30_000);

  it('shows the numbers and bullets of a nested list as soon as it opens', async () => {
    const { markers } = await boot([
      ['ordered', 0, 4], ['ordered', 1], ['ordered', 1], ['ordered', 2], ['ordered', 0],
      ['unordered', 0], ['unordered', 1], ['ordered', 0], null, ['unordered', 1], ['unordered', 2], ['ordered', 0],
    ]);

    expect(markers()).toEqual(['4.', 'a.', 'b.', 'i.', '5.', '•', '◦', '1.', '•', '◦', '1.']);
  });

  it('renumbers the items under one that is inserted, before the page paints', async () => {
    const { editor, markers } = await boot([['ordered', 0], ['ordered', 0], ['ordered', 0]]);

    editor.blocks.insert('list', { text: 'new', style: 'ordered' }, {}, 1);
    editor.blocks.insert('list', { text: 'newer', style: 'ordered' }, {}, 1);
    await Promise.resolve();

    expect(markers()).toEqual(['1.', '2.', '3.', '4.', '5.']);
  });
});
