/**
 * Cell text that looks like a tag (`<div>`, typed as text) must survive a
 * copy of table cells and a paste back into Blok, on every paste path.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Table } from '../../../../../src/tools/table/index';
import { buildClipboardHtml, parseClipboardHtml } from '../../../../../src/tools/table/table-cell-clipboard';
import type { TableConfig, TableData } from '../../../../../src/tools/table/types';
import type { BlockToolConstructorOptions, OutputData } from '../../../../../types';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { allTexts, boot, reflectContentEditable, type Booted } from './roundtrip-harness';

const tables = new Map<string, Table>();

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    tables.set(options.block?.id ?? '', this);
  }
}

interface Range { minRow: number; maxRow: number; minCol: number; maxCol: number }

interface CellSelectionHandle {
  selectRange: (range: Range) => void;
}

const copyCells = (tableId: string, range: Range): Record<string, string> => {
  const selection = (tables.get(tableId) as unknown as { subsystems: { cellSelectionSubsystem: CellSelectionHandle } })
    .subsystems.cellSelectionSubsystem;

  selection.selectRange(range);
  const store: Record<string, string> = {};
  const event = new Event('copy', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: {
      setData: (type: string, value: string) => {
        store[type] = value;
      },
    },
  });
  document.dispatchEvent(event);

  return store;
};

const pasteInto = async (booted: Booted, blockId: string, data: Record<string, string>): Promise<void> => {
  await loadPasteEngine();
  const target = booted.holder.querySelector<HTMLElement>(`[data-blok-id="${blockId}"] [contenteditable="true"]`);

  if (target === null) {
    throw new Error(`no editable ${blockId}`);
  }
  target.focus();
  // Set the caret like a click does, or there is no current block.
  (booted.editor as unknown as { caret: { setToBlock: (id: string, pos: string) => void } }).caret.setToBlock(blockId, 'end');
  const range = document.createRange();

  range.selectNodeContents(target);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => data[type] ?? '', types: Object.keys(data) },
  });
  target.dispatchEvent(event);
  await new Promise(resolve => setTimeout(resolve, 50));
};

const doc = (text: string, extra: OutputData['blocks']): OutputData => ({
  blocks: [
    { id: 'src', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] } },
    { id: 'a', type: 'paragraph', data: { text }, parent: 'src' },
    { id: 'b', type: 'paragraph', data: { text: 'B' }, parent: 'src' },
    ...extra,
  ],
});

const dstTable: OutputData['blocks'] = [
  { id: 'dst', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['d0'] }, { blocks: ['d1'] }]] } },
  { id: 'd0', type: 'paragraph', data: { text: '' }, parent: 'dst' },
  { id: 'd1', type: 'paragraph', data: { text: '' }, parent: 'dst' },
];

const free: OutputData['blocks'] = [{ id: 'free', type: 'paragraph', data: { text: '' } }];

const textsWith = async (booted: Booted, needle: string): Promise<string[]> =>
  allTexts(await booted.editor.save()).filter(t => t.includes(needle) && t !== 'paragraph:B');

describe('copied cells keep text that looks like a tag', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    tables.clear();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('build then parse gives back the exact text', () => {
    const text = 'Use &lt;div&gt; here &amp;lt; it\'s';
    const html = buildClipboardHtml({
      rows: 1,
      cols: 1,
      cells: [[{ blocks: [{ tool: 'paragraph', data: { text } }] }]],
    });

    expect(parseClipboardHtml(html)?.cells[0][0].blocks[0].data).toStrictEqual({ text });
  });

  it('pasted outside a table', async () => {
    booted = await boot(doc('Use &lt;div&gt; here', free), { tools: { table: TrackedTable } });
    await pasteInto(booted, 'free', copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 }));

    expect(await textsWith(booted, 'Use')).toStrictEqual([
      'paragraph:Use &lt;div&gt; here',
      'paragraph:Use &lt;div&gt; here',
    ]);
  });

  it('pasted into the cells of another table', async () => {
    booted = await boot(doc('Use &lt;div&gt; here', dstTable), { tools: { table: TrackedTable } });
    await pasteInto(booted, 'd0', copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 }));

    expect(await textsWith(booted, 'Use')).toStrictEqual([
      'paragraph:Use &lt;div&gt; here',
      'paragraph:Use &lt;div&gt; here',
    ]);
  });

  it('one copied cell pasted into one cell', async () => {
    booted = await boot(doc('Use &lt;div&gt; here', dstTable), { tools: { table: TrackedTable } });
    await pasteInto(booted, 'd0', copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 }));

    expect(await textsWith(booted, 'Use')).toStrictEqual([
      'paragraph:Use &lt;div&gt; here',
      'paragraph:Use &lt;div&gt; here',
    ]);
  });

  it('typed tags do not turn into formatting', async () => {
    booted = await boot(doc('&lt;b&gt;x&lt;/b&gt;', free), { tools: { table: TrackedTable } });
    await pasteInto(booted, 'free', copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 }));

    expect(await textsWith(booted, 'x')).toStrictEqual([
      'paragraph:&lt;b&gt;x&lt;/b&gt;',
      'paragraph:&lt;b&gt;x&lt;/b&gt;',
    ]);
  });

  it('a typed entity stays as typed', async () => {
    booted = await boot(doc('a &amp;lt; b', free), { tools: { table: TrackedTable } });
    await pasteInto(booted, 'free', copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 }));

    expect(await textsWith(booted, 'a &')).toStrictEqual([
      'paragraph:a &amp;lt; b',
      'paragraph:a &amp;lt; b',
    ]);
  });
});
