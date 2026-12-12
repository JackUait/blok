import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * User decisions: a parent line and its first child line join.
 * - Delete at the end of an open toggle's title, or of a line with a nested line below.
 * - Backspace at the start of the first line of an open toggle or toggle heading.
 * - Delete at the end of the last sub-item joins the next outer item.
 * The joined line's own children and the later lines stay where they are.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';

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

/** `id|text before the caret` in the block that holds it, or `none`. */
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

  return `${holder.getAttribute('data-blok-id') ?? ''}|${before.toString()}`;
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

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const heading = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const withKids = (id: string, text: string, content: string[], parent?: string): OutputBlockData => ({
  ...P(id, text, parent), content,
});

const quote = (id: string, text: string, parent?: string): OutputBlockData => ({
  id, type: 'quote', data: { text, size: 'default' }, ...(parent === undefined ? {} : { parent }),
});

const listItem = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData => ({
  id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
});

/** Presses the key, checks one exact undo and redo, then presses it again for the result. */
const joinOnce = async (b: Booted, id: string, key: 'Delete' | 'Backspace'): Promise<void> => {
  await expectExactUndo(b, () => press(b.root, id, key));
  await press(b.root, id, key);
};

describe('A parent line and its first child line join (user decisions)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('Delete at the end of an open toggle title', () => {
    it('joins the first line to the title; the next line becomes the first child', async () => {
      booted = await bootExact([toggle('t', 'Details', ['k', 'k2'], true), P('k', 'first', 't'), P('k2', 'second', 't'), P('z', 'after')]);

      await joinOnce(booted, 't', 'Delete');

      expect(tree(booted)).toEqual(['t:root:Detailsfirst', 'k2:t:second', 'z:root:after']);
      expect(caret()).toBe('t|Details');
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('of a toggle heading does the same', async () => {
      booted = await bootExact([heading('t', 'Head', ['k', 'k2'], true), P('k', 'first', 't'), P('k2', 'second', 't')]);

      await joinOnce(booted, 't', 'Delete');

      expect(tree(booted)).toEqual(['t:root:Headfirst', 'k2:t:second']);
      expect(caret()).toBe('t|Head');
    });

    it('keeps the joined line\'s own children in the toggle, before the next line', async () => {
      booted = await bootExact([
        toggle('t', 'Details', ['k', 'k2'], true), withKids('k', 'first', ['kk'], 't'), P('kk', 'deep', 'k'), P('k2', 'second', 't'),
      ]);

      await joinOnce(booted, 't', 'Delete');

      expect(tree(booted)).toEqual(['t:root:Detailsfirst', 'kk:t:deep', 'k2:t:second']);
      expect(hiddenIds(booted)).toEqual([]);
    });
  });

  describe('Delete at the end of a line with its own nested line below', () => {
    it('joins the nested line to the line', async () => {
      booted = await bootExact([withKids('x', 'Parent', ['n']), P('n', 'nested', 'x'), P('z', 'below')]);

      await joinOnce(booted, 'x', 'Delete');

      expect(tree(booted)).toEqual(['x:root:Parentnested', 'z:root:below']);
      expect(caret()).toBe('x|Parent');
    });

    it('keeps the nested line\'s children and the next nested line under the line', async () => {
      booted = await bootExact([
        withKids('x', 'Parent', ['n', 'n2']), withKids('n', 'nested', ['nn'], 'x'), P('nn', 'deep', 'n'), P('n2', 'more', 'x'), P('z', 'below'),
      ]);

      await joinOnce(booted, 'x', 'Delete');

      expect(tree(booted)).toEqual(['x:root:Parentnested', 'nn:x:deep', 'n2:x:more', 'z:root:below']);
    });

    it('works for a nested line with its own child', async () => {
      booted = await bootExact([withKids('top', 'top', ['m']), withKids('m', 'milk', ['d'], 'top'), P('d', 'deep', 'm'), P('z', 'after')]);

      await joinOnce(booted, 'm', 'Delete');

      expect(tree(booted)).toEqual(['top:root:top', 'm:top:milkdeep', 'z:root:after']);
      expect(caret()).toBe('m|milk');
    });

    it('works for a list item with a sub-item', async () => {
      booted = await bootExact([listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li'), listItem('l2', 'two')]);

      await joinOnce(booted, 'li', 'Delete');

      expect(tree(booted)).toEqual(['li:root:itemsub', 'l2:root:two']);
      expect(caret()).toBe('li|item');
    });
  });

  describe('Delete at the end of the last sub-item before the next outer item', () => {
    it('joins the outer item to the sub-item', async () => {
      booted = await bootExact([listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li'), listItem('l2', 'two')]);

      await joinOnce(booted, 'lk', 'Delete');

      expect(tree(booted)).toEqual(['li:root:item', 'lk:li:subtwo']);
      expect(caret()).toBe('lk|sub');
    });

    it('puts the outer item\'s own sub-item under the joined sub-item', async () => {
      booted = await bootExact([
        listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li'), listItem('l2', 'two', undefined, ['l2k']), listItem('l2k', 'twosub', 'l2'),
      ]);

      await joinOnce(booted, 'lk', 'Delete');

      expect(tree(booted)).toEqual(['li:root:item', 'lk:li:subtwo', 'l2k:lk:twosub']);
    });

    it('does the same for a nested line before the next outer line', async () => {
      booted = await bootExact([withKids('x', 'Parent', ['n']), P('n', 'nested', 'x'), P('z', 'below')]);

      await joinOnce(booted, 'n', 'Delete');

      expect(tree(booted)).toEqual(['x:root:Parent', 'n:x:nestedbelow']);
      expect(caret()).toBe('n|nested');
    });

    it('never pulls a line out from below an open toggle', async () => {
      booted = await bootExact([toggle('t', 'T', ['k'], true), P('k', 'kid', 't'), P('z', 'after')]);
      const before = tree(booted);

      await press(booted.root, 'k', 'Delete');

      expect(tree(booted)).toEqual(before);
      expect(booted.editor.history.canUndo()).toBe(false);
    });
  });

  describe('Backspace at the start of the first line nested in a quote', () => {
    it('joins the line to the quote; the next nested line stays nested', async () => {
      booted = await bootExact([
        { ...quote('q', 'said'), content: ['n', 'm'] }, P('n', 'nested', 'q'), P('m', 'more', 'q'),
      ]);

      await joinOnce(booted, 'n', 'Backspace');

      expect(tree(booted)).toEqual(['q:root:saidnested', 'm:q:more']);
      expect(caret()).toBe('q|said');
    });
  });

  describe('Backspace at the start of the first line of an open toggle', () => {
    it('joins the line to the title; the next line becomes the first child', async () => {
      booted = await bootExact([toggle('t', 'Details', ['k', 'm'], true), P('k', 'first', 't'), P('m', 'second', 't'), P('z', 'after')]);

      await joinOnce(booted, 'k', 'Backspace');

      expect(tree(booted)).toEqual(['t:root:Detailsfirst', 'm:t:second', 'z:root:after']);
      expect(caret()).toBe('t|Details');
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('of a toggle heading does the same', async () => {
      booted = await bootExact([heading('h', 'Head', ['k', 'm'], true), P('k', 'kid', 'h'), P('m', 'more', 'h')]);

      await joinOnce(booted, 'k', 'Backspace');

      expect(tree(booted)).toEqual(['h:root:Headkid', 'm:h:more']);
      expect(caret()).toBe('h|Head');
    });

    it('joins a quote that is the first line to the title', async () => {
      booted = await bootExact([toggle('t', 'T', ['q', 'k'], true), quote('q', 'said', 't'), P('k', 'kid', 't')]);

      await joinOnce(booted, 'q', 'Backspace');

      expect(tree(booted)).toEqual(['t:root:Tsaid', 'k:t:kid']);
      expect(caret()).toBe('t|T');
    });

    it('keeps the line\'s own children in the toggle, before the next line', async () => {
      booted = await bootExact([
        toggle('t', 'T', ['k', 'm'], true), withKids('k', 'kid', ['kk'], 't'), P('kk', 'deep', 'k'), P('m', 'more', 't'),
      ]);

      await joinOnce(booted, 'k', 'Backspace');

      expect(tree(booted)).toEqual(['t:root:Tkid', 'kk:t:deep', 'm:t:more']);
      expect(hiddenIds(booted)).toEqual([]);
    });
  });
});
