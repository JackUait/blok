import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, saveOrThrow, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { convertHtml } from '../../../../../src/cli/commands/convert-html/index';
import { convertGdocs } from '../../../../../src/cli/commands/convert-gdocs/index';
import { Image } from '../../../../../src/tools';

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

interface SpanCell {
  colspan?: number;
  rowspan?: number;
  mergedInto?: number[];
}

const TOOLS = { image: Image };

const pasteHtml = async (booted: Booted, id: string, html: string): Promise<void> => {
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

const p = (id: string, text: string): OutputBlockData => ({ id, type: 'paragraph', data: { text } });

/** Every slot a span covers must point back at that span's origin. */
const spanClashes = (content: SpanCell[][]): string[] =>
  content.flatMap((row, r) => row.flatMap((cell, c) =>
    Array.from({ length: cell.rowspan ?? 1 }, (_, dr) =>
      Array.from({ length: cell.colspan ?? 1 }, (__, dc) => [r + dr, c + dc]))
      .flat()
      .filter(([rr, cc]) => rr !== r || cc !== c)
      .filter(([rr, cc]) => JSON.stringify(content[rr]?.[cc]?.mergedInto) !== JSON.stringify([r, c]))
      .map(([rr, cc]) => `${r},${c} spans ${rr},${cc}`)));

describe('pasted html table with overlapping spans', { timeout: 120_000 }, () => {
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

  it('leaves no cell without a block', async () => {
    booted = await boot({ blocks: [p('p', ''), p('after', 'After')] }, { dataModel: 'hierarchical', tools: TOOLS });
    await pasteHtml(
      booted,
      'p',
      '<table><tr><td>a</td><td rowspan="2">R</td><td>b</td></tr><tr><td colspan="3">W</td></tr></table>'
    );

    const cell = booted.holder.querySelector('[data-blok-table-cell-row="1"][data-blok-table-cell-col="2"] [data-blok-table-cell-blocks]');
    const saved = await booted.editor.save();

    expect(cell?.querySelectorAll('[data-blok-id]').length).toBe(1);
    expect(viewTable(saved)?.grid[1][2]).toEqual({ texts: ['paragraph:'] });
    expect(spanClashes(viewTable(saved)?.grid ?? [])).toEqual([]);

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();
    const afterReadOnly = await saveOrThrow(booted.editor);

    await booted.editor.render(afterReadOnly);
    await settle();

    expect(viewTable(afterReadOnly)?.grid).toEqual(viewTable(saved)?.grid);
    expect(viewTable(await booted.editor.save())?.grid).toEqual(viewTable(saved)?.grid);
  });
});

const CONVERTERS = [
  ['--convert-html', (html: string): OutputData => JSON.parse(convertHtml(html)) as OutputData],
  ['--convert-gdocs', (html: string): OutputData => JSON.parse(convertGdocs(`<html><body>${html}</body></html>`)) as OutputData],
] as const;

describe.each(CONVERTERS)('CLI %s with overlapping spans', (_name, convert) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never makes one cell span a slot another merge covers', () => {
    const out = convert('<table><tr><td>a</td><td rowspan="2">b</td></tr><tr><td colspan="2">c</td></tr></table>');
    const content = out.blocks.find(b => b.type === 'table')?.data.content as SpanCell[][];

    expect(spanClashes(content)).toEqual([]);
  });
});
