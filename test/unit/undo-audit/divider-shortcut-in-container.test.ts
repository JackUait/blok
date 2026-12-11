import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * The divider shortcut turns the block into a divider and adds an empty
 * paragraph after it, in the same container: inside a toggle or callout the
 * paragraph is that container's child, never a root block in its slot.
 */

const inBox = (type: string, data: Record<string, unknown>): OutputBlockData[] => [
  { id: 'box', type, data, content: ['c1', 'c2'] },
  // "—-": what "---" leaves once the "--" em dash shortcut has run.
  P('c1', '—-', 'box'),
  P('c2', 'two', 'box'),
  P('out', 'outside'),
];

const CONTAINERS: Array<{ name: string; blocks: OutputBlockData[] }> = [
  { name: 'top level', blocks: [P('c1', '—-'), P('c2', 'two'), P('out', 'outside')] },
  { name: 'toggle', blocks: inBox('toggle', { text: 'Toggle', isOpen: true }) },
  { name: 'callout', blocks: inBox('callout', { emoji: '', textColor: null, backgroundColor: null }) },
];

/** The input event of typing `data` at the end of block `id`. */
const typeAtEnd = async (b: Booted, id: string, data: string): Promise<void> => {
  const holder = holderOf(b.root, id);
  const el = holder.querySelector<HTMLElement>('[contenteditable="true"]');

  if (el === null) {
    throw new Error(`no editable in ${id}`);
  }
  const manager = b.editor.module.blockManager as unknown as { currentBlock: Block | undefined };

  manager.currentBlock = b.editor.module.blockManager.getBlockById(id);
  el.focus();
  const range = document.createRange();

  range.selectNodeContents(el);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // The block already holds the text the key would leave ("—-" reads as "---"):
  // only the input event is missing.
  el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data, bubbles: true }));
  await settle();
};

describe('divider shortcut keeps the new paragraph in the container', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of CONTAINERS) {
    it(`"---" makes a divider and a paragraph after it, undone exactly (${ctx.name})`, async () => {
      booted = await bootExact(structuredClone(ctx.blocks));
      const b = booted;
      // Here the typed '-' is not a step of its own; the Chromium spec checks the real two steps.
      const { after } = await expectExactUndo(b, () => typeAtEnd(b, 'c1', '-'));
      const saved = after.saved as OutputBlockData[];
      const c1 = saved.find(block => block.id === 'c1');
      const order = saved.map(block => block.id);
      const added = saved[order.indexOf('c1') + 1];

      expect(c1?.type).toBe('divider');
      expect(added?.type).toBe('paragraph');
      expect(added?.parent).toBe(c1?.parent);
    });
  }
});
