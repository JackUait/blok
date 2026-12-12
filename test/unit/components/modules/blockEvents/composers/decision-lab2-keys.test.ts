import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * User decisions (lab 2) on Delete and Backspace:
 * - 2: Delete on an empty first line of a callout removes it; caret at the next line start.
 * - 3: Backspace at a code start with an empty line above does nothing.
 * - 4: Backspace at the start of a collapsed toggle heading turns it into a plain heading;
 *   its children stay nested under it, now visible.
 * - 5: Backspace at the start of the first Tab-nested line outdents it; it takes the lines after it.
 * - 6: Backspace on an empty first line of an open toggle removes it; caret at the title end.
 * - 7: Delete at the end of a line whose first child is an image (or video, embed) selects that block.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
  const editable = Array.from(holder?.querySelectorAll<HTMLElement>(EDITABLE) ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const press = async (root: HTMLElement, id: string, key: 'Delete' | 'Backspace'): Promise<KeyboardEvent> => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(key === 'Backspace');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

  editable.dispatchEvent(event);
  await settle();

  return event;
};

/** `id|text before the caret|text after the caret` in the block that holds it, or `none`. */
const caret = (): string => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const holder = element?.closest<HTMLElement>('[data-blok-id]') ?? null;

  if (holder === null || anchor === null) {
    return 'none';
  }
  const editable = Array.from(holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(candidate => candidate.closest('[data-blok-id]') === holder && candidate.contains(anchor));

  if (editable === undefined) {
    return `${holder.getAttribute('data-blok-id') ?? ''}|?`;
  }
  const before = document.createRange();

  before.selectNodeContents(editable);
  before.setEnd(anchor, selection?.anchorOffset ?? 0);
  const text = before.toString();

  return `${holder.getAttribute('data-blok-id') ?? ''}|${text}|${(editable.textContent ?? '').slice(text.length)}`;
};

const isHidden = (holder: HTMLElement): boolean =>
  holder.classList.contains('hidden') || holder.closest('[hidden]') !== null;

/** `id:parent:text` per block in flat order. */
const tree = (b: Booted): string[] => b.editor.module.blockManager.blocks.map(block => {
  const editable = Array.from(block.holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(element => element.closest('[data-blok-id]') === block.holder);

  return `${block.id}:${block.parentId ?? 'root'}:${(editable?.textContent ?? '').trim()}`;
});

const hiddenIds = (b: Booted): string[] => b.editor.module.blockManager.blocks
  .filter(block => isHidden(block.holder))
  .map(block => block.id);

const selectedIds = (root: HTMLElement): string[] => Array.from(root.querySelectorAll('[data-blok-selected="true"]'))
  .map(element => element.getAttribute('data-blok-id') ?? '');

const toggle = (id: string, text: string, content: string[], open: boolean): OutputBlockData => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content,
});

