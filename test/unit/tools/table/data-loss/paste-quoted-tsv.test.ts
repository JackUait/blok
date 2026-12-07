import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { allTexts, boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { Image } from '../../../../../src/tools';

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

const TOOLS = { image: Image };

/** Paste plain text like a user: click (caret) at the end of the block, then Cmd+V. */
const pastePlain = async (booted: Booted, id: string, plain: string): Promise<void> => {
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
      types: ['text/plain'],
      files: [],
      items: [],
      getData: (type: string): string => (type === 'text/plain' ? plain : ''),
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
    const fresh = await boot(afterRender, { dataModel: 'hierarchical', detached, tools: TOOLS });

    push(await fresh.editor.save());
    expect(fresh.onError).not.toHaveBeenCalled();
    fresh.editor.destroy();
    fresh.holder.remove();
  }

  return saves;
};

const p = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const emptyDoc = (): OutputData => ({ blocks: [p('p', ''), p('after', 'After')] });

/** A 2x2 table; the caret goes in cell (0,0), block `a`. */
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

describe('quoted tab-separated plain text pastes as cells', { timeout: 120_000 }, () => {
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

  // Cell (0,1) holds two lines, so it is quoted, as Blok's own database copy writes it.
  const QUOTED_TSV = 'a\t"line1\nline2"\nc\td';

  it('into a cell: the quoted two-line value stays in one cell, with no stray quotes', async () => {
    booted = await boot(tableDoc(), { dataModel: 'hierarchical', tools: TOOLS });
    await pastePlain(booted, 'a', QUOTED_TSV);

    const saves = await roundTripSaves(booted);
    const views = saves.map(saved => viewTable(saved));

    expect(views.map(view => view?.grid.length)).toEqual(saves.map(() => 2));
    expect(views.map(view => view?.grid[0][1].texts)).toEqual(saves.map(() => ['paragraph:line1', 'paragraph:line2']));
    expect(views.map(view => view?.grid[1][0].texts)).toEqual(saves.map(() => ['paragraph:c']));
    expect(saves.flatMap(saved => allTexts(saved)).filter(text => text.includes('"'))).toEqual([]);
  });

  it('as a new block: the same grid becomes a table, like unquoted TSV does', async () => {
    booted = await boot(emptyDoc(), { dataModel: 'hierarchical', tools: TOOLS });
    await pastePlain(booted, 'p', QUOTED_TSV);

    const saves = await roundTripSaves(booted);
    const views = saves.map(saved => viewTable(saved));

    expect(views.map(view => view?.grid.length)).toEqual(saves.map(() => 2));
    expect(views.map(view => view?.grid[0][1].texts)).toEqual(saves.map(() => ['paragraph:line1', 'paragraph:line2']));
    expect(saves.flatMap(saved => allTexts(saved)).filter(text => text.includes('"'))).toEqual([]);
  });

  it('a quote that does not wrap a whole field stays as text', async () => {
    booted = await boot(emptyDoc(), { dataModel: 'hierarchical', tools: TOOLS });
    await pastePlain(booted, 'p', 'say "hi"\t"x" y\nc\td');

    const view = viewTable(await booted.editor.save());

    expect(view?.grid.map(row => row.map(cell => cell.texts))).toEqual([
      [['paragraph:say "hi"'], ['paragraph:"x" y']],
      [['paragraph:c'], ['paragraph:d']],
    ]);
  });
});
