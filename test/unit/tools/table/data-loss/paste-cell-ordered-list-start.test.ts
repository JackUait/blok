import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { parseCellContentToBlocks } from '../../../../../src/tools/table/table-cell-paste';

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

const pasteHtmlInto = async (booted: Booted, id: string, html: string): Promise<void> => {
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
      getData: (type: string): string => (type === 'text/html' ? html : ''),
    },
  });
  editable.dispatchEvent(event);
  await settle();
  await new Promise(resolve => setTimeout(resolve, 60));
  await settle();
};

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

const firstCellItemStart = (saved: OutputData): unknown => {
  const table = saved.blocks.find(block => block.type === 'table');
  const id = (table?.data.content as Array<Array<{ blocks: string[] }>>)[0][0].blocks[0];

  return saved.blocks.find(block => block.id === id)?.data.start;
};

describe('an ordered list with a start number inside a table cell', { timeout: 120_000 }, () => {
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

  it('parses the data-list-start stamp the paste pre-pass writes', () => {
    const inserts = parseCellContentToBlocks('<ol><li data-list-start="5">five</li><li>six</li></ol>');

    expect(inserts.map(insert => (insert.tool === 'list' ? insert.data.start : 'not a list'))).toEqual([5, undefined]);
  });

  it('keeps counting from 3 after a pasted table, through every round trip', async () => {
    booted = await boot({ blocks: [p('p', ''), p('after', 'After')] }, { dataModel: 'hierarchical' });
    await pasteHtmlInto(
      booted,
      'p',
      '<table><tr><td><ol start="3"><li>three</li><li>four</li></ol></td><td>x</td></tr><tr><td>y</td><td>z</td></tr></table>'
    );

    const saves = await roundTripSaves(booted);

    expect(saves.map(firstCellItemStart)).toEqual(saves.map(() => 3));
  });
});
