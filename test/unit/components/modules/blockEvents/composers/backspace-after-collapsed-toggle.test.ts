import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Backspace at the start of a line right after a collapsed toggle joins the
 * line to the toggle's title, which is the line the user sees above.
 */

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
  const editable = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const backspaceAtStart = async (root: HTMLElement, id: string): Promise<void> => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
  await settle();
};

const isOpen = (root: HTMLElement, id: string): string | null =>
  root.querySelector(`[data-blok-id="${id}"] [data-blok-toggle-open]`)?.getAttribute('data-blok-toggle-open') ?? null;

describe('Backspace after a collapsed toggle', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('leaves the caret at the join point in the title, not in the hidden child', async () => {
    booted = await bootExact([
      { id: 'tg', type: 'toggle', data: { text: 'Inner' }, content: ['hid'] },
      P('hid', '', 'tg'),
      P('cur', 'tail'),
    ]);
    const { root } = booted;

    await backspaceAtStart(root, 'cur');

    const selection = window.getSelection();
    const anchor = selection?.anchorNode ?? null;
    const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

    expect(anchorElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id')).toBe('tg');

    const title = ownEditable(root, 'tg');
    const before = document.createRange();

    before.selectNodeContents(title);
    if (anchor !== null) {
      before.setEnd(anchor, selection?.anchorOffset ?? 0);
    }

    expect(before.toString()).toBe('Inner');
  });

  it('undo and redo of the join keep the toggle collapsed', async () => {
    booted = await bootExact([
      { id: 't', type: 'toggle', data: { text: 'T' }, content: ['k'] },
      P('k', 'kid', 't'),
      P('x', 'x'),
    ]);
    const { root } = booted;

    const { after } = await expectExactUndo(booted, () => backspaceAtStart(root, 'x'));

    expect(after.saved).toEqual([
      expect.objectContaining({ id: 't', data: { text: [{ text: 'Tx' }] } }),
      expect.objectContaining({ id: 'k', parent: 't' }),
    ]);
    expect(isOpen(root, 't')).toBe('false');
  });

  it('a joined line\'s children stay outside the collapsed toggle, in the line\'s place', async () => {
    booted = await bootExact([
      { id: 't', type: 'toggle', data: { text: 'T' }, content: ['k'] },
      P('k', 'kid', 't'),
      { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m'] },
      P('m', 'milk', 'x'),
      P('z', 'after'),
    ]);
    const { root } = booted;

    const { after } = await expectExactUndo(booted, () => backspaceAtStart(root, 'x'));

    expect(after.saved).toEqual([
      expect.objectContaining({ id: 't', data: { text: [{ text: 'Tx' }] } }),
      expect.objectContaining({ id: 'k', parent: 't' }),
      expect.not.objectContaining({ parent: expect.anything() }),
      expect.not.objectContaining({ parent: expect.anything() }),
    ]);
    expect(after.saved.map(block => (block as { id: string }).id)).toEqual(['t', 'k', 'm', 'z']);
    expect(root.querySelector('[data-blok-id="m"]')?.classList.contains('hidden')).toBe(false);
    expect(isOpen(root, 't')).toBe('false');
  });

  it('inside a callout, the children take the joined line\'s place among its siblings', async () => {
    booted = await bootExact([
      { id: 'co', type: 'callout', data: {}, content: ['t', 'x', 'z'] },
      { id: 't', type: 'toggle', data: { text: 'T' }, content: ['k'], parent: 'co' },
      P('k', 'kid', 't'),
      { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m', 'n'], parent: 'co' },
      P('m', 'milk', 'x'),
      P('n', 'bread', 'x'),
      P('z', 'after', 'co'),
    ]);
    const { root } = booted;

    const { after } = await expectExactUndo(booted, () => backspaceAtStart(root, 'x'));

    expect(after.saved).toEqual([
      expect.objectContaining({ id: 'co', content: ['t', 'm', 'n', 'z'] }),
      expect.objectContaining({ id: 't', parent: 'co' }),
      expect.objectContaining({ id: 'k', parent: 't' }),
      expect.objectContaining({ id: 'm', parent: 'co' }),
      expect.objectContaining({ id: 'n', parent: 'co' }),
      expect.objectContaining({ id: 'z', parent: 'co' }),
    ]);
    expect(root.querySelector('[data-blok-id="m"]')?.classList.contains('hidden')).toBe(false);
  });
});
