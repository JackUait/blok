import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A drag that opens another tab on its way (a drop on a closed tab's pill)
 * undoes to the tab that was shown when the drag began. Which tab is shown is
 * not in history, so the step's before-snapshot names it.
 */

const TABS: OutputBlockData[] = [
  { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
  { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['k1'] },
  P('k1', 'kid one', 'box'),
  { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
  P('y', 'beta body', 'tab2'),
  P('p-mid', 'outsider'),
];

interface DragYjs {
  markBlocksBefore: (ids: readonly string[], shown?: readonly string[]) => void;
  transactMoves: (fn: () => void, joinable?: boolean) => void;
  stopCapturing: () => void;
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const hidden = (b: Booted, id: string): boolean => holderOf(b.root, id).classList.contains('hidden');

describe('undo of a drag shows the tab shown at pickup', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('opens the first tab again after a drop that showed the second', async () => {
    booted = await bootExact(structuredClone(TABS));
    const b = booted;
    const yjs = b.editor.module.yjsManager as unknown as DragYjs;
    const api = b.editor.blocks as unknown as Api;
    const tab2 = b.editor.module.blockManager.getBlockById('tab2');

    expect(hidden(b, 'box')).toBe(false);
    expect(hidden(b, 'tab2')).toBe(true);

    // What DragController does: the step starts from the picked-up block, with the tab shown at pickup.
    yjs.markBlocksBefore(['p-mid'], ['box']);
    yjs.transactMoves(() => {
      api.moveTo('p-mid', { parentId: 'tab2', position: 'end' });
    }, true);
    tab2?.call('expand');
    await settle();
    yjs.stopCapturing();

    expect(hidden(b, 'box')).toBe(true);
    expect(hidden(b, 'tab2')).toBe(false);

    b.editor.history.undo();
    await settle();

    expect(hidden(b, 'box')).toBe(false);
    expect(hidden(b, 'tab2')).toBe(true);

    b.editor.history.redo();
    await settle();

    expect(hidden(b, 'tab2')).toBe(false);
    expect(hidden(b, 'box')).toBe(true);
  });
});
