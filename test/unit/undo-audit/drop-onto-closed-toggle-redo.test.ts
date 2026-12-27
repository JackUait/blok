import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Notion r14 (block-drop-undo-redo-onto-closed-toggle): a drop onto a closed
 * toggle selects nothing. Undo gives the block back, selected. Redo puts it
 * back inside, still closed, and selects nothing, like the drop.
 */

interface Drop {
  lazyInit: () => void;
  handleDrop: (source: Block, sources: Block[], target: Block, edge: 'top' | 'bottom', clientX?: number, appendInto?: boolean) => void;
}

const isDrop = (value: unknown): value is Drop =>
  typeof value === 'object' && value !== null && 'handleDrop' in value;

const press = (init: KeyboardEventInit): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyZ', key: 'z', metaKey: true, ctrlKey: true, ...init }));
};

const selectedIds = (b: Booted): string[] => b.editor.module.blockManager.blocks.filter((block) => block.selected).map((block) => block.id);
const hidden = (b: Booted, id: string): boolean => holderOf(b.root, id).classList.contains('hidden');

describe('redo of a drop onto a closed toggle', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('selects nothing, as the drop did', async () => {
    booted = await bootExact([
      P('src', 'Dragged block'),
      { id: 'ct', type: 'toggle', data: { text: 'Closed toggle', isOpen: false }, content: ['ct1'] },
      P('ct1', 'Hidden child', 'ct'),
      P('pz', 'Last paragraph.'),
    ]);
    const b = booted;
    const blocks = b.editor.module.blockManager;
    const drag: unknown = (b.editor.module as Record<string, { real?: unknown }>).dragManager.real;
    const src = blocks.getBlockById('src');
    const ct = blocks.getBlockById('ct');

    if (!isDrop(drag) || src === undefined || ct === undefined) {
      throw new Error('setup');
    }

    drag.lazyInit();
    drag.handleDrop(src, [src], ct, 'bottom', 0, true);
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    expect(blocks.getBlockById('src')?.parentId).toBe('ct');
    expect(hidden(b, 'src')).toBe(true);
    expect(selectedIds(b)).toEqual([]);

    press({});
    await settle();

    expect(blocks.getBlockById('src')?.parentId ?? null).toBeNull();
    expect(selectedIds(b)).toEqual(['src']);

    press({ shiftKey: true });
    await settle();

    expect(blocks.getBlockById('src')?.parentId).toBe('ct');
    expect(hidden(b, 'src')).toBe(true);
    expect(selectedIds(b)).toEqual([]);
  }, 30_000);
});
