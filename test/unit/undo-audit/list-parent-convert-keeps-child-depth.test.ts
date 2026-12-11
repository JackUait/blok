import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API, OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

/**
 * A list item's nested list items take their depth from it. Turning it into a
 * paragraph makes that depth their own data: it must be in the document after
 * the convert, undo must take it back, and redo must bring it back exactly,
 * with the same bullet a reload shows.
 */

const LI = (id: string, text: string, depth: number, parent?: string, content?: string[]): OutputBlockData => ({
  id,
  type: 'list',
  data: { text, style: 'unordered', ...(depth > 0 ? { depth } : {}) },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const DOC: OutputBlockData[] = [LI('x', 'Parent item', 0, undefined, ['x2']), LI('x2', 'Nested item', 1, 'x'), P('out', 'outside')];

describe('Turn a list item with nested items into a paragraph', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('keeps the nested item at its depth through undo and redo', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const { after } = await expectExactUndo(b, async () => {
      await (b.editor.blocks as unknown as API['blocks']).convert('x', 'paragraph');
      await settle();
    });
    const nested = (after.model.blocks as OutputBlockData[]).find(block => block.id === 'x2');

    expect(nested?.data.depth).toBe(1);
  });
});
