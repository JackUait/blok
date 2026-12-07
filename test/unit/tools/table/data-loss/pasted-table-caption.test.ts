import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { allTexts, boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

/** Paste like a user: click (caret) at the end of the block, then Cmd+V. */
const pasteInto = async (booted: Booted, id: string, payload: { plain: string; html: string }): Promise<void> => {
  await loadPasteEngine();
  const editable = booted.holder.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (!(editable instanceof HTMLElement)) {
    throw new Error(`no editable in ${id}`);
  }
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'end');
  editable.focus();
  const range = document.createRange();

  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: {
      types: ['text/html', 'text/plain'],
      files: [],
      items: [],
      getData: (type: string): string => {
        if (type === 'text/plain') {
          return payload.plain;
        }

        return type === 'text/html' ? payload.html : '';
      },
    },
  });
  editable.dispatchEvent(event);
  await settle();
  await new Promise(resolve => setTimeout(resolve, 60));
  await settle();
};

/** save -> read-only on/off -> save -> render(saved) -> save -> fresh boot (attached, detached) -> save. */
const roundTripSaves = async (booted: Booted): Promise<OutputData[]> => {
  const saves: OutputData[] = [];
  const push = (saved: OutputData | undefined): OutputData => {
    if (saved === undefined) {
      throw new Error('save returned nothing');
    }
    saves.push(saved);

    return saved;
  };

  push(await booted.editor.save());
  await booted.editor.readOnly.toggle(true);
  await settle();
  await booted.editor.readOnly.toggle(false);
  await settle();
  const afterReadOnly = push(await booted.editor.save());

  await booted.editor.blocks.render(afterReadOnly);
  await settle();
  const afterRender = push(await booted.editor.save());

  for (const detached of [false, true]) {
    const fresh = await boot(afterRender, { dataModel: 'hierarchical', detached });

    push(await fresh.editor.save());
    expect(fresh.onError).not.toHaveBeenCalled();
    fresh.editor.destroy();
    fresh.holder.remove();
  }

  return saves;
};

const p = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const tableDoc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] },
      content: ['a', 'b', 'c', 'd'],
    },
    p('a', 'A', 't'),
    p('b', 'B', 't'),
    p('c', 'C', 't'),
    p('d', 'D', 't'),
    p('after', 'After'),
  ],
});

// A captioned table, as a Wikipedia "wikitable" copies.
const CAPTIONED = '<table class="wikitable"><caption>City populations</caption><tbody>'
  + '<tr><th>City</th><th>Pop</th></tr><tr><td>A</td><td>1</td></tr></tbody></table>';
const PLAIN = 'City populations\nCity\tPop\nA\t1';

/** The caption is a root block, not a cell line. */
const captionAtRoot = (saved: OutputData): boolean =>
  allTexts({ blocks: saved.blocks.filter(block => block.parent === undefined && block.type === 'paragraph') }).includes('paragraph:City populations');

describe('a pasted table keeps its caption', { timeout: 120_000 }, () => {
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

  it('as a new table: the caption is a paragraph before the table', async () => {
    booted = await boot({ blocks: [p('p', ''), p('after', 'After')] }, { dataModel: 'hierarchical' });
    await pasteInto(booted, 'p', { plain: PLAIN, html: CAPTIONED });

    const saves = await roundTripSaves(booted);

    expect(saves.map(captionAtRoot)).toEqual(saves.map(() => true));
    expect(saves[0].blocks.filter(block => block.parent === undefined).map(block => block.type))
      .toEqual(['paragraph', 'table', 'paragraph']);
    expect(viewTable(saves[0])?.grid.flat().flatMap(cell => cell.texts))
      .toEqual(['paragraph:City', 'paragraph:Pop', 'paragraph:A', 'paragraph:1']);
    expect(booted.onError).not.toHaveBeenCalled();
  });

  it('into a cell of an existing table: the caption stays in the document, outside the grid', async () => {
    booted = await boot(tableDoc(), { dataModel: 'hierarchical' });
    await pasteInto(booted, 'a', { plain: PLAIN, html: CAPTIONED });

    const saves = await roundTripSaves(booted);

    expect(saves.map(captionAtRoot)).toEqual(saves.map(() => true));
    expect(saves.every(saved => allTexts(saved).filter(text => text.includes('City populations')).length === 1)).toBe(true);
    expect(booted.onError).not.toHaveBeenCalled();
  });
});
