import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { DatabaseFileDrop } from '../../../../src/tools/database/database-file-drop';
import type { FileDropOptions } from '../../../../src/tools/database/database-file-drop';

const box = (el: Element, x: number, y: number, width: number, height: number): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x, y, width, height }));
};

const html = (markup: string): HTMLElement => {
  const container = document.createElement('div');

  container.innerHTML = markup;
  document.body.appendChild(container);

  return container;
};

/** A drag event carrying one file. jsdom has no DataTransfer, so a stand-in with its shape. */
const fileEvent = (type: string, target: Element, clientY: number, file = new File(['x'], 'landscape.jpg', { type: 'image/jpeg' })): DragEvent => {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  const dataTransfer = { types: ['Files'], files: [file], dropEffect: 'none' };

  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  Object.defineProperty(event, 'clientY', { value: clientY });
  Object.defineProperty(event, 'clientX', { value: 100 });
  target.dispatchEvent(event);

  return event;
};

const TABLE = `
  <div data-blok-database-table-grid>
    <div data-blok-database-table-header></div>
    <div data-blok-database-table-row data-row-id="r1"><div role="gridcell" data-property-id="p-title"></div><div role="gridcell" data-property-id="p-files"></div></div>
    <div data-blok-database-table-row data-row-id="r2"><div role="gridcell" data-property-id="p-title"></div><div role="gridcell" data-property-id="p-files"></div></div>
  </div>`;

const setup = (markup: string, overrides: Partial<FileDropOptions> = {}): { container: HTMLElement; options: FileDropOptions; drop: DatabaseFileDrop } => {
  const container = html(markup);
  const options: FileDropOptions = {
    container,
    filesCell: (propertyId) => propertyId === 'p-files',
    onRow: vi.fn(),
    onCell: vi.fn(),
    ...overrides,
  };

  return { container, options, drop: new DatabaseFileDrop(options) };
};

const line = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-drop-line]');

