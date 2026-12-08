import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, viewTable, type Booted } from './roundtrip-harness';

const booted: Booted[] = [];

const start = async (data: OutputData): Promise<Booted> => {
  const b = await boot(data);

  booted.push(b);

  return b;
};

const renderedCellTexts = (b: Booted): string[] =>
  Array.from(b.holder.querySelectorAll('[data-blok-table-cell]')).map(c => (c.textContent ?? '').trim());

const tableTool = (b: Booted): Element | null => b.holder.querySelector('[data-blok-id="t"] [data-blok-tool="table"]');

describe('a table with a malformed row or content still renders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'production');
  });

  afterEach(() => {
    booted.forEach(b => {
      b.editor.destroy();
      b.holder.remove();
    });
    booted.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('a row that is a string does not hide the other rows', async () => {
    const b = await start({
      blocks: [
        { id: 't', type: 'table', data: { withHeadings: false, content: ['oops', [{ blocks: ['b'] }, { blocks: ['d'] }]] } },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
        { id: 'd', type: 'paragraph', parent: 't', data: { text: 'D' } },
      ] as OutputBlockData[],
    });

    expect(tableTool(b)).not.toBeNull();
    expect(renderedCellTexts(b)).toEqual(expect.arrayContaining(['B', 'D']));
    expect(b.onError).not.toHaveBeenCalled();

    const view = viewTable(await b.editor.save());

    // The string's length must not become a column count.
    expect(view?.grid.every(row => row.length === 2)).toBe(true);
    expect(view?.grid.flat().flatMap(cell => cell.texts)).toEqual(expect.arrayContaining(['paragraph:B', 'paragraph:D']));
  });

  it('content that is an object, not an array of rows, still renders a table', async () => {
    const b = await start({
      blocks: [{ id: 't', type: 'table', data: { withHeadings: false, content: { 0: [] } } }] as OutputBlockData[],
    });

    expect(tableTool(b)).not.toBeNull();
    expect(b.onError).not.toHaveBeenCalled();
  });
});
