import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: true, content: [[{ blocks: ['h1'] }, { blocks: ['h2'] }], [{ blocks: ['a'] }, { blocks: ['x'] }]] },
      content: ['h1', 'h2', 'a', 'x'],
    },
    { id: 'h1', type: 'paragraph', parent: 't', data: { text: 'Head A' } },
    { id: 'h2', type: 'paragraph', parent: 't', data: { text: 'Head B' } },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'x', type: 'paragraph', parent: 't', data: { text: 'one two' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

describe('blocks.splitBlock on the table\'s last flat child with no caret in the editor', () => {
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

  it('keeps the tail in the split block\'s cell across a read-only round trip', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const index = booted.editor.blocks.getBlockIndex('x') ?? -1;

    booted.editor.blocks.splitBlock('x', { text: 'one' }, 'paragraph', { text: 'two' }, index + 1);
    await settle();

    expect(viewTable(await booted.editor.save())?.grid[1][1].texts).toEqual(['paragraph:one', 'paragraph:two']);

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const view = viewTable(await booted.editor.save());

    expect(view?.grid[0].map(cell => cell.texts)).toEqual([['paragraph:Head A'], ['paragraph:Head B']]);
    expect(view?.grid[1][1].texts).toEqual(['paragraph:one', 'paragraph:two']);
    expect(view?.rootTexts).toEqual(['paragraph:After']);
  });
});
