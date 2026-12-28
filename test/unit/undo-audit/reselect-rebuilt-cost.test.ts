/**
 * Undo and redo of a block color rebuild every colored block and select it
 * again. The work for one block must not grow with the others.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Block } from '../../../src/components/block';
import { BlockChanged, type BlokEventMap } from '../../../src/components/events';
import { BlockSelection } from '../../../src/components/modules/blockSelection';
import type { EventsDispatcher } from '../../../src/components/utils/events';
import { bootExact, P, settle, sleep, type Booted } from './helpers/exactness';

interface Modules {
  blockManager: {
    blocks: Block[];
    currentBlock?: Block;
    eventsDispatcher: EventsDispatcher<BlokEventMap>;
    update: (block: Block, data: Record<string, unknown>) => Promise<Block>;
  };
  blockSelection: { selectBlocks: (blocks: readonly Block[]) => void; clearSelection: () => void; selectedBlocks: Block[] };
  yjsManager: { holdCapture: () => void; releaseCapture: () => void; stopCapturing: () => void; markBlocksBefore: (ids: readonly string[]) => void };
}

const state: { booted: Booted | null } = { booted: null };

const modulesOf = ({ editor }: Booted): Modules => editor.module as unknown as Modules;

/** Colors blocks as the menu does: selected before and after, in one step. */
const color = async (booted: Booted, blocks: readonly Block[], textColor: string): Promise<void> => {
  const { blockManager, blockSelection, yjsManager } = modulesOf(booted);
  const ids = blocks.map((block) => block.id);

  yjsManager.stopCapturing();
  yjsManager.markBlocksBefore(ids);
  yjsManager.holdCapture();
  await Promise.all(blocks.map((block) => blockManager.update(block, { textColor })));
  yjsManager.releaseCapture();
  blockSelection.selectBlocks(blockManager.blocks.filter((block) => ids.includes(block.id)));
  await settle();
};

/** A document of `size` paragraphs, all colored and selected. */
const coloredDocument = async (size: number): Promise<Booted> => {
  const booted = await bootExact(Array.from({ length: size }, (_, at) => P(`p${at}`, `text ${at}`)));

  state.booted = booted;
  await color(booted, modulesOf(booted).blockManager.blocks, 'red');

  return booted;
};

/** The key, so that redo knows what was selected at the undo. */
const pressUndo = (): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
};

const colorsOf = async ({ editor }: Booted): Promise<unknown[]> =>
  [...new Set((await editor.save()).blocks.map((block) => (block.data as { textColor?: unknown }).textColor))];

const selectedIds = (booted: Booted): string[] => modulesOf(booted).blockSelection.selectedBlocks.map((block) => block.id);

interface Work {
  selectionReads: number;
  selectionSearches: number;
}

const workOf = async (act: () => void): Promise<Work> => {
  const reads = vi.spyOn(window, 'getSelection');
  const searches = vi.spyOn(BlockSelection.prototype, 'selectedBlocks', 'get');

  act();
  await settle();
  const work = { selectionReads: reads.mock.calls.length, selectionSearches: searches.mock.calls.length };

  reads.mockRestore();
  searches.mockRestore();

  return work;
};

const historyWork = async (size: number): Promise<Record<'undo' | 'redo', Work>> => {
  const booted = await coloredDocument(size);
  const all = modulesOf(booted).blockManager.blocks.map((block) => block.id);

  expect(await colorsOf(booted)).toEqual(['red']);
  const undo = await workOf(pressUndo);

  expect(await colorsOf(booted)).toEqual([undefined]);
  expect(selectedIds(booted)).toEqual(all);
  expect(modulesOf(booted).blockManager.currentBlock?.id).toBe('p0');
  const redo = await workOf(() => booted.editor.history.redo());

  expect(await colorsOf(booted)).toEqual(['red']);
  expect(selectedIds(booted)).toEqual(all);
  expect(modulesOf(booted).blockManager.currentBlock?.id).toBe('p0');
  await booted.destroy();
  state.booted = null;

  return { undo, redo };
};