// r6-notion-b items 20 and 21: a file dragged over a database view.
describe('database file drop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('over a row\'s upper half: the row line sits on its top edge, and the drop makes a row before it', () => {
    const { container, options } = setup(TABLE);
    const row = container.querySelector('[data-row-id="r2"]');
    const cell = row?.querySelector('[data-property-id="p-title"]');

    if (row === null || row === undefined || cell === null || cell === undefined) throw new Error('no row');
    box(row, 0, 140, 600, 40);
    const over = fileEvent('dragover', cell, 150);

    expect(over.defaultPrevented).toBe(true);
    // Core's page line stands down over the view.
    expect(container.getAttribute('data-blok-drop-cue')).toBe('plate');
    expect(line()?.style.top).toBe('138px');
    // r11-audit-blocks file-drop-on-database: Notion's row line starts 8px left of the grid and ends with it.
    expect(line()?.style.left).toBe('-8px');
    expect(line()?.style.width).toBe('608px');

    const dropped = fileEvent('drop', cell, 150);

    expect(dropped.defaultPrevented).toBe(true);
    expect(options.onRow).toHaveBeenCalledWith([expect.any(File)], { groupKey: null, anchorRowId: 'r2', side: 'before' });
    expect(options.onCell).not.toHaveBeenCalled();
    expect(container.hasAttribute('data-blok-drop-cue')).toBe(false);
  });

  it('over a row\'s lower half: the line on its bottom edge, the new row after it, in its group', () => {
    const { container, options } = setup(`<div data-blok-database-table-group data-group-key="done">${TABLE}</div>`);
    const row = container.querySelector('[data-row-id="r1"]');
    const cell = row?.querySelector('[data-property-id="p-title"]');

    if (row === null || row === undefined || cell === null || cell === undefined) throw new Error('no row');
    box(row, 0, 100, 600, 40);
    fileEvent('dragover', cell, 135);
    expect(line()?.style.top).toBe('138px');
    fileEvent('drop', cell, 135);

    expect(options.onRow).toHaveBeenCalledWith([expect.any(File)], { groupKey: 'done', anchorRowId: 'r1', side: 'after' });
  });

  it('over a Files cell: a plate on the cell, no line, and the drop adds the file to that cell', () => {
    const { container, options } = setup(TABLE);
    const cell = container.querySelector('[data-row-id="r1"] [data-property-id="p-files"]');

    if (cell === null) throw new Error('no cell');
    fileEvent('dragover', cell, 120);

    expect(cell.hasAttribute('data-blok-database-file-drop-plate')).toBe(true);
    expect(line()).toBeNull();

    fileEvent('drop', cell, 120);
    expect(options.onCell).toHaveBeenCalledWith('r1', 'p-files', [expect.any(File)]);
    expect(options.onRow).not.toHaveBeenCalled();
    expect(cell.hasAttribute('data-blok-database-file-drop-plate')).toBe(false);
  });

  it('an empty table: the line under the header, and the drop makes the first row', () => {
    const { container, options } = setup('<div data-blok-database-table-scroller><div data-blok-database-table-grid><div data-blok-database-table-header></div><div data-blok-database-table-blank-row></div></div></div>');
    const scroller = container.querySelector('[data-blok-database-table-scroller]');
    const header = container.querySelector('[data-blok-database-table-header]');
    const blank = container.querySelector('[data-blok-database-table-blank-row]');

    if (scroller === null || header === null || blank === null) throw new Error('no header');
    box(scroller, -142, 100, 854, 159);
    box(header, 0, 100, 1344, 36);
    box(blank, 0, 136, 1344, 37);
    fileEvent('dragover', blank, 170);
    expect(line()?.style.top).toBe('134px');
    // r9-audit-media file-drop-on-database: the empty grid runs past the scroller, and the line stops where it is cut, as Notion's.
    // r11-audit-blocks: it starts 8px left of the grid, as Notion's.
    expect(line()?.style.left).toBe('-8px');
    expect(line()?.style.width).toBe('720px');
    fileEvent('drop', blank, 170);

    expect(options.onRow).toHaveBeenCalledWith([expect.any(File)], { groupKey: null, anchorRowId: null, side: 'after' });
  });

  // The row gutter sits on the inline-start side, so in RTL the 8px lead runs out of the grid's right edge.
  it('RTL: the row line extends on the right, where the gutter is', () => {
    const { container } = setup(`<div style="direction: rtl">${TABLE}</div>`);
    const row = container.querySelector('[data-row-id="r2"]');
    const cell = row?.querySelector('[data-property-id="p-title"]');

    if (row === null || row === undefined || cell === null || cell === undefined) throw new Error('no row');
    box(row, 331, 140, 700, 40);
    fileEvent('dragover', cell, 150);

    expect(line()?.style.left).toBe('331px');
    expect(line()?.style.width).toBe('708px');
  });

  it('RTL: an empty table\'s line extends on the right too, and stops where the scroller cuts it', () => {
    const { container } = setup('<div style="direction: rtl"><div data-blok-database-table-scroller><div data-blok-database-table-grid><div data-blok-database-table-header></div><div data-blok-database-table-blank-row></div></div></div></div>');
    const scroller = container.querySelector('[data-blok-database-table-scroller]');
    const header = container.querySelector('[data-blok-database-table-header]');
    const blank = container.querySelector('[data-blok-database-table-blank-row]');

    if (scroller === null || header === null || blank === null) throw new Error('no header');
    box(scroller, 300, 100, 854, 159);
    box(header, 331, 100, 700, 36);
    box(blank, 331, 136, 700, 37);
    fileEvent('dragover', blank, 170);

    expect(line()?.style.left).toBe('331px');
    expect(line()?.style.width).toBe('708px');
  });

  it('a board card: the card line, and the drop makes a card in that column', () => {
    const { container, options } = setup(`
      <div data-blok-database-column data-option-id="o-done">
        <div data-blok-database-card data-row-id="r4"></div>
        <button data-blok-database-add-card></button>
      </div>`);
    const card = container.querySelector('[data-blok-database-card]');
    const add = container.querySelector('[data-blok-database-add-card]');

    if (card === null || add === null) throw new Error('no card');
    box(card, 10, 100, 260, 40);
    fileEvent('dragover', card, 110);
    expect(line()?.style.left).toBe('10px');
    expect(line()?.style.width).toBe('260px');
    fileEvent('drop', card, 110);
    expect(options.onRow).toHaveBeenLastCalledWith([expect.any(File)], { groupKey: 'o-done', anchorRowId: 'r4', side: 'before' });

    // Over the column's "+ New page": after its last card.
    fileEvent('dragover', add, 160);
    fileEvent('drop', add, 160);
    expect(options.onRow).toHaveBeenLastCalledWith([expect.any(File)], { groupKey: 'o-done', anchorRowId: 'r4', side: 'after' });
  });

  it('outside any row or column it stands down, so the page line takes the drop', () => {
    const { container, options } = setup('<div data-blok-database-board-empty-space></div>');
    const space = container.firstElementChild;

    if (space === null) throw new Error('no space');
    const over = fileEvent('dragover', space, 100);

    expect(over.defaultPrevented).toBe(false);
    expect(container.hasAttribute('data-blok-drop-cue')).toBe(false);
    const dropped = fileEvent('drop', space, 100);

    expect(dropped.defaultPrevented).toBe(false);
    expect(options.onRow).not.toHaveBeenCalled();
  });

  it('a drag of no files (text, a block) is not its business', () => {
    const { container, options } = setup(TABLE);
    const cell = container.querySelector('[data-property-id="p-title"]');

    if (cell === null) throw new Error('no cell');
    const event = new Event('dragover', { bubbles: true, cancelable: true });

    Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/plain'], files: [] } });
    cell.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(options.onRow).not.toHaveBeenCalled();
  });
});
