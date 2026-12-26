/**
 * Chrome paints a table row whose top sits on half a CSS pixel half a pixel low, and the
 * line above it too. TableRowSnap marks those rows (Chromium, even pixel ratio only) so
 * tables.css can paint them where the layout put them, as WebKit and Firefox do.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableRowSnap } from '../../../../src/tools/table/table-row-snap';

const ATTR = 'data-blok-table-row-half';

const buildGrid = (tops: number[]): { grid: HTMLTableElement; rows: HTMLTableRowElement[] } => {
  const grid = document.createElement('table');
  const rows = tops.map((top) => {
    const row = grid.insertRow();

    row.setAttribute('data-blok-table-row', '');
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 100, 35));

    return row;
  });

  document.body.append(grid);

  return { grid, rows };
};

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => resolve()));

describe('TableRowSnap', () => {
  let snap: TableRowSnap | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('devicePixelRatio', 2);
  });

  afterEach(() => {
    snap?.destroy();
    snap = null;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('marks the rows whose top sits on half a pixel in Chromium', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgentData: { brands: [] } });
    const { grid, rows } = buildGrid([10, 45, 80.5, 116]);

    snap = new TableRowSnap(grid);
    await frame();

    expect(rows.map(r => r.hasAttribute(ATTR))).toEqual([false, false, true, false]);
  });

  it('reads every row before it marks one', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgentData: { brands: [] } });
    const { grid, rows } = buildGrid([10.5, 45.5, 80.5]);
    const steps: string[] = [];

    rows.forEach((row, i) => {
      vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
        steps.push('read');

        return new DOMRect(0, 10.5 + i * 35, 100, 35);
      });
      vi.spyOn(row, 'toggleAttribute').mockImplementation(() => {
        steps.push('write');

        return true;
      });
    });
    snap = new TableRowSnap(grid);
    await frame();

    expect(steps).toEqual(['read', 'read', 'read', 'write', 'write', 'write']);
  });

  it('leaves every row alone in engines that paint half pixels exactly', async () => {
    const { grid, rows } = buildGrid([10, 45.5]);

    snap = new TableRowSnap(grid);
    await frame();

    expect(rows.some(r => r.hasAttribute(ATTR))).toBe(false);
  });

  it('leaves every row alone at an odd pixel ratio, where half a pixel cannot be drawn', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgentData: { brands: [] } });
    vi.stubGlobal('devicePixelRatio', 1);
    const { grid, rows } = buildGrid([10, 45.5]);

    snap = new TableRowSnap(grid);
    await frame();

    expect(rows.some(r => r.hasAttribute(ATTR))).toBe(false);
  });
});
