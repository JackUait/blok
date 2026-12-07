import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const GDOCS_LIST = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-dd">'
  + '<ul style="margin-top:0;margin-bottom:0;">'
  + '<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation"><span>P1</span></p></li>'
  + '<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation"><span>P2</span></p></li>'
  + '</ul></b>';

const GDOCS_NESTED_LIST = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-ee">'
  + '<ul style="margin-top:0;margin-bottom:0;">'
  + '<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation"><span>P1</span></p></li>'
  + '<ul style="margin-top:0;margin-bottom:0;">'
  + '<li dir="ltr" style="list-style-type:circle;" aria-level="2"><p dir="ltr" role="presentation"><span>N1</span></p></li>'
  + '</ul>'
  + '<li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation"><span>P2</span></p></li>'
  + '</ul></b>';

const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: true, content: [[{ blocks: ['h0'] }, { blocks: ['h1'] }], [{ blocks: ['m'] }, { blocks: ['la', 'lb'] }]] },
      content: ['h0', 'h1', 'm', 'la', 'lb'],
    },
    { id: 'h0', type: 'paragraph', parent: 't', data: { text: 'H0' } },
    { id: 'h1', type: 'paragraph', parent: 't', data: { text: 'H1' } },
    { id: 'm', type: 'paragraph', parent: 't', data: { text: 'M' } },
    { id: 'la', type: 'paragraph', parent: 't', data: { text: 'LA' } },
    { id: 'lb', type: 'paragraph', parent: 't', data: { text: 'LB' } },
    // A block after the table: the pasted holders then land outside the grid.
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

const pasteAtEnd = async (booted: Booted, id: string, payload: { plain: string; html?: string }): Promise<void> => {
  const editable = booted.holder.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`);
  const text = editable?.firstChild;

  if (!(editable instanceof HTMLElement) || !(text instanceof Text)) {
    throw new Error(`no editable text in ${id}`);
  }
  // A click makes the block current; the table reads it to claim new blocks.
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'end');
  editable.focus();
  const range = document.createRange();

  range.setStart(text, text.length);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  const types = payload.html === undefined ? ['text/plain'] : ['text/html', 'text/plain'];
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: {
      types,
      files: [],
      items: [],
      getData: (type: string): string => {
        if (type === 'text/plain') {
          return payload.plain;
        }

        return type === 'text/html' ? payload.html ?? '' : '';
      },
    },
  });
  editable.dispatchEvent(event);
  await settle();
  await new Promise(resolve => setTimeout(resolve, 50));
  await settle();
};

const readOnlyRoundTrip = async (booted: Booted): Promise<void> => {
  await booted.editor.readOnly.toggle(true);
  await settle();
  await booted.editor.readOnly.toggle(false);
  await settle();
};

describe('a multi-line paste at the end of the table\'s last cell', () => {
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

  describe.each([
    { name: 'attached holder', detached: false },
    { name: 'detached holder', detached: true },
  ])('$name', ({ detached }) => {
    it('keeps plain-text lines in that cell, not in the header, across a read-only round trip', async () => {
      booted = await boot(doc(), { dataModel: 'hierarchical', detached });

      await pasteAtEnd(booted, 'lb', { plain: 'P1\nP2' });

      const first = viewTable(await booted.editor.save());

      expect(first?.grid[0][0].texts).toEqual(['paragraph:H0']);
      expect(first?.grid[1][1].texts).toEqual(['paragraph:LA', 'paragraph:LBP1', 'paragraph:P2']);

      await readOnlyRoundTrip(booted);

      const second = viewTable(await booted.editor.save());

      expect(second?.rootTexts).toEqual(['paragraph:After']);
      expect(second?.grid[0][0].texts).toEqual(['paragraph:H0']);
      expect(second?.grid[1][1].texts).toEqual(['paragraph:LA', 'paragraph:LBP1', 'paragraph:P2']);
    });

    it('keeps a pasted Google Docs list in that cell, not in the header, across a read-only round trip', async () => {
      booted = await boot(doc(), { dataModel: 'hierarchical', detached });

      await pasteAtEnd(booted, 'lb', { plain: 'P1\nP2', html: GDOCS_LIST });

      const first = viewTable(await booted.editor.save());

      expect(first?.grid[0][0].texts).toEqual(['paragraph:H0']);
      expect(first?.grid[1][1].texts).toEqual(['paragraph:LA', 'paragraph:LB', 'list:P1', 'list:P2']);

      await readOnlyRoundTrip(booted);

      const second = viewTable(await booted.editor.save());

      expect(second?.rootTexts).toEqual(['paragraph:After']);
      expect(second?.grid[0][0].texts).toEqual(['paragraph:H0']);
      expect(second?.grid[1][1].texts).toEqual(['paragraph:LA', 'paragraph:LB', 'list:P1', 'list:P2']);
    });
  });

  it('keeps a pasted nested Google Docs list in that cell, its child under its bullet, across a read-only round trip', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical', detached: true });

    await pasteAtEnd(booted, 'lb', { plain: 'P1\nN1\nP2', html: GDOCS_NESTED_LIST });
    await readOnlyRoundTrip(booted);

    const saved = await booted.editor.save();
    const view = viewTable(saved);
    const byText = (text: string): OutputBlockData | undefined =>
      saved?.blocks.find(block => (block.data as { text?: unknown }).text === text);

    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[0][0].texts).toEqual(['paragraph:H0']);
    expect(view?.grid[1][1].texts).toEqual(['paragraph:LA', 'paragraph:LB', 'list:P1', 'list:P2']);
    expect(byText('N1')?.parent).toBe(byText('P1')?.id);
  });

  it('keeps a paste into a middle cell in that cell', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await pasteAtEnd(booted, 'm', { plain: 'P1\nP2', html: GDOCS_LIST });
    await readOnlyRoundTrip(booted);

    const view = viewTable(await booted.editor.save());

    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[0][0].texts).toEqual(['paragraph:H0']);
    expect(view?.grid[1][0].texts).toEqual(['paragraph:M', 'list:P1', 'list:P2']);
  });
});
