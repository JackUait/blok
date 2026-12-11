import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A child of a collapsed toggle stays hidden through every change to it:
 * an update, its undo and redo, and a split. Only opening the toggle shows it.
 */

const COLLAPSED_TOGGLE: OutputBlockData[] = [
  { id: 'box', type: 'toggle', data: { text: 'Toggle' }, content: ['c1', 'c2'] },
  P('c1', 'first', 'box'),
  P('c2', 'second', 'box'),
  P('out', 'outside'),
];

const COLLAPSED_HEADING: OutputBlockData[] = [
  { id: 'box', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true }, content: ['c1', 'c2'] },
  P('c1', 'first', 'box'),
  P('c2', 'second', 'box'),
  P('out', 'outside'),
];

type Api = Record<string, (...args: unknown[]) => unknown>;

const hidden = (b: Booted, id: string): boolean => holderOf(b.root, id).classList.contains('hidden');

describe('a child of a collapsed toggle stays hidden', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('through an update, its undo and redo', async () => {
    booted = await bootExact(structuredClone(COLLAPSED_TOGGLE));
    const b = booted;

    expect(hidden(b, 'c1')).toBe(true);
    const { after } = await expectExactUndo(b, async () => {
      await (b.editor.blocks as unknown as Api).update('c1', { text: 'edited' });
    });

    expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1', hidden: true })]));
  });

  it('through a split under a collapsed toggle heading; redo opens the heading with its children', async () => {
    booted = await bootExact(structuredClone(COLLAPSED_HEADING));
    const b = booted;
    const api = b.editor.blocks as unknown as Api;
    const open = (): string | null | undefined =>
      b.root.querySelector('[data-blok-id="box"] [data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open');

    expect(hidden(b, 'c1')).toBe(true);
    const index = await api.getBlockIndex('c1') as number;

    api.splitBlock('c1', { text: 'fi' }, 'paragraph', { text: 'rst' }, index + 1);
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    expect(hidden(b, 'c1')).toBe(true);
    expect(hidden(b, 'c2')).toBe(true);

    b.editor.history.undo();
    await settle();
    // Redo puts the caret in the split block, so it opens the heading (open
    // state is personal, not history): its children show with it.
    b.editor.history.redo();
    await settle();

    expect(open()).toBe('true');
    expect(hidden(b, 'c1')).toBe(false);
    expect(hidden(b, 'c2')).toBe(false);
  });
});
