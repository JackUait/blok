import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, type Booted } from './roundtrip-harness';

interface RenderEditor {
  render: (data: OutputData) => Promise<void>;
}

const booted: Booted[] = [];

const start = async (data: OutputData, options: Parameters<typeof boot>[1] = {}): Promise<Booted> => {
  const b = await boot(data, options);

  booted.push(b);

  return b;
};

/** Text of each cell of the table `tableId`, in DOM order. */
const cellTexts = (b: Booted, tableId: string): string[] =>
  Array.from(b.holder.querySelectorAll(`[data-blok-id="${tableId}"] [data-blok-table-cell]`))
    .map(cell => (cell.textContent ?? '').trim());

/** Ids of the holders in the first cell of `tableId`. */
const firstCellIds = (b: Booted, tableId: string): string[] => {
  const cell = b.holder.querySelector(`[data-blok-id="${tableId}"] [data-blok-table-cell-blocks]`);

  return Array.from(cell?.querySelectorAll('[data-blok-id]') ?? []).map(el => el.getAttribute('data-blok-id') ?? '');
};

const firstCellBlocks = (saved: OutputData, tableId: string): string[] => {
  const table = saved.blocks.find(block => block.id === tableId);
  const content = (table?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content;

  return content?.[0]?.[0]?.blocks ?? [];
};

const save = async (b: Booted): Promise<OutputData> => {
  const saved = await b.editor.save();

  if (saved === undefined) {
    throw new Error('save returned nothing');
  }

  return saved;
};

/**
 * Edit mode after a read-only boot: the copy is a real, editable block of
 * `tableId`, the owner keeps `sharedId`, and no read-only clone is left.
 */
const expectEditCopy = async (b: Booted, tableId: string, sharedId: string, text: string): Promise<OutputData> => {
  expect(b.holder.querySelectorAll(`[data-blok-id="${sharedId}"]`)).toHaveLength(1);

  const [copyId] = firstCellIds(b, tableId);

  expect(firstCellIds(b, tableId)).toHaveLength(1);
  expect(copyId).not.toBe(sharedId);
  expect(b.holder.querySelector(`[data-blok-id="${copyId}"] [contenteditable="true"]`)).not.toBeNull();

  const saved = await save(b);
  const ids = new Set(saved.blocks.map(block => block.id));
  const copy = saved.blocks.find(block => block.id === copyId);

  expect(firstCellBlocks(saved, tableId)).toEqual([copyId]);
  expect(copy?.parent).toBe(tableId);
  expect(JSON.stringify(copy?.data)).toContain(JSON.stringify(text));
  expect(ids.has(sharedId)).toBe(true);
  saved.blocks
    .filter(block => block.type === 'table')
    .flatMap(block => (block.data as { content: Array<Array<{ blocks?: string[] }>> }).content.flat())
    .flatMap(cell => cell.blocks ?? [])
    .forEach(id => expect(ids.has(id)).toBe(true));

  return saved;
};

/** save → read-only → edit → save → render → save, then fresh read-only boots. */
const roundTrip = async (b: Booted, saved: OutputData, tableId: string, expected: string[]): Promise<void> => {
  await b.editor.readOnly.toggle(true);
  await settle();
  expect(cellTexts(b, tableId)).toEqual(expected);

  await b.editor.readOnly.toggle(false);
  await settle();
  const again = await save(b);

  expect(again.blocks).toEqual(saved.blocks);

  await (b.editor as unknown as RenderEditor).render(again);
  await settle();
  expect((await save(b)).blocks).toEqual(saved.blocks);

  for (const detached of [false, true]) {
    const fresh = await start(again, { readOnly: true, detached });

    expect(cellTexts(fresh, tableId)).toEqual(expected);
  }
  expect(b.onError).not.toHaveBeenCalled();
};

const twoTables = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] } },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
    { id: 't2', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['e'] }]] } },
    { id: 'e', type: 'paragraph', parent: 't2', data: { text: 'E' } },
  ] as OutputBlockData[],
});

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

describe('a cell that lists a block owned by another container', () => {
  reflectContentEditable();

  it('read-only shows a block that another table owns, as edit mode does', async () => {
    const b = await start(twoTables(), { readOnly: true });

    expect(cellTexts(b, 't2')).toEqual(['A', 'E']);
    expect(cellTexts(b, 't')).toEqual(['A', 'B']);

    await b.editor.readOnly.toggle(false);
    await settle();
    expect(cellTexts(b, 't2')).toEqual(['A', 'E']);
    const saved = await expectEditCopy(b, 't2', 'a', 'A');

    expect(firstCellBlocks(saved, 't')).toEqual(['a']);
    await roundTrip(b, saved, 't2', ['A', 'E']);
  });

  it('read-only shows the copy when the owner table comes later', async () => {
    const b = await start({
      blocks: [
        { id: 't2', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['e'] }]] } },
        { id: 'e', type: 'paragraph', parent: 't2', data: { text: 'E' } },
        { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] } },
        { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
      ] as OutputBlockData[],
    }, { readOnly: true });

    expect(cellTexts(b, 't2')).toEqual(['A', 'E']);
    expect(cellTexts(b, 't')).toEqual(['A', 'B']);
    expect(b.holder.querySelector('[data-blok-id="t"]')?.contains(b.editor.blocks.getById('a')?.holder ?? null)).toBe(true);
  });

  it('read-only shows a block that a root toggle owns, as edit mode does', async () => {
    const b = await start({
      blocks: [
        { id: 'tg', type: 'toggle', content: ['c'], data: { text: 'Toggle' } },
        { id: 'c', type: 'paragraph', parent: 'tg', data: { text: 'C' } },
        { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['c'] }, { blocks: ['e'] }]] } },
        { id: 'e', type: 'paragraph', parent: 't', data: { text: 'E' } },
      ] as OutputBlockData[],
    }, { readOnly: true });

    expect(cellTexts(b, 't')).toEqual(['C', 'E']);

    await b.editor.readOnly.toggle(false);
    await settle();
    expect(cellTexts(b, 't')).toEqual(['C', 'E']);
    const saved = await expectEditCopy(b, 't', 'c', 'C');

    expect(saved.blocks.find(block => block.id === 'c')?.parent).toBe('tg');
    await roundTrip(b, saved, 't', ['C', 'E']);
  });

  it('read-only shows the copy when the owner toggle comes later', async () => {
    const b = await start({
      blocks: [
        { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['c'] }, { blocks: ['e'] }]] } },
        { id: 'e', type: 'paragraph', parent: 't', data: { text: 'E' } },
        { id: 'tg', type: 'toggle', content: ['c'], data: { text: 'Toggle' } },
        { id: 'c', type: 'paragraph', parent: 'tg', data: { text: 'C' } },
      ] as OutputBlockData[],
    }, { readOnly: true });

    expect(cellTexts(b, 't')).toEqual(['C', 'E']);
    const owned = b.editor.blocks.getById('c')?.holder ?? null;

    expect(b.holder.querySelector('[data-blok-id="tg"]')?.contains(owned)).toBe(true);
    expect(b.holder.querySelector('[data-blok-id="t"]')?.contains(owned)).toBe(false);
  });
});
