import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: true, content: [[{ blocks: ['h0'] }, { blocks: ['h1'] }], [{ blocks: ['m'] }, { blocks: ['x'] }]] }, content: ['h0', 'h1', 'm', 'x'] },
    { id: 'h0', type: 'paragraph', parent: 't', data: { text: 'H0' } },
    { id: 'h1', type: 'paragraph', parent: 't', data: { text: 'H1' } },
    { id: 'm', type: 'paragraph', parent: 't', data: { text: 'M' } },
    { id: 'x', type: 'paragraph', parent: 't', data: { text: 'X' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

interface CaretEditor { caret: { setToBlock: (id: string, position: string) => boolean } }

const pressEnterAtStart = async (booted: Booted, id: string): Promise<void> => {
  const editable = booted.holder.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (!(editable instanceof HTMLElement) || editable.firstChild === null) {
    throw new Error(`no editable text in ${id}`);
  }
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'start');
  editable.focus();
  const range = document.createRange();

  range.setStart(editable.firstChild, 0);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  await settle();
};

describe('Enter at the start of a cell\'s first line', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it.each([{ name: 'attached', detached: false }, { name: 'detached', detached: true }])('adds the new line to that cell, not to the header cell before it ($name)', async ({ detached }) => {
    booted = await boot(doc(), { dataModel: 'hierarchical', detached });

    await pressEnterAtStart(booted, 'm');
    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const view = viewTable(await booted.editor.save());

    expect(view?.grid[0][1].texts).toEqual(['paragraph:H1']);
    expect(view?.grid[1][0].texts).toEqual(['paragraph:', 'paragraph:M']);
  });
});