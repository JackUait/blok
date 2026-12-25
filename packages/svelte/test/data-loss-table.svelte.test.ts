import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';
import { htmlOf } from '../../../test/unit/helpers/saved-as-html';
import { BindHost } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';

/** A table through `bind:data`, with the real core. */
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

const cellText = (doc: OutputData | undefined, id: string): unknown =>
  htmlOf((doc?.blocks.find((block) => block.id === id)?.data as { text?: unknown } | undefined)?.text);

const typeInto = (root: Element, id: string, text: string): void => {
  const editable = root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

  if (editable === null) {
    throw new Error(`no editable for ${id}`);
  }
  editable.textContent = text;
  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text.slice(-1) }));
};

const small = (): OutputData => makeDoc([['H1', 'H2'], ['a', 'b']]);

const start = async () => {
  const saves: OutputData[] = [];
  const view = renderComponent(BindHost, {
    tools,
    docs: { A: small(), B: small() },
    variant: 'one',
    onSave: (_id, data) => saves.push(data),
  });

  await vi.waitFor(() => expect(gridOf(view.target)).toEqual([['H1', 'H2'], ['a', 'b']]), { timeout: 10_000 });
  await vi.waitFor(() => expect(view.app.editor()?.instance()).not.toBeNull());

  return { view, saves };
};

describe('a table through bind:data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.restoreAllMocks();
  });

  it('starts with every cell in place and saves nothing that lost one', async () => {
    const { view, saves } = await start();

    await new Promise((resolve) => setTimeout(resolve, 900));

    expect(gridOf(view.target)).toEqual([['H1', 'H2'], ['a', 'b']]);
    expect(saves.map((save) => cellText(save, 'tbl-c1-1')).filter((text) => text !== 'b')).toEqual([]);
  }, 30_000);

  it('keeps two cell edits in a row', async () => {
    const { view } = await start();

    typeInto(view.target, 'tbl-c0-0', 'first');
    await vi.waitFor(() => expect(cellText(view.app.read().doc, 'tbl-c0-0')).toBe('first'), { timeout: 5_000 });
    typeInto(view.target, 'tbl-c1-1', 'second');
    await vi.waitFor(() => expect(cellText(view.app.read().doc, 'tbl-c1-1')).toBe('second'), { timeout: 5_000 });

    expect(cellText(view.app.read().doc, 'tbl-c0-0')).toBe('first');
    expect(gridOf(view.target)).toEqual([['first', 'H2'], ['a', 'second']]);
  }, 30_000);

  it('draws every cell of another table', async () => {
    const { view } = await start();
    const other = [['X1', 'X2'], ['x', 'y'], ['p', 'q']];

    view.app.setDoc(makeDoc(other, 't2'));
    flushSync();

    await vi.waitFor(() => expect(gridOf(view.target)).toEqual(other), { timeout: 5_000 });
  }, 30_000);

  it('keeps a cell edit made right before the unmount', async () => {
    const { view } = await start();

    typeInto(view.target, 'tbl-c1-1', 'last words');
    await new Promise((resolve) => setTimeout(resolve, 50));
    view.app.show(false);
    flushSync();

    await vi.waitFor(() => expect(cellText(view.app.read().doc, 'tbl-c1-1')).toBe('last words'), { timeout: 5_000 });
  }, 30_000);
});
