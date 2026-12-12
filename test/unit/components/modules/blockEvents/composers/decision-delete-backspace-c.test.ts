import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * User decision: Backspace on an empty line right below an image removes the
 * line and selects the image, the same as Delete on an empty line before one.
 * No caret goes into the caption.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const image = (id: string, caption: string, parent?: string): OutputBlockData => ({
  id, type: 'image', data: { url: PNG, caption }, ...(parent === undefined ? {} : { parent }),
});

const callout = (id: string, content: string[]): OutputBlockData => ({ id, type: 'callout', data: { emoji: '' }, content });

const holderOf = (root: HTMLElement, id: string): HTMLElement => {
  const holder = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (holder === null) {
    throw new Error(`no holder ${id}`);
  }

  return holder;
};

const backspaceAtStart = async (root: HTMLElement, id: string): Promise<void> => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
  await settle();
};

/** `id:parent` per block in flat order. */
const tree = (b: Booted): string[] => b.editor.module.blockManager.blocks.map(block => `${block.id}:${block.parentId ?? 'root'}`);

const selectedIds = (b: Booted): string[] => b.editor.module.blockManager.blocks
  .filter(block => block.selected)
  .map(block => block.id);

/** The block holding the caret, or `none`. */
const caretBlock = (): string => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest<HTMLElement>('[data-blok-id]')?.getAttribute('data-blok-id') ?? 'none';
};

describe('Backspace on an empty line below an image (user decision)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('removes the line and selects the image, with one exact undo', async () => {
    booted = await bootExact([P('a', 'above'), image('im', ''), P('x', ''), P('z', 'after')]);
    const { root } = booted;

    await expectExactUndo(booted, () => backspaceAtStart(root, 'x'));
    await backspaceAtStart(root, 'x');

    expect(selectedIds(booted)).toEqual(['im']);
    expect(tree(booted)).toEqual(['a:root', 'im:root', 'z:root']);
    expect(caretBlock()).toBe('none');
  });

  it('selects an image that has a caption too', async () => {
    booted = await bootExact([image('im', 'A cat'), P('x', '')]);

    await backspaceAtStart(booted.root, 'x');

    expect(selectedIds(booted)).toEqual(['im']);
    expect(tree(booted)).toEqual(['im:root']);
    expect(caretBlock()).toBe('none');
  });

  it('inside a callout, a line below the image goes and the image is selected', async () => {
    booted = await bootExact([callout('co', ['im', 'x']), image('im', '', 'co'), P('x', '', 'co')]);
    const { root } = booted;

    await expectExactUndo(booted, () => backspaceAtStart(root, 'x'));
    await backspaceAtStart(root, 'x');

    expect(selectedIds(booted)).toEqual(['im']);
    expect(tree(booted)).toEqual(['co:root', 'im:co']);
    expect(caretBlock()).toBe('none');
  });

  it('a line with text below an image still selects the image and keeps the line', async () => {
    booted = await bootExact([image('im', ''), P('x', 'text')]);

    await backspaceAtStart(booted.root, 'x');

    expect(selectedIds(booted)).toEqual(['im']);
    expect(tree(booted)).toEqual(['im:root', 'x:root']);
  });
});
