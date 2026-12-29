/**
 * Notion r19 (file-drop-inside-containers): a file over a list row takes the
 * same slot a dragged block takes there, by the same pointer x.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import type { TreePlacement } from '../../../../../src/components/utils/tree-order';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ListItem } from '../../../../../src/tools/list';
import { ColumnList, Column, Toggle } from '../../../../../src/tools';
import type { OutputBlockData } from '../../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  blocks: { insertMany: (blocks: OutputBlockData[], index: number) => unknown };
  destroy: () => void;
  module: {
    blockManager: { getBlockById: (id: string) => Block | undefined; getBlockDepth: (block: Block) => number };
    dragManager: {
      outsideDropSlot: (target: Element, clientX: number, clientY: number, toolName: string, clearOwn: () => void) => TreePlacement | null;
      clearOutsideDrop: () => void;
    };
  };
}

/** Rows as Notion lays them out: the text column is 381..1089, a level is 32px. */
const ROWS: Record<string, { top: number; height: number; indent: number }> = {
  start: { top: 220, height: 40, indent: 0 },
  b1: { top: 260, height: 34, indent: 0 },
  b1c: { top: 294, height: 30, indent: 32 },
  b2: { top: 324, height: 34, indent: 0 },
  end: { top: 358, height: 40, indent: 0 },
  k1: { top: 420, height: 34, indent: 0 },
  k1n: { top: 454, height: 30, indent: 32 },
  k2: { top: 484, height: 34, indent: 0 },
  m1: { top: 420, height: 40, indent: 0 },
  t1c: { top: 560, height: 40, indent: 0 },
};

