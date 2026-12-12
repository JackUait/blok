import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, type Booted } from './helpers/exactness';

/**
 * A native text drop is done by the browser, in one task: drop on the target,
 * then beforeinput deleteByDrag on the source, then beforeinput insertFromDrop
 * on the target. Both writes are one undo step.
 */

const editableOf = (b: Booted, id: string): HTMLElement => {
  const el = holderOf(b.root, id).querySelector<HTMLElement>('[contenteditable="true"]');

  if (el === null) {
    throw new Error(`no editable in ${id}`);
  }

  return el;
};

/** One browser edit: beforeinput, the DOM change, input. */
const edit = (target: HTMLElement, inputType: string, text: string): void => {
  const el = target;

  el.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
  el.textContent = text;
  el.dispatchEvent(new InputEvent('input', { inputType, bubbles: true }));
};

const nativeDrop = async (b: Booted, moves: { from: string; fromText: string; to: string; toText: string }): Promise<void> => {
  const source = editableOf(b, moves.from);
  const target = editableOf(b, moves.to);

  source.focus();
  target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
  edit(source, 'deleteByDrag', moves.fromText);
  // Chromium drains microtasks between the two edits, and the source's save lands there.
  for (let i = 0; i < 50; i++) {
    await Promise.resolve();
  }
  edit(target, 'insertFromDrop', moves.toText);
};

const CONTEXTS: Array<{ name: string; blocks: OutputBlockData[] }> = [
  { name: 'top', blocks: [P('a', 'alpha bravo'), P('b', 'charlie'), P('p-after', 'after')] },
  {
    name: 'toggle',
    blocks: [
      { id: 'box', type: 'toggle', data: { text: 'Box title', isOpen: true }, content: ['a', 'b'] },
      P('a', 'alpha bravo', 'box'),
      P('b', 'charlie', 'box'),
      P('p-after', 'after'),
    ],
  },
];

describe('a native text drop is one undo step', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of CONTEXTS) {
    it(`a word dragged into another block undoes in one step (${ctx.name})`, async () => {
      booted = await bootExact(structuredClone(ctx.blocks));
      const b = booted;
      const { after } = await expectExactUndo(b, () => nativeDrop(b, { from: 'a', fromText: 'alpha', to: 'b', toText: 'charlie bravo' }));

      expect(JSON.stringify(after.saved)).toContain('charlie bravo');
    });

    it(`a word dragged later in the same block undoes in one step (${ctx.name})`, async () => {
      booted = await bootExact(structuredClone(ctx.blocks));
      const b = booted;
      const { after } = await expectExactUndo(b, () => nativeDrop(b, { from: 'a', fromText: ' bravo', to: 'a', toText: ' bravoalpha' }));

      expect(JSON.stringify(after.saved)).toContain(' bravoalpha');
    });
  }
});
