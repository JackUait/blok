import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, type Booted } from './roundtrip-harness';

// Cell (1,1) shows d, e, b, but the table's child list names b before c and d.
// Stored or external data can carry such a list; Blok keeps it as it is.
const doc = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['x'] }], [{ blocks: ['c'] }, { blocks: ['d', 'e', 'b'] }]] }, content: ['a', 'x', 'b', 'c', 'd', 'e'] },
    ...['a', 'x', 'c', 'd', 'e', 'b'].map(id => ({ id, type: 'paragraph', parent: 't', data: { text: id.toUpperCase() } })),
    { id: 'tg', type: 'toggle', data: { text: 'Tog', isOpen: true }, content: ['tgc'] },
    { id: 'tgc', type: 'paragraph', parent: 'tg', data: { text: 'In toggle' } },
    { id: 'end', type: 'paragraph', data: { text: 'End' } },
  ] as OutputBlockData[],
});

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    dragManager: { real: {
      lazyInit: () => void;
      getHierarchyDescendants: (block: unknown) => unknown[];
      handleDrop: (source: unknown, sources: unknown[], target: unknown, edge: 'top' | 'bottom') => void;
    } };
  };
}

// What onMouseUp does for a table dragged by its handle: the table plus its descendants.
const dragTable = async (booted: Booted, targetId: string): Promise<void> => {
  const { blockManager, dragManager: { real: dragManager } } = (booted.editor as unknown as Internal).module;

  dragManager.lazyInit();
  const table = blockManager.getBlockById('t');

  dragManager.handleDrop(table, [table, ...dragManager.getHierarchyDescendants(table)], blockManager.getBlockById(targetId), 'bottom');
  await settle();
};

const domCell = (holder: HTMLElement): string[] => {
  const slot = holder.querySelector('[data-blok-table-cell][data-blok-table-cell-row="1"][data-blok-table-cell-col="1"] [data-blok-table-cell-blocks]');

  return Array.from(slot?.children ?? []).map(el => el.getAttribute('data-blok-id') ?? '');
};

const savedCell = (out: OutputData | undefined): string[] => {
  const table = out?.blocks.find(b => b.id === 't');
  const content = (table?.data as { content?: Array<Array<{ blocks: string[] }>> } | undefined)?.content;

  return content?.[1]?.[1]?.blocks ?? [];
};

describe('dragging a table whose child list is not in grid order', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it.each(['end', 'tgc'])('keeps the lines of a cell in their order (drop below %s)', async (target) => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await dragTable(booted, target);
    const moved = { dom: domCell(booted.holder), saved: savedCell(await booted.editor.save()) };

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();
    const after = { dom: domCell(booted.holder), saved: savedCell(await booted.editor.save()) };

    expect({ moved, after }).toEqual({
      moved: { dom: ['d', 'e', 'b'], saved: ['d', 'e', 'b'] },
      after: { dom: ['d', 'e', 'b'], saved: ['d', 'e', 'b'] },
    });
    expect(booted.onError).not.toHaveBeenCalled();
  });
});
