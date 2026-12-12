import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * User decisions on Delete and Backspace next to toggles and code blocks:
 * - Delete before a collapsed toggle joins its title; its children stay outside, one level up.
 * - Delete on an empty line before a toggle removes the line; caret at the toggle title start.
 * - Backspace at the start of a code block, or Delete before one, does nothing.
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

const typeOf = (b: Booted, id: string): string | undefined =>
  b.editor.module.blockManager.blocks.find(block => block.id === id)?.name;

const isOpen = (root: HTMLElement, id: string): string | null => {
  const holder = root.querySelector(`[data-blok-id="${id}"]`);
  const marker = Array.from(holder?.querySelectorAll('[data-blok-toggle-open]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  return marker?.getAttribute('data-blok-toggle-open') ?? null;
};

/** A key press that must change nothing: same blocks, nothing to undo. */
const expectUnchanged = async (b: Booted, id: string, key: 'Delete' | 'Backspace'): Promise<KeyboardEvent> => {
  const before = tree(b);
  const event = await press(b.root, id, key);

  expect(tree(b)).toEqual(before);
  expect(b.editor.history.canUndo()).toBe(false);

  return event;
};

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const heading = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const callout = (id: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'callout', data: { emoji: '' }, content, ...(parent === undefined ? {} : { parent }),
});

const code = (id: string, text: string, parent?: string): OutputBlockData => ({
  id, type: 'code', data: { code: text, language: 'plain' }, ...(parent === undefined ? {} : { parent }),
});

describe('Delete and Backspace next to toggles and code (user decisions)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('Delete at the end of a line before a collapsed toggle', () => {
    it('joins the title; the hidden children stay outside, visible, in the toggle\'s place', async () => {
      booted = await bootExact([
        P('cur', 'para'), toggle('t', 'Title', ['k1', 'k2'], false), { ...P('k1', 'one', 't'), content: ['k1k'] }, P('k1k', 'deep', 'k1'),
        P('k2', 'two', 't'), P('z', 'after'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['cur:root:paraTitle', 'k1:root:one', 'k1k:k1:deep', 'k2:root:two', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual([]);
      expect(caret()).toBe('cur|para');
    });

    it('before a collapsed toggleable heading does the same', async () => {
      booted = await bootExact([P('cur', 'para'), heading('t', 'Head', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      const { after } = await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));

      expect(after.saved.map(block => (block as { id: string }).id)).toEqual(['cur', 'k', 'z']);
      expect(after.saved.find(block => (block as { id: string }).id === 'k')).not.toHaveProperty('parent');
      await press(root, 'cur', 'Delete');
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('inside a callout keeps the children in the callout', async () => {
      booted = await bootExact([
        callout('co', ['cur', 't']), P('cur', 'para', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['co:root:', 'cur:co:paraTitle', 'k:co:kid']);
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('as the last line of an open toggle keeps the nested toggle\'s children in the open toggle', async () => {
      booted = await bootExact([
        toggle('t', 'T', ['k', 't2'], true), P('k', 'kid', 't'), toggle('t2', 'Inner', ['d'], false, 't'), P('d', 'deep', 't2'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'k', 'Delete'));
      await press(root, 'k', 'Delete');

      expect(tree(booted)).toEqual(['t:root:T', 'k:t:kidInner', 'd:t:deep']);
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('keeps a collapsed toggle inside it collapsed, its own child still hidden', async () => {
      booted = await bootExact([
        P('cur', 'para'), toggle('t', 'Title', ['t2'], false), toggle('t2', 'Inner', ['k'], false, 't'), P('k', 'deep', 't2'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['cur:root:paraTitle', 't2:root:Inner', 'k:t2:deep']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(isOpen(root, 't2')).toBe('false');
    });
  });

  describe('Delete on an empty line before a toggle', () => {
    const cases: Array<[string, OutputBlockData, 'true' | 'false', string[]]> = [
      ['a collapsed toggle', toggle('t', 'Title', ['k'], false), 'false', ['k']],
      ['an open toggle', toggle('t', 'Title', ['k'], true), 'true', []],
      ['a collapsed toggleable heading', heading('t', 'Title', ['k'], false), 'false', ['k']],
      ['an open toggleable heading', heading('t', 'Title', ['k'], true), 'true', []],
    ];

    it.each(cases)('at the top level removes the line; %s stays, caret at its title start', async (_name, title, open, hidden) => {
      booted = await bootExact([P('cur', ''), title, P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;
      const type = title.type;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['t:root:Title', 'k:t:kid', 'z:root:after']);
      expect(typeOf(booted, 't')).toBe(type);
      expect(isOpen(root, 't')).toBe(open);
      expect(hiddenIds(booted)).toEqual(hidden);
      expect(caret()).toBe('t|');
    });

    it('as the first line of a callout removes the line; the toggle stays, caret at its title start', async () => {
      booted = await bootExact([
        callout('co', ['cur', 't']), P('cur', '', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['co:root:', 't:co:Title', 'k:t:kid']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(caret()).toBe('t|');
    });

    it('as the first line of an open toggle removes the line; the inner toggle stays, caret at its title start', async () => {
      booted = await bootExact([
        toggle('o', 'Outer', ['cur', 't'], true), P('cur', '', 'o'), toggle('t', 'Title', ['k'], true, 'o'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['o:root:Outer', 't:o:Title', 'k:t:kid']);
      expect(caret()).toBe('t|');
    });

    it('with an empty toggle title removes the line, not the toggle', async () => {
      booted = await bootExact([P('cur', ''), toggle('t', '', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['t:root:', 'k:t:kid', 'z:root:after']);
      expect(caret()).toBe('t|');
    });
  });

  describe('Backspace at the start of a code block', () => {
    it.each<[string, OutputBlockData[], string]>([
      ['after a line', [P('a', 'above'), code('z', 'let a')], 'z'],
      ['after an empty line', [P('a', ''), code('z', 'let a')], 'z'],
      ['after a divider', [{ id: 'dv', type: 'divider', data: {} }, code('z', 'let a')], 'z'],
      ['inside a toggle, after its first line', [toggle('t', 'T', ['k', 'z'], true), P('k', 'kid', 't'), code('z', 'let a', 't')], 'z'],
      ['as the first line of a toggle', [toggle('t', 'T', ['z'], true), code('z', 'let a', 't')], 'z'],
      ['after the last line of an open toggle', [toggle('t', 'T', ['k'], true), P('k', 'kid', 't'), code('z', 'let a')], 'z'],
      ['at the top of the page', [code('z', 'let a'), P('x', 'tail')], 'z'],
    ])('%s does nothing', async (_name, blocks, id) => {
      booted = await bootExact(blocks);

      const event = await expectUnchanged(booted, id, 'Backspace');

      expect(event.defaultPrevented).toBe(true);
      expect(caret()).toBe(`${id}|`);
      expect(booted.root.querySelector('[data-blok-selected="true"]')).toBeNull();
    });
  });

  describe('Delete at the end of a line before a code block', () => {
    it.each<[string, OutputBlockData[]]>([
      ['at the top level', [P('cur', 'line'), code('z', 'let a')]],
      ['inside a toggle', [toggle('t', 'T', ['cur', 'z'], true), P('cur', 'line', 't'), code('z', 'let a', 't')]],
      ['inside a callout', [callout('co', ['cur', 'z']), P('cur', 'line', 'co'), code('z', 'let a', 'co')]],
    ])('%s does nothing', async (_name, blocks) => {
      booted = await bootExact(blocks);

      await expectUnchanged(booted, 'cur', 'Delete');

      expect(caret()).toBe('cur|line');
    });

    it('on an empty line removes the line and keeps the code block, caret at its start', async () => {
      booted = await bootExact([P('cur', ''), code('z', 'let a'), P('x', 'tail')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(root, 'cur', 'Delete'));
      await press(root, 'cur', 'Delete');

      expect(tree(booted)).toEqual(['z:root:let a', 'x:root:tail']);
      expect(typeOf(booted, 'z')).toBe('code');
      expect(caret()).toBe('z|');
    });
  });
});
