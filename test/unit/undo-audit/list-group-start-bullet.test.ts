import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A bullet shows its depth within its list group: a lone depth-1 item after a
 * paragraph starts a group and shows the first-level bullet. Load and any
 * redraw (an undo) must agree, or undo lands on a different bullet.
 */

interface SelectionModules {
  blockManager: { getBlockById: (id: string) => Block | undefined };
  blockSelection: { selectBlock: (block: Block) => void };
}

const markerOf = (b: Booted, id: string): string | null =>
  holderOf(b.root, id).querySelector('[aria-hidden="true"]')?.textContent ?? null;

const DOC: OutputBlockData[] = [
  { id: 'a', type: 'paragraph', data: { text: 'A' }, content: ['c'] },
  P('c', 'C', 'a'),
  { id: 'b', type: 'list', data: { text: 'B', style: 'unordered', depth: 1 } },
  P('out', 'outside'),
];

describe('list bullet of an item that starts its group', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('loads with the first-level bullet', async () => {
    booted = await bootExact(structuredClone(DOC));

    expect(markerOf(booted, 'b')).toBe('•');
  });

  it('Shift+Tab with it and a nested paragraph selected undoes to the same bullet', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;

    await expectExactUndo(b, async () => {
      const modules = b.editor.module as unknown as SelectionModules;

      for (const id of ['c', 'b']) {
        const block = modules.blockManager.getBlockById(id);

        if (block === undefined) {
          throw new Error(`no block ${id}`);
        }
        modules.blockSelection.selectBlock(block);
      }
      window.getSelection()?.removeAllRanges();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', code: 'Tab', keyCode: 9, shiftKey: true }));
      await settle();
      await settle();
    });

    expect(markerOf(b, 'b')).toBe('•');
  });
});
