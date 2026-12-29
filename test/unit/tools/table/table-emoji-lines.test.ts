/**
 * In the reference, a table line holding an emoji is 0.5px taller at its bottom (the
 * emoji's own box). Blok marks the cell block's content wrapper and tables.css adds it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableEmojiLines } from '../../../../src/tools/table/table-emoji-lines';

const ATTR = 'data-blok-table-emoji-line';

const buildGrid = (texts: string[]): { grid: HTMLTableElement; editables: HTMLElement[]; wrappers: HTMLElement[] } => {
  const grid = document.createElement('table');
  const row = grid.insertRow();
  const editables: HTMLElement[] = [];
  const wrappers: HTMLElement[] = [];

  for (const text of texts) {
    const cell = row.insertCell();
    const blocks = document.createElement('div');
    const holder = document.createElement('div');
    const content = document.createElement('div');
    const editable = document.createElement('div');

    cell.setAttribute('data-blok-table-cell', '');
    blocks.setAttribute('data-blok-table-cell-blocks', '');
    holder.setAttribute('data-blok-element', '');
    content.setAttribute('data-blok-element-content', '');
    editable.contentEditable = 'true';
    editable.textContent = text;
    content.append(editable);
    holder.append(content);
    blocks.append(holder);
    cell.append(blocks);
    editables.push(editable);
    wrappers.push(content);
  }
  document.body.append(grid);

  return { grid, editables, wrappers };
};

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe('TableEmojiLines', () => {
  let lines: TableEmojiLines | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    lines?.destroy();
    lines = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('marks the content wrapper of a cell block whose text shows an emoji', () => {
    const { grid, wrappers } = buildGrid(['✅Complete', 'Heading row', '© 2026']);

    lines = new TableEmojiLines(grid);

    expect(wrappers.map(w => w.hasAttribute(ATTR))).toEqual([true, false, false]);
  });

  it('follows edits: typing an emoji marks the block, deleting it clears the mark', async () => {
    const { grid, editables, wrappers } = buildGrid(['Heading row']);

    lines = new TableEmojiLines(grid);
    editables[0].textContent = 'Done 🎉';
    await flush();
    expect(wrappers[0].hasAttribute(ATTR)).toBe(true);

    editables[0].textContent = 'Done';
    await flush();
    expect(wrappers[0].hasAttribute(ATTR)).toBe(false);
  });

  it('reads only the edited cell again', async () => {
    const { grid, editables } = buildGrid(['one', 'two', 'three']);

    lines = new TableEmojiLines(grid);

    const toggle = vi.spyOn(Element.prototype, 'toggleAttribute');

    editables[1].textContent = 'two more';
    await flush();

    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('marks a cell added later and an emoji typed in a nested table', async () => {
    const { grid, editables, wrappers } = buildGrid(['one']);
    const added = buildGrid(['✅']);
    const nested = buildGrid(['two']);

    lines = new TableEmojiLines(grid);
    grid.rows[0].append(added.grid.rows[0].cells[0]);
    editables[0].append(nested.grid);
    nested.editables[0].textContent = '✅';
    await flush();

    expect(added.wrappers[0].hasAttribute(ATTR)).toBe(true);
    expect(wrappers[0].hasAttribute(ATTR)).toBe(true);
    expect(nested.wrappers[0].hasAttribute(ATTR)).toBe(false);
  });

  it('stops watching once destroyed', async () => {
    const { grid, editables, wrappers } = buildGrid(['x']);

    lines = new TableEmojiLines(grid);
    lines.destroy();
    editables[0].textContent = '✅';
    await flush();

    expect(wrappers[0].hasAttribute(ATTR)).toBe(false);
  });
});
