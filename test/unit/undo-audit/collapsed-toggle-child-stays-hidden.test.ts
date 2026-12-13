import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A child of a collapsed toggle stays hidden through a change to it: an
 * update or a split. Undo and redo of an API change open the toggle (lab 3
 * answer 4).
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

  // Lab 3 answer 4 (USER, 2026-12-12): undo of a change not made with the keyboard opens the toggle that holds it.
  it('through an update; undo and redo of that API update open the toggle so the change shows (lab 3 answer 4)', async () => {
    booted = await bootExact(structuredClone(COLLAPSED_TOGGLE));
    const b = booted;
    const open = (): string | null | undefined =>
      b.root.querySelector('[data-blok-id="box"] [data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open');

    expect(hidden(b, 'c1')).toBe(true);
    await (b.editor.blocks as unknown as Api).update('c1', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    expect(hidden(b, 'c1'), 'the update keeps the child hidden').toBe(true);

    b.editor.history.undo();
    await settle();

    expect(open(), 'undo opens the toggle').toBe('true');
    expect(hidden(b, 'c1')).toBe(false);
    expect(holderOf(b.root, 'c1').textContent).toContain('first');

    b.editor.history.redo();
    await settle();

    expect(open(), 'redo keeps it open').toBe('true');
    expect(hidden(b, 'c1')).toBe(false);
    expect(holderOf(b.root, 'c1').textContent).toContain('edited');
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
