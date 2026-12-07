import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { allTexts, boot, settle, type Booted } from './roundtrip-harness';

/**
 * A saved cell can list a block that already renders inside the table as a
 * descendant of another cell block (Blok never writes this; external or legacy
 * data can). Edit mode must show it once, like read-only does.
 */

const booted: Booted[] = [];

const start = async (data: OutputData, options: Parameters<typeof boot>[1] = {}): Promise<Booted> => {
  const b = await boot(data, options);

  booted.push(b);

  return b;
};

const nestedBulletDoc = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['l', 'k'] }, { blocks: ['b'] }]] } },
    { id: 'l', type: 'list', parent: 't', data: { text: 'L', style: 'unordered' }, content: ['k'] },
    { id: 'k', type: 'list', parent: 'l', data: { text: 'K', style: 'unordered' } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
  ] as OutputBlockData[],
});

const toggleChildDoc = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['tg'] }, { blocks: ['k'] }]] } },
    { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tog' }, content: ['k'] },
    { id: 'k', type: 'paragraph', parent: 'tg', data: { text: 'Kid' } },
  ] as OutputBlockData[],
});

const cellIds = (saved: OutputData | undefined): string[][] => {
  const table = saved?.blocks.find(block => block.type === 'table');
  const content = (table?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content ?? [];

  return content.flatMap(row => row.map(cell => cell.blocks ?? []));
};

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

describe('a cell that lists a block already nested under another block of the table', () => {
  it('edit boot keeps one copy of the nested bullet', async () => {
    const b = await start(nestedBulletDoc());
    const saved = await b.editor.save();

    expect(allTexts(saved)).toEqual(['list:K', 'list:L', 'paragraph:B']);
    expect(cellIds(saved)).toEqual([['l'], ['b']]);
  });

  it('edit shows the cell like read-only does', async () => {
    const b = await start(nestedBulletDoc(), { readOnly: true });
    const cell = (): string => (b.holder.querySelector('[data-blok-table-cell-row="0"][data-blok-table-cell-col="0"]')?.textContent ?? '').replace(/\s+/g, '');
    const readOnly = cell();

    await b.editor.readOnly.toggle(false);
    await settle();

    expect(cell()).toBe(readOnly);
  });

  it('a toggle child also listed by the next cell is not copied', async () => {
    const b = await start(toggleChildDoc());
    const saved = await b.editor.save();

    // The second cell is left empty, so it gets the usual empty paragraph.
    expect(allTexts(saved)).toEqual(['paragraph:', 'paragraph:Kid', 'toggle:Tog']);
    expect(cellIds(saved)[0]).toEqual(['tg']);
    expect(cellIds(saved)[1]).not.toContain('k');
  });

  it('the saved document reloads to the same blocks', async () => {
    const first = await start(nestedBulletDoc());
    const saved = await first.editor.save();

    if (saved === undefined) {
      throw new Error('save returned nothing');
    }

    const second = await start(saved);

    expect(allTexts(await second.editor.save())).toEqual(['list:K', 'list:L', 'paragraph:B']);
  });
});
