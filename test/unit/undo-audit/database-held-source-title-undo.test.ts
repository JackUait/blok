import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A database that holds a second source shows that source's title on a view
 * of it, and the title is typed there. Undo writes the source block, not the
 * host, so the host's copy of the title must follow it.
 */

const table = (id: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: 'Table', type: 'table', position, filters: [], sorts: [], visibleProperties: [], ...extra,
});

const DOC: OutputBlockData[] = [
  {
    id: 'db', type: 'database', content: ['src-b'],
    data: {
      title: 'Projects',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [table('v1', 'a0'), table('vb', 'a1', { dataSourceId: 'src-b' })],
      activeViewId: 'vb',
    },
  },
  {
    id: 'src-b', type: 'database', parent: 'db',
    data: { title: 'Src B', schema: [{ id: 'bt', name: 'Name', type: 'title', position: 'a0' }], views: [table('bv', 'a0')], activeViewId: 'bv' },
  },
  P('out', 'outside'),
];

const sourceTitle = (b: Booted): HTMLElement => {
  const el = holderOf(b.root, 'db').querySelector<HTMLElement>('[data-blok-database-source-title][data-database-id="src-b"]');

  if (el === null) {
    throw new Error('no source title');
  }

  return el;
};

describe('a held source title typed in the host database', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('undo and redo put the shown title back', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const { after } = await expectExactUndo(b, async () => {
      const el = sourceTitle(b);

      el.textContent = 'Src B two';
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' two' }));
      await settle();
    });

    expect((after.saved as OutputBlockData[]).find(block => block.id === 'src-b')?.data.title).toBe('Src B two');
  });

  it('undo puts the title back while the caret is still in it', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const { after } = await expectExactUndo(b, async () => {
      const el = sourceTitle(b);

      el.focus();
      el.textContent = 'Src B two';
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' two' }));
      await settle();
    });

    expect(sourceTitle(b)).toHaveFocus();
    expect((after.saved as OutputBlockData[]).find(block => block.id === 'src-b')?.data.title).toBe('Src B two');
  });
});
