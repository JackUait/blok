import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A drag that springs a closed toggle open on its way undoes to the toggle
 * closed again. Whether a toggle is open is not in history, so the step's
 * before-snapshot names the toggles the drag opened.
 */

const doc = (box: OutputBlockData): OutputBlockData[] => [
  P('p-before', 'before'),
  box,
  P('k1', 'kid one', 'box'),
  P('k2', 'kid two', 'box'),
  P('p-after', 'after'),
];

const CASES: Record<string, OutputBlockData[]> = {
  toggle: doc({ id: 'box', type: 'toggle', data: { text: 'Box title' }, content: ['k1', 'k2'] }),
  'header-toggle': doc({ id: 'box', type: 'header', data: { text: 'Box title', level: 2, isToggleable: true }, content: ['k1', 'k2'] }),
};

interface DragYjs {
  markBlocksBefore: (ids: readonly string[], shown?: readonly string[], opened?: readonly string[]) => void;
  transactMoves: (fn: () => void, joinable?: boolean) => void;
  stopCapturing: () => void;
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const hidden = (b: Booted, id: string): boolean => holderOf(b.root, id).classList.contains('hidden');

describe('undo of a drag closes a toggle the drag sprang open', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const [name, blocks] of Object.entries(CASES)) {
    it(`closes it again on undo and opens it on redo (${name})`, async () => {
      booted = await bootExact(structuredClone(blocks));
      const b = booted;
      const yjs = b.editor.module.yjsManager as unknown as DragYjs;
      const api = b.editor.blocks as unknown as Api;
      const box = b.editor.module.blockManager.getBlockById('box');

      expect(hidden(b, 'k1')).toBe(true);

      // What DragController does: the dwell springs the toggle open, then the
      // drop marks the step with the toggles closed at pickup.
      box?.call('expand');
      yjs.markBlocksBefore(['p-before'], [], ['box']);
      yjs.transactMoves(() => {
        api.moveTo('p-before', { parentId: 'box', position: 'start' });
      }, true);
      await settle();
      yjs.stopCapturing();

      expect(hidden(b, 'k1')).toBe(false);

      b.editor.history.undo();
      await settle();

      expect(hidden(b, 'k1')).toBe(true);
      expect(hidden(b, 'k2')).toBe(true);

      b.editor.history.redo();
      await settle();

      expect(hidden(b, 'k1')).toBe(false);
      expect(hidden(b, 'p-before')).toBe(false);
    });
  }

  it('leaves open a toggle the drag did not open', async () => {
    booted = await bootExact(structuredClone(CASES.toggle));
    const b = booted;
    const yjs = b.editor.module.yjsManager as unknown as DragYjs;
    const api = b.editor.blocks as unknown as Api;

    // Pickup saw box closed, but the drag never opened it.
    yjs.markBlocksBefore(['p-after'], [], ['box']);
    yjs.transactMoves(() => {
      api.moveTo('p-after', { position: 'start' });
    }, true);
    await settle();
    yjs.stopCapturing();

    // The user opens it after the drop.
    b.editor.module.blockManager.getBlockById('box')?.call('expand');
    await settle();

    b.editor.history.undo();
    await settle();

    expect(hidden(b, 'k1')).toBe(false);
  });
});