describe('undo and redo of a color on many selected blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await state.booted?.destroy();
    state.booted = null;
  });

  it('asks for the selection as often in a long document as in a short one', async () => {
    const short = await historyWork(10);
    const long = await historyWork(60);

    // A few more are fine: a batch of announcements may split.
    expect(long.undo.selectionReads - short.undo.selectionReads).toBeLessThan(10);
    expect(long.redo.selectionReads - short.redo.selectionReads).toBeLessThan(10);
    expect(long.undo.selectionSearches - short.undo.selectionSearches).toBeLessThan(10);
    expect(long.redo.selectionSearches - short.redo.selectionSearches).toBeLessThan(10);
  });

  it('keeps each block selected from its rebuild on, before the last one is done', async () => {
    const booted = await coloredDocument(4);
    const { blockManager } = modulesOf(booted);
    const seen: boolean[][] = [];
    // Each tool answers later than the one before, so the blocks are rebuilt one by one.
    const observer = vi.spyOn(Block.prototype, 'setData').mockImplementation(async () => {
      await sleep(observer.mock.calls.length * 10);
      seen.push(blockManager.blocks.map((block) => block.selected));

      return false;
    });

    booted.editor.history.undo();
    await sleep(80);
    await settle();
    observer.mockRestore();

    expect(seen).toHaveLength(4);
    expect(seen.flat()).toEqual(seen.flat().map(() => true));
    expect(selectedIds(booted)).toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('gives a block that is rebuilt alone its caret back as before', async () => {
    const booted = await bootExact([P('p0', 'one'), P('p1', 'two')]);
    const { blockManager } = modulesOf(booted);

    state.booted = booted;
    blockManager.currentBlock = blockManager.blocks[1];
    await blockManager.update(blockManager.blocks[1], { textColor: 'red' });
    await settle();
    booted.editor.history.undo();
    await settle();

    expect(await colorsOf(booted)).toEqual([undefined]);
    expect(selectedIds(booted)).toEqual([]);
    expect(blockManager.currentBlock?.id).toBe('p1');
  });

  /** Each tool answers `gap` ms after the one before, so the blocks are rebuilt one by one. */
  const answerOneByOne = (gap: number): void => {
    const observer = vi.spyOn(Block.prototype, 'setData').mockImplementation(async () => {
      await sleep(observer.mock.calls.length * gap);

      return false;
    });
  };

  it('selects the blocks of the last step when two undos run into each other', async () => {
    const booted = await coloredDocument(4);
    const { blockManager } = modulesOf(booted);

    await color(booted, blockManager.blocks.slice(1, 3), 'blue');
    answerOneByOne(10);
    booted.editor.history.undo();
    await sleep(15);
    booted.editor.history.undo();
    await sleep(120);
    await settle();

    expect(await colorsOf(booted)).toEqual([undefined]);
    expect(selectedIds(booted)).toEqual(['p0', 'p1', 'p2', 'p3']);
    expect(blockManager.currentBlock?.id).toBe('p0');
  });

  it('selects all blocks again with the next rebuild when a host cleared the selection in between', async () => {
    const booted = await coloredDocument(4);
    const { blockManager, blockSelection } = modulesOf(booted);
    const seen: string[] = [];

    answerOneByOne(20);
    booted.editor.history.undo();
    await sleep(50);
    blockSelection.clearSelection();
    blockManager.eventsDispatcher.on(BlockChanged, ({ event }) => {
      seen.push(`${event.detail.target.id}: ${selectedIds(booted).join()}`);
    });
    await sleep(100);
    await settle();

    // Undo goes from the last block to the first. The third rebuild finds nothing selected and selects all, so the last one finds the other three.
    expect(seen).toEqual(['p1: ', 'p0: p1,p2,p3']);
    expect(selectedIds(booted)).toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('leaves a caret that comes after the last rebuild alone', async () => {
    const booted = await coloredDocument(3);
    const { blockManager, blockSelection } = modulesOf(booted);

    booted.editor.history.undo();
    // The rebuilds answer in microtasks; the replay itself ends a frame later.
    await sleep();
    blockSelection.clearSelection();
    const input = blockManager.blocks[2].inputs[0];

    input.focus();
    window.getSelection()?.collapse(input, 0);
    await settle();

    expect(selectedIds(booted)).toEqual([]);
    expect(input.contains(window.getSelection()?.anchorNode ?? null)).toBe(true);
    window.getSelection()?.removeAllRanges();
  });
});