const blocks: OutputBlockData[] = [
  { id: 'start', type: 'paragraph', data: { text: 'start' } },
  { id: 'b1', type: 'list', data: { text: 'b1', style: 'unordered' }, content: ['b1c'] },
  { id: 'b1c', type: 'list', data: { text: 'b1c', style: 'unordered', depth: 1 }, parent: 'b1' },
  { id: 'b2', type: 'list', data: { text: 'b2', style: 'unordered' } },
  { id: 'end', type: 'paragraph', data: { text: 'end' } },
  { id: 'cols', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cols', content: ['k1', 'k2'] },
  { id: 'k1', type: 'list', data: { text: 'k1', style: 'unordered' }, parent: 'c1', content: ['k1n'] },
  { id: 'k1n', type: 'list', data: { text: 'k1n', style: 'unordered', depth: 1 }, parent: 'k1' },
  { id: 'k2', type: 'list', data: { text: 'k2', style: 'unordered' }, parent: 'c1' },
  { id: 'c2', type: 'column', data: {}, parent: 'cols', content: ['m1'] },
  { id: 'm1', type: 'paragraph', data: { text: 'm1' }, parent: 'c2' },
  { id: 't1', type: 'toggle', data: { text: 't1', isOpen: true }, content: ['t1c'] },
  { id: 't1c', type: 'paragraph', data: { text: 't1c' }, parent: 't1' },
];

const rectOf = (element: Element): DOMRect => {
  const holder = element.closest('[data-blok-id]');
  const row = holder === null ? undefined : ROWS[holder.getAttribute('data-blok-id') ?? ''];

  if (row === undefined) {
    return new DOMRect(381, 220, 708, 150);
  }
  if (element === holder) {
    return new DOMRect(375, row.top, 720, row.height);
  }
  const isRow = element.matches('[role="listitem"], [role="listitem"] *');
  const indent = isRow ? row.indent : 0;

  return new DOMRect(381 + indent, row.top, 708 - indent, row.height);
};

describe('a file from outside over a list row', () => {
  let editor: TestEditor;
  let holder: HTMLDivElement;
  const clearOwn = vi.fn<() => void>();

  const holderOf = (id: string): HTMLElement => {
    const block = editor.module.blockManager.getBlockById(id);

    if (block === undefined) {
      throw new Error(`missing block ${id}`);
    }

    return block.holder;
  };
  const over = (id: string, clientX: number, clientY: number): TreePlacement | null =>
    editor.module.dragManager.outsideDropSlot(holderOf(id), clientX, clientY, 'image', clearOwn);

  beforeEach(async () => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
    editor = new Blok({ holder, tools: { paragraph: Paragraph, list: ListItem, column_list: ColumnList, column: Column, toggle: Toggle }, data: { blocks } }) as unknown as TestEditor;
    await editor.isReady;
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return rectOf(this);
    });
  });

  afterEach(() => {
    editor.destroy();
    holder.remove();
    vi.restoreAllMocks();
  });

  it('lands as the nested item\'s child, with the item\'s halo and the shallower line', () => {
    expect(over('b1c', 503, 318)).toEqual({ parentId: 'b1c', afterId: null });
    expect(holderOf('b1c').getAttribute('data-drop-indicator')).toBe('bottom');
    expect(holderOf('b1c').getAttribute('data-blok-drop-parent')).toBe('');
    expect(holderOf('b1c').hasAttribute('data-drop-line-stacked')).toBe(true);
  });

  it('lands beside the nested item when the pointer is over its marker', () => {
    expect(over('b1c', 405, 318)).toEqual({ parentId: 'b1', afterId: 'b1c' });
    expect(holderOf('b1').getAttribute('data-blok-drop-parent')).toBe('');
  });

  it('stays in the parent item, whose halo shows, from left of the nested row', () => {
    expect(over('b1c', 363, 318)).toEqual({ parentId: 'b1', afterId: 'b1c' });
    expect(holderOf('b1').getAttribute('data-blok-drop-parent')).toBe('');
  });

  it.each([379, 393, 413, 473])('stays in the parent item under a nested row in a column, at x %i', (clientX) => {
    expect(over('k1n', clientX, 478)).toEqual({ parentId: 'k1', afterId: 'k1n' });
    expect(holderOf('k1').getAttribute('data-blok-drop-parent')).toBe('');
  });

  it('lands before a row from its upper half', () => {
    expect(over('b1', 503, 264)).toEqual({ parentId: null, afterId: 'start' });
  });

  it('lands before the first nested item from the parent row\'s lower half', () => {
    expect(over('b1', 503, 290)).toEqual({ parentId: 'b1', afterId: null });
  });

  it('takes no slot over a block that is no list row, and leaves no mark', () => {
    over('b1c', 503, 318);

    expect(over('end', 503, 392)).toBeNull();
    expect(holderOf('b1c').hasAttribute('data-drop-indicator')).toBe(false);
    expect(holderOf('b1c').style.getPropertyValue('--drop-hint-layers')).toBe('');
  });

  it('has the caller clear its own marks once, before the first paint', () => {
    clearOwn.mockImplementationOnce(() => {
      expect(holder.querySelector('[data-drop-indicator]')).toBeNull();
    });
    over('b1c', 503, 318);
    over('b1c', 504, 318);

    expect(clearOwn).toHaveBeenCalledTimes(1);
  });

  it('reads no layout again while the pointer holds still', () => {
    const slot = over('b1c', 503, 318);
    const reads = vi.mocked(Element.prototype.getBoundingClientRect);

    reads.mockClear();

    expect(over('b1c', 503, 318)).toEqual(slot);
    expect(reads).not.toHaveBeenCalled();
  });

  /** Drags a file over a block's lower half and reads the line's offsets from the holder. */
  const lineUnder = (id: string): Record<'depth' | 'left' | 'right', string> => {
    const target = holderOf(id);
    const event = new Event('dragover', { bubbles: true, cancelable: true });

    Object.defineProperties(event, {
      dataTransfer: { value: { types: ['Files'], items: [{ kind: 'file', type: 'image/png' }], dropEffect: 'none' } },
      clientX: { value: 503 },
      clientY: { value: ROWS[id].top + ROWS[id].height - 4 },
    });
    target.dispatchEvent(event);
    expect(target.getAttribute('data-drop-indicator')).toBe('bottom');

    const read = (name: string): string => target.style.getPropertyValue(name);

    return { depth: read('--drop-indicator-depth'), left: read('--drop-indicator-side-left'), right: read('--drop-indicator-side-right') };
  };

  it('starts the line of a block in a column or toggle at the block, not further in', () => {
    // No stylesheet here, so the 6px overhang a column adds by its neighbor reads as 0.
    expect(lineUnder('m1')).toEqual({ depth: '0', left: '6px', right: '6px' });
    expect(lineUnder('t1c')).toEqual({ depth: '0', left: '6px', right: '12px' });
  });

  it('looks at no more blocks when many stand above the row', () => {
    const depths = vi.spyOn(editor.module.blockManager, 'getBlockDepth');

    over('b1c', 503, 318);
    const few = depths.mock.calls.length;

    editor.module.dragManager.clearOutsideDrop();
    editor.blocks.insertMany(Array.from({ length: 300 }, (_, i) => ({ id: `above-${i}`, type: 'paragraph', data: { text: 'above' } })), 0);
    depths.mockClear();

    expect(over('b1c', 503, 318)).toEqual({ parentId: 'b1c', afterId: null });
    expect(depths.mock.calls.length).toBe(few);
  });

  it('takes every mark off when cleared', () => {
    over('b1c', 503, 318);
    editor.module.dragManager.clearOutsideDrop();

    expect(holder.querySelector('[data-drop-indicator], [data-blok-drop-parent], [data-drop-indicator-lead]')).toBeNull();
  });
});
