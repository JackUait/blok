import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, holderOf, P, settle, type Booted } from '../../undo-audit/helpers/exactness';
import type { OutputBlockData } from '../../../../types';

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const own = holderOf(root, id);
  const editable = Array.from(own.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === own);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const pressAtStart = async (b: Booted, id: string, key: string): Promise<void> => {
  const editable = ownEditable(b.root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  (b.editor.module.blockManager as unknown as { setCurrentBlockByChildNode: (node: Node) => unknown })
    .setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await settle();
};

const caretBlockId = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const openToggle = (id: string, content: string[]): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: 'Outer', isOpen: true }, content });

describe('the line above an open toggle\'s first child is the toggle title', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('ArrowUp from an empty first child lands in the title', async () => {
    booted = await bootExact([P('z', 'z'), openToggle('o', ['a']), P('a', '', 'o')]);

    await pressAtStart(booted, 'a', 'ArrowUp');

    expect(caretBlockId()).toBe('o');
  });

  it('ArrowUp from a first child under a nested open toggle lands in the inner title', async () => {
    booted = await bootExact([
      P('z', 'z'),
      openToggle('o', ['p']),
      { ...openToggle('p', ['a']), parent: 'o' },
      P('a', 'a', 'p'),
    ]);

    await pressAtStart(booted, 'a', 'ArrowUp');

    expect(caretBlockId()).toBe('p');
  });
});
