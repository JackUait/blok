import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { parseGenericHtmlTable } from '../../../../../src/tools/table/table-cell-clipboard';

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

const p = (id: string, text: string): OutputBlockData => ({ id, type: 'paragraph', data: { text } });

describe('a pasted colspan wider than the table', { timeout: 120_000 }, () => {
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

  it('a "full width" colspan="100" title row spans the 2 real columns, not 100', async () => {
    booted = await boot({ blocks: [p('p', ''), p('after', 'After')] }, { dataModel: 'hierarchical' });
    await pasteInto(booted, 'p', {
      plain: 'Title\na\tb',
      html: '<table><tr><td colspan="100">Title</td></tr><tr><td>a</td><td>b</td></tr></table>',
    });

    const saves = await roundTripSaves(booted);

    for (const saved of saves) {
      expect(viewTable(saved)?.grid).toEqual([
        [{ texts: ['paragraph:Title'], colspan: 2 }, { texts: [], mergedInto: [0, 0] }],
        [{ texts: ['paragraph:a'] }, { texts: ['paragraph:b'] }],
      ]);
    }
    expect(booted.onError).not.toHaveBeenCalled();
  });
});

describe('a pasted colspan wider than the table, into an existing table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the payload as wide as the columns its cells start in', () => {
    const payload = parseGenericHtmlTable(
      '<table><tr><td colspan="100">Title</td></tr><tr><td>a</td><td>b</td></tr></table>'
    );

    expect(payload?.cols).toBe(2);
    expect(payload?.cells.map(row => row.length)).toEqual([2, 2]);
    expect(payload?.cells[0][0].colspan).toBe(2);
    expect(payload?.cells[0][1].covered).toBe(true);
  });
});
