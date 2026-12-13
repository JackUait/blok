import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { bootExact, P, settle, snapshot, type Booted } from '../../../undo-audit/helpers/exactness';

/**
 * Neighbour Lab 3, answer 5 (USER, 2026-12-12): whether a delete takes a
 * heading's children follows the heading's CURRENT isToggleable, also right
 * after an update flipped it.
 */

type Saved = OutputBlockData & { parent?: string };
type Api = Record<string, (...args: unknown[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;

const apiDelete = async (b: Booted, id: string): Promise<void> => {
  await api(b).delete(await api(b).getBlockIndex(id), false);
  await settle();
};

let booted: Booted | undefined;

describe('decision lab 3: a heading delete reads its current toggle state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('a toggle heading updated to a plain heading lifts its children when deleted right after', async () => {
    booted = await bootExact([
      { id: 'h', type: 'header', data: { text: 'H', level: 2, isToggleable: true }, content: ['k1'] },
      P('k1', 'kid', 'h'),
      P('x', 'x'),
    ]);
    const b = booted;

    await api(b).update('h', { text: 'H', level: 2, isToggleable: false });
    await settle();
    const updated = await snapshot(b.editor, b.root);

    expect(parentOf(updated.saved, 'k1')).toBe('h');

    await apiDelete(b, 'h');
    const after = await snapshot(b.editor, b.root);

    expect(ids(after.saved)).toEqual(['k1', 'x']);
  });

  it('a plain heading with a child updated to a toggle heading takes the child when deleted right after', async () => {
    booted = await bootExact([
      { id: 'h', type: 'header', data: { text: 'H', level: 2 }, content: ['k1'] },
      P('k1', 'kid', 'h'),
      P('x', 'x'),
    ]);
    const b = booted;

    await api(b).update('h', { text: 'H', level: 2, isToggleable: true });
    await settle();
    const updated = await snapshot(b.editor, b.root);

    expect(parentOf(updated.saved, 'k1')).toBe('h');

    await apiDelete(b, 'h');
    const after = await snapshot(b.editor, b.root);

    expect(ids(after.saved)).toEqual(['x']);
  });
});
