/** A table whose document is in a signal of the host, with the real core. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';
import { htmlOf } from '../../../test/unit/helpers/saved-as-html';
import { BlokEditor } from '../src/BlokEditor';
import { solid } from '../src/solid-runtime';
import type { BlokEditorHandle } from '../src/types';
import { el } from './fixtures/element';
import { cleanup, renderView } from './fixtures/harness';
import { readyEditor } from './fixtures/real-editor';

vi.setConfig({ testTimeout: 60_000 });

const SOON = { timeout: 15_000 };
const tools = { paragraph: Paragraph, table: Table };

const makeDoc = (texts: string[][], tableId = 'tbl'): OutputData => {
  const ids = texts.map((row, r) => row.map((_, c) => `${tableId}-c${r}-${c}`));

  return {
    blocks: [
      { id: tableId, type: 'table', data: { withHeadings: true, content: ids.map((row) => row.map((id) => ({ blocks: [id] }))) } },
      ...texts.flatMap((row, r) => row.map((text, c) => ({ id: ids[r][c], type: 'paragraph', data: { text }, parent: tableId }))),
    ],
  };
};

const gridOf = (root: Element): string[][] => {
  const rows: string[][] = [];

  root.querySelectorAll('[data-blok-table-cell]').forEach((cell) => {
    const r = Number(cell.getAttribute('data-blok-table-cell-row'));

    rows[r] = [...(rows[r] ?? []), (cell.textContent ?? '').trim()];
  });

  return rows;
};

const cellText = (doc: OutputData, id: string): unknown =>
  htmlOf((doc.blocks.find((block) => block.id === id)?.data as { text?: unknown } | undefined)?.text, { allowHtml: true });

const typeInto = (root: Element, id: string, text: string): void => {
  const editable = root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

  if (editable === null) {
    throw new Error(`no editable for ${id}`);
  }
  editable.textContent = text;
  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text.slice(-1) }));
};

const start = async () => {
  const saves: OutputData[] = [];
  const doc = solid.cell(makeDoc([['H1', 'H2'], ['a', 'b']]));
  const shown = solid.cell(true);
  const box: { handle: BlokEditorHandle | null } = { handle: null };
  const { target } = renderView(() =>
    el('main', {}, () => () =>
      shown.get()
        ? solid.component(BlokEditor, {
            tools,
            get data() {
              return doc.get();
            },
            ref: (handle: BlokEditorHandle) => {
              box.handle = handle;
            },
            onSave: (saved: OutputData) => {
              saves.push(saved);
              doc.set(saved);
            },
          })
        : null
    )
  );

  await readyEditor(box.handle);
  await vi.waitFor(() => expect(gridOf(target)).toEqual([['H1', 'H2'], ['a', 'b']]), SOON);

  return { target, saves, doc, shown, read: () => solid.untrack(() => doc.get()) };
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('a table in a document the host owns', () => {
  it('starts with every cell in place and saves nothing that lost one', async () => {
    const { target, saves } = await start();

    await new Promise((resolve) => setTimeout(resolve, 900));

    expect(gridOf(target)).toEqual([['H1', 'H2'], ['a', 'b']]);
    expect(saves.map((save) => cellText(save, 'tbl-c1-1')).filter((text) => text !== 'b')).toEqual([]);
  });

  it('keeps two cell edits in a row', async () => {
    const { target, read } = await start();

    typeInto(target, 'tbl-c0-0', 'first');
    await vi.waitFor(() => expect(cellText(read(), 'tbl-c0-0')).toBe('first'), SOON);
    typeInto(target, 'tbl-c1-1', 'second');
    await vi.waitFor(() => expect(cellText(read(), 'tbl-c1-1')).toBe('second'), SOON);

    expect(cellText(read(), 'tbl-c0-0')).toBe('first');
    expect(gridOf(target)).toEqual([['first', 'H2'], ['a', 'second']]);
  });

  it('draws every cell of another table', async () => {
    const { target, doc } = await start();
    const other = [['X1', 'X2'], ['x', 'y'], ['p', 'q']];

    doc.set(makeDoc(other, 't2'));
    solid.settle();

    await vi.waitFor(() => expect(gridOf(target)).toEqual(other), SOON);
  });

  it('keeps a cell edit made right before the unmount', async () => {
    const { target, read, shown } = await start();

    typeInto(target, 'tbl-c1-1', 'last words');
    await new Promise((resolve) => setTimeout(resolve, 50));
    shown.set(false);
    solid.settle();

    await vi.waitFor(() => expect(cellText(read(), 'tbl-c1-1')).toBe('last words'), SOON);
    expect(target.querySelector('[data-blok-interface="blok"]')).toBeNull();
  });
});
