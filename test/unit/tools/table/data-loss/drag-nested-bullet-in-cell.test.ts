import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, saveOrThrow, settle, viewTable, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: true, content: [[{ blocks: ['h'] }], [{ blocks: ['l1', 'l4'] }]] }, content: ['h', 'l1', 'l4'] },
    { id: 'h', type: 'paragraph', parent: 't', data: { text: 'Head' } },
    { id: 'l1', type: 'list', parent: 't', content: ['l2'], data: { text: 'One', style: 'unordered' } },
    { id: 'l2', type: 'list', parent: 'l1', data: { text: 'Nested', style: 'unordered' } },
    { id: 'l4', type: 'list', parent: 't', data: { text: 'Four', style: 'unordered' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    // onMouseUp calls handleDrop with the detected target and edge.
    dragManager: { real: {
      lazyInit: () => void;
      handleDrop: (source: unknown, sources: unknown[], target: unknown, edge: 'top' | 'bottom', clientX?: number) => void;
    } };
  };
}

/** With no clientX the item keeps its level; clientX 0 is the cell's inline start (jsdom rects are 0). */
const dropBelow = async (booted: Booted, sourceId: string, targetId: string, clientX?: number): Promise<void> => {
  const { blockManager, dragManager: { real: dragManager } } = (booted.editor as unknown as Internal).module;

  dragManager.lazyInit();
  const source = blockManager.getBlockById(sourceId);

  dragManager.handleDrop(source, [source], blockManager.getBlockById(targetId), 'bottom', clientX);
  await settle();
};

describe('dragging a nested bullet below another line of its cell', () => {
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

  it.each([{ name: 'attached', detached: false }, { name: 'detached', detached: true }])('keeps it in that cell across a read-only round trip ($name)', async ({ detached }) => {
    booted = await boot(doc(), { dataModel: 'hierarchical', detached });

    await dropBelow(booted, 'l2', 'l4');

    // It keeps its level, so it nests under the item above it (e9623e7ae9).
    const parentOfNested = (output: OutputData): unknown => output.blocks.find((b) => b.id === 'l2')?.parent;
    const saved = await saveOrThrow(booted.editor);

    expect(viewTable(saved)?.grid[1][0].texts).toEqual(['list:One', 'list:Four']);
    expect(parentOfNested(saved)).toBe('l4');

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const output = await saveOrThrow(booted.editor);
    const view = viewTable(output);

    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[1][0].texts).toEqual(['list:One', 'list:Four']);
    expect(parentOfNested(output)).toBe('l4');
  });

  it.each([{ name: 'attached', detached: false }, { name: 'detached', detached: true }])('keeps it in that cell when dropped to the cell top level ($name)', async ({ detached }) => {
    booted = await boot(doc(), { dataModel: 'hierarchical', detached });

    await dropBelow(booted, 'l2', 'l4', 0);

    expect(viewTable(await booted.editor.save())?.grid[1][0].texts).toEqual(['list:One', 'list:Four', 'list:Nested']);

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const view = viewTable(await booted.editor.save());

    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[1][0].texts).toEqual(['list:One', 'list:Four', 'list:Nested']);
  });
});