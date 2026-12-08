import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, saveOrThrow, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 'before', type: 'paragraph', data: { text: 'Before' } },
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d', 'd2'] }]] },
      content: ['a', 'b', 'c', 'd', 'd2'],
    },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
    { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
    { id: 'd', type: 'paragraph', parent: 't', data: { text: 'D' } },
    { id: 'd2', type: 'paragraph', parent: 't', data: { text: 'D2' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

const REORDERED = [[{ blocks: ['b'] }, { blocks: ['a'] }], [{ blocks: ['d2', 'd'] }, { blocks: ['c'] }]];

/** Past the history capture window, so each step is its own undo entry. */
const CAPTURE = 800;
const sleep = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

interface WithHistory { history: { undo: () => unknown; redo: () => unknown } }

const cellTexts = (holder: HTMLElement, row: number, col: number): string[] => {
  const rows = holder.querySelectorAll('[data-blok-table-row]');
  const cell = rows[row]?.querySelectorAll('[data-blok-table-cell]')[col];

  return Array.from(cell?.querySelectorAll('[contenteditable]') ?? []).map(el => el.textContent ?? '');
};

describe('redo of blocks.update that reorders lines inside a cell', () => {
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

  it('shows and saves the redone order', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { history } = booted.editor as unknown as WithHistory;

    await sleep(CAPTURE);
    await booted.editor.blocks.update('t', { content: REORDERED });
    await settle();
    await sleep(CAPTURE);
    await history.undo();
    await settle();
    await sleep(300);
    await history.redo();
    await settle();
    await sleep(300);

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.grid[1][0].texts).toEqual(['paragraph:D2', 'paragraph:D']);
    expect(cellTexts(booted.holder, 1, 0)).toEqual(['D2', 'D']);
    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:B']);
    expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:A']);
  });

  it('puts a cell\'s reordered lines in the same order in the table\'s children', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await booted.editor.blocks.update('t', { content: REORDERED });
    await settle();

    const saved = await saveOrThrow(booted.editor);
    const children = saved.blocks.find(block => block.id === 't')?.content ?? [];

    expect(children.indexOf('d2')).toBeLessThan(children.indexOf('d'));
  });

  it('undo after the update brings back the old cell order', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { history } = booted.editor as unknown as WithHistory;

    await sleep(CAPTURE);
    await booted.editor.blocks.update('t', { content: REORDERED });
    await settle();
    await sleep(CAPTURE);
    await history.undo();
    await settle();
    await sleep(300);

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.grid[1][1].texts).toEqual(['paragraph:D', 'paragraph:D2']);
    expect(cellTexts(booted.holder, 1, 1)).toEqual(['D', 'D2']);
    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:A']);
  });

  it('keeps the redone order through a read-only toggle and a reload', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { history } = booted.editor as unknown as WithHistory;

    await sleep(CAPTURE);
    await booted.editor.blocks.update('t', { content: REORDERED });
    await settle();
    await sleep(CAPTURE);
    await history.undo();
    await settle();
    await sleep(300);
    await history.redo();
    await settle();
    await sleep(300);

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const saved = await saveOrThrow(booted.editor);

    await booted.editor.render(saved);
    await settle();

    expect(viewTable(await booted.editor.save())?.grid[1][0].texts).toEqual(['paragraph:D2', 'paragraph:D']);
    expect(cellTexts(booted.holder, 1, 0)).toEqual(['D2', 'D']);
  });
});
