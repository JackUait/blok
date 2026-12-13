import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A drag that springs a closed toggle open on its way leaves it open after
 * undo. Undo never closes a toggle a gesture opened, as in Notion.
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
  markBlocksBefore: (ids: readonly string[], shown?: readonly string[]) => void;
  transactMoves: (fn: () => void, joinable?: boolean) => void;
  stopCapturing: () => void;
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const hidden = (b: Booted, id: string): boolean => holderOf(b.root, id).classList.contains('hidden');

describe('undo of a drag leaves open a toggle the drag sprang open', () => {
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
    it(`moves the block back and keeps the toggle open (${name})`, async () => {
      booted = await bootExact(structuredClone(blocks));
      const b = booted;
      const yjs = b.editor.module.yjsManager as unknown as DragYjs;
      const api = b.editor.blocks as unknown as Api;
      const box = b.editor.module.blockManager.getBlockById('box');

      expect(hidden(b, 'k1')).toBe(true);

      // What DragController does: the dwell springs the toggle open, then the
      // drop marks the step with the picked-up block.
      box?.call('expand');
      yjs.markBlocksBefore(['p-before']);
      yjs.transactMoves(() => {
        api.moveTo('p-before', { parentId: 'box', position: 'start' });
      }, true);
      await settle();
      yjs.stopCapturing();

      expect(hidden(b, 'k1')).toBe(false);

      b.editor.history.undo();
      await settle();

      expect(hidden(b, 'k1')).toBe(false);
      expect(hidden(b, 'k2')).toBe(false);
      expect(b.editor.module.blockManager.getBlockById('p-before')?.parentId ?? null).toBeNull();

      b.editor.history.redo();
      await settle();

      expect(hidden(b, 'k1')).toBe(false);
      expect(hidden(b, 'p-before')).toBe(false);
    });
  }
});