const heading = (id: string, text: string, content: string[], open: boolean, level = 2): OutputBlockData => ({
  id, type: 'header', data: { text, level, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content,
});

const callout = (id: string, content: string[]): OutputBlockData => ({ id, type: 'callout', data: { emoji: '' }, content });

const withKids = (block: OutputBlockData, content: string[]): OutputBlockData => ({ ...block, content });

const image = (id: string, parent: string): OutputBlockData => ({ id, type: 'image', data: { url: PNG, caption: '' }, parent });

const video = (id: string, parent: string): OutputBlockData => ({ id, type: 'video', data: { url: 'https://example.com/a.mp4', caption: '' }, parent });

const embed = (id: string, parent: string): OutputBlockData => ({
  id,
  type: 'embed',
  data: { service: 'codepen', source: 'https://codepen.io/team/pen/abc123', embed: 'https://codepen.io/abc123?default-tab=result' },
  parent,
});

describe('Delete and Backspace (user decisions, lab 2)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('card 2: Delete on an empty first line of a callout', () => {
    it('removes the line; caret at the start of the next line', async () => {
      booted = await bootExact([callout('co', ['e', 'c']), P('e', '', 'co'), P('c', 'second', 'co'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'e', 'Delete'));
      await press(root, 'e', 'Delete');

      expect(tree(booted)).toEqual(['co:root:', 'c:co:second', 'z:root:after']);
      expect(caret()).toBe('c||second');
    });

    it('as the only line of the callout changes nothing (kept)', async () => {
      booted = await bootExact([callout('co', ['e']), P('e', '', 'co'), P('z', 'after')]);
      const before = tree(booted);

      await press(booted.root, 'e', 'Delete');

      expect(tree(booted)).toEqual(before);
      expect(booted.editor.history.canUndo()).toBe(false);
    });
  });

  describe('card 3: Backspace at the start of code with an empty line above', () => {
    it('does nothing (kept)', async () => {
      booted = await bootExact([P('a', 'above'), P('e', ''), { id: 'c', type: 'code', data: { code: 'let a', language: 'plain' } }]);
      const before = tree(booted);

      const event = await press(booted.root, 'c', 'Backspace');

      expect(tree(booted)).toEqual(before);
      expect(booted.editor.history.canUndo()).toBe(false);
      expect(event.defaultPrevented).toBe(true);
      expect(caret()).toBe('c||let a');
    });
  });

  describe('card 4: Backspace at the start of a collapsed toggle heading', () => {
    it('turns it into a plain heading of the same level; its children stay nested and show', async () => {
      booted = await bootExact([P('x', 'Text'), heading('h', 'Details', ['k'], false, 3), P('k', 'milk', 'h'), P('z', 'after')]);
      const { root } = booted;

      const { after } = await expectExactUndo(booted, () => press(root, 'h', 'Backspace'));
      await press(root, 'h', 'Backspace');

      expect(tree(booted)).toEqual(['x:root:Text', 'h:root:Details', 'k:h:milk', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual([]);
      const saved = after.saved.find(block => (block as { id: string }).id === 'h') as { type: string; data: Record<string, unknown> };

      expect(saved.type).toBe('header');
      expect(saved.data.level).toBe(3);
      expect(saved.data.isToggleable).not.toBe(true);
      expect(caret()).toBe('h||Details');
    });
  });

  describe('card 4: Backspace at the start of an open toggle heading', () => {
    it('joins its text to the line above; its children nest under that line (kept, nothing lost)', async () => {
      booted = await bootExact([P('x', 'Text'), heading('h', 'Details', ['k'], true, 3), P('k', 'milk', 'h'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'h', 'Backspace'));
      await press(root, 'h', 'Backspace');

      expect(tree(booted)).toEqual(['x:root:TextDetails', 'k:x:milk', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual([]);
      expect(caret()).toBe('x|Text|Details');
    });
  });

  describe('card 5: Backspace at the start of the first Tab-nested line', () => {
    it('outdents it; the lines after it become its children (kept)', async () => {
      booted = await bootExact([withKids(P('p', 'Parent'), ['n', 'm']), P('n', 'nested', 'p'), P('m', 'second', 'p'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'n', 'Backspace'));
      await press(root, 'n', 'Backspace');

      expect(tree(booted)).toEqual(['p:root:Parent', 'n:root:nested', 'm:n:second', 'z:root:after']);
      expect(caret()).toBe('n||nested');
    });
  });

  describe('card 6: Backspace on an empty first line of an open toggle', () => {
    it('removes the line; caret at the end of the title', async () => {
      booted = await bootExact([toggle('t', 'Details', ['e', 'm'], true), P('e', '', 't'), P('m', 'second', 't'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'e', 'Backspace'));
      await press(root, 'e', 'Backspace');

      expect(tree(booted)).toEqual(['t:root:Details', 'm:t:second', 'z:root:after']);
      expect(caret()).toBe('t|Details|');
    });

    it('in an open toggle heading does the same', async () => {
      booted = await bootExact([heading('t', 'Details', ['e', 'm'], true), P('e', '', 't'), P('m', 'second', 't')]);
      const { root } = booted;

      await press(root, 'e', 'Backspace');

      expect(tree(booted)).toEqual(['t:root:Details', 'm:t:second']);
      expect(caret()).toBe('t|Details|');
    });
  });

  describe('card 7: Delete at the end of a line whose first child is media', () => {
    it.each<[string, OutputBlockData[]]>([
      ['a line, first child an image', [withKids(P('p', 'Parent'), ['im', 'k']), image('im', 'p'), P('k', 'kid', 'p')]],
      ['an open toggle title, first child an image', [toggle('p', 'Parent', ['im', 'k'], true), image('im', 'p'), P('k', 'kid', 'p')]],
      ['an open toggle title, first child a video', [toggle('p', 'Parent', ['im'], true), video('im', 'p')]],
      ['an open toggle title, first child an embed', [toggle('p', 'Parent', ['im'], true), embed('im', 'p')]],
    ])('%s selects that block and changes nothing', async (_name, blocks) => {
      booted = await bootExact([...blocks, P('z', 'after')]);
      const before = tree(booted);

      const event = await press(booted.root, 'p', 'Delete');

      expect(selectedIds(booted.root)).toEqual(['im']);
      expect(event.defaultPrevented).toBe(true);
      expect(tree(booted)).toEqual(before);
      expect(booted.editor.history.canUndo()).toBe(false);
    });
  });
});
