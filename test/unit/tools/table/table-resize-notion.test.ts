import { describe, it, expect, vi, afterEach } from 'vitest';
import { TableResize } from '../../../../src/tools/table/table-resize';

const createGrid = (colWidthsPx: number[]): HTMLTableElement => {
  const totalWidth = colWidthsPx.reduce((sum, w) => sum + w, 0);
  const container = document.createElement('div');

  Object.defineProperty(container, 'getBoundingClientRect', {
    value: () => ({ width: 1000, left: 0, right: 1000, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) }),
  });

  const table = document.createElement('table');
  const colgroup = document.createElement('colgroup');

  colWidthsPx.forEach((w) => {
    const col = document.createElement('col');

    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  });

  table.appendChild(colgroup);

  const tbody = document.createElement('tbody');
  const row = document.createElement('tr');

  row.setAttribute('data-blok-table-row', '');

  colWidthsPx.forEach(() => {
    const td = document.createElement('td');

    td.setAttribute('data-blok-table-cell', '');
    row.appendChild(td);
  });

  tbody.appendChild(row);
  table.appendChild(tbody);
  container.appendChild(table);
  document.body.appendChild(container);

  Object.defineProperty(table, 'getBoundingClientRect', {
    value: () => ({ width: totalWidth, left: 0, right: totalWidth, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) }),
  });

  return table;
};

describe('TableResize, Notion measurements', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('is a 3px strip that is all line', () => {
    const grid = createGrid([200, 200]);
    const resize = new TableResize(grid, [200, 200], vi.fn());
    const handle = grid.querySelector<HTMLElement>('[data-blok-table-resize]');

    expect(handle?.style.width).toBe('3px');
    expect(handle?.style.background).toContain('3px');

    resize.destroy();
  });

  it('fades the line in over 150ms after a 50ms wait', () => {
    const grid = createGrid([200, 200]);
    const resize = new TableResize(grid, [200, 200], vi.fn());
    const handle = grid.querySelector<HTMLElement>('[data-blok-table-resize]');

    expect(handle?.style.transition).toMatch(/^opacity 150ms( ease)? 50ms$/);

    resize.destroy();
  });

  it('lets a column shrink to 35px', () => {
    const grid = createGrid([200, 200]);
    const onChange = vi.fn();
    const resize = new TableResize(grid, [200, 200], onChange);
    const handle = grid.querySelector<HTMLElement>('[data-blok-table-resize]');

    handle?.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0 }));

    expect(onChange).toHaveBeenLastCalledWith([35, 200]);

    resize.destroy();
  });
});
