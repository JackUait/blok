import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * A tool reports an edit with dispatchChange(); its save lands a moment later.
 * history.undo() called in the same task must wait for that save, then undo
 * it: the document goes back exactly, and redo brings the edit back.
 */

const DOC: OutputBlockData[] = [P('c1', 'first'), P('c2', 'second'), P('out', 'outside')];

const typeAndReport = (b: Booted, id: string, text: string): void => {
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (editable === null) {
    throw new Error(`no editable in ${id}`);
  }
  editable.textContent = text;
  (b.editor.blocks.getById(id) as { dispatchChange: () => void }).dispatchChange();
};

describe('history.undo right after dispatchChange', () => {
  const booted: Booted[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const b of booted.splice(0)) {
      await b.destroy();
    }
    vi.restoreAllMocks();
  });

  it('undoes the pending edit exactly, and redo brings it back', async () => {
    // The state the edit reaches when nothing interrupts it.
    const ref = await bootExact(structuredClone(DOC));

    booted.push(ref);
    typeAndReport(ref, 'c1', 'typed');
    await settle();
    const expectedAfter = await snapshot(ref.editor, ref.root);

    const b = await bootExact(structuredClone(DOC));

    booted.push(b);
    const before = await snapshot(b.editor, b.root);

    typeAndReport(b, 'c1', 'typed');
    b.editor.history.undo();
    await settle();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved).toEqual(before.saved);
    expect(undone.model).toEqual(before.model);

    b.editor.history.redo();
    await settle();
    const redone = await snapshot(b.editor, b.root);

    expect(redone.saved).toEqual(expectedAfter.saved);
    expect(redone.model).toEqual(expectedAfter.model);
  });
});
