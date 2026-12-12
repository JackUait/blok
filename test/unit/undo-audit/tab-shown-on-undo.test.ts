import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A drag that opens another tab on its way (a drop on a closed tab's pill)
 * undoes to the tab that was shown when the drag began. Which tab is shown is
 * not in history, so the step's before-snapshot names it.
 */

const SECOND_TABS: OutputBlockData[] = [
  { id: 'tabs-b', type: 'tabs', data: {}, content: ['b1', 'b2'] },
  { id: 'b1', type: 'tab', data: { title: 'One' }, parent: 'tabs-b', content: ['z1'] },
  P('z1', 'one body', 'b1'),
  { id: 'b2', type: 'tab', data: { title: 'Two' }, parent: 'tabs-b', content: ['z2'] },
  P('z2', 'two body', 'b2'),
];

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

    // What DragController does: the dwell on the pill opens tab2, then the drop
    // marks the step with the tabs shown at pickup.
    tab2?.call('expand');
    yjs.markBlocksBefore(['p-mid'], ['box']);
    yjs.transactMoves(() => {
      api.moveTo('p-mid', { parentId: 'tab2', position: 'end' });
    }, true);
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

  it('leaves alone a tabs block the drag did not switch', async () => {
    booted = await bootExact([...structuredClone(TABS), ...structuredClone(SECOND_TABS)]);
    const b = booted;
    const yjs = b.editor.module.yjsManager as unknown as DragYjs;
    const api = b.editor.blocks as unknown as Api;
    const block = (id: string) => b.editor.module.blockManager.getBlockById(id);

    expect(hidden(b, 'b1')).toBe(false);

    block('tab2')?.call('expand');
    // Pickup saw box and b1 shown; only box was switched by the drag.
    yjs.markBlocksBefore(['p-mid'], ['box', 'b1']);
    yjs.transactMoves(() => {
      api.moveTo('p-mid', { parentId: 'tab2', position: 'end' });
    }, true);
    await settle();
    yjs.stopCapturing();

    // The user switches the other tabs block after the drop.
    block('b2')?.call('expand');
    await settle();

    b.editor.history.undo();
    await settle();

    expect(hidden(b, 'b2')).toBe(false);
    expect(hidden(b, 'b1')).toBe(true);
    expect(hidden(b, 'box')).toBe(false);
  });
});
