/**
 * A closed toggle hides its children, and also a child's own children when they
 * sit beside it. Turned into text by a redo, it must show them all.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

type Convert = (id: string, type: string) => Promise<unknown>;

const state: { booted: Booted | null } = { booted: null };

describe('redo of turning a closed toggle into text', () => {
  afterEach(async () => {
    await state.booted?.destroy();
    state.booted = null;
  });

  it('shows a child of a child', async () => {
    const booted = await bootExact([
      { id: 'closed', type: 'toggle', data: { text: 'closed', isOpen: false }, content: ['child'] },
      { ...P('child', 'child', 'closed'), content: ['grandchild'] },
      P('grandchild', 'grandchild', 'child'),
      P('after', 'after'),
    ]);

    state.booted = booted;

    await expectExactUndo(booted, () => (booted.editor.blocks as unknown as { convert: Convert }).convert('closed', 'paragraph'));

    booted.editor.history.redo();
    await expect.poll(() => booted.root.querySelector('[data-blok-id="grandchild"]')?.classList.contains('hidden')).toBe(false);
  });
});
