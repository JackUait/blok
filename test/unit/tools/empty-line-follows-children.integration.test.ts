/**
 * An open container without children shows an empty line. Whatever gives it
 * children or takes them, the line must be right before the browser paints:
 * a line that comes and goes pushes the whole page down and up again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { BlocksAPI } from '../../../src/components/modules/api/blocks';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { bootExact, P, settle, type Booted } from '../undo-audit/helpers/exactness';

interface Kind {
  name: string;
  line: string;
  /** The container `box` with these children, and what it needs around it. */
  blocks: (children: string[]) => OutputBlockData[];
}

const TOGGLE_LINE = '[data-blok-toggle-body-placeholder]';

const KINDS: Kind[] = [
  { name: 'toggle', line: TOGGLE_LINE, blocks: (content) => [{ id: 'box', type: 'toggle', data: { text: 'T', isOpen: true }, content }] },
  { name: 'toggle heading', line: TOGGLE_LINE, blocks: (content) => [{ id: 'box', type: 'header', data: { text: 'T', level: 2, isToggleable: true, isOpen: true }, content }] },
  { name: 'tab', line: '[data-blok-tab-empty]', blocks: (content) => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box'] },
    { id: 'box', type: 'tab', data: { title: 'T' }, parent: 'tabs', content },
  ] },
];

const state: { booted: Booted | null } = { booted: null };

const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
  state.booted = await bootExact(blocks);

  return state.booted;
};

const showsLine = ({ root }: Booted, line: string): boolean =>
  root.querySelector(`[data-blok-id="box"] ${line}`)?.classList.contains('hidden') === false;

/** Runs what waits in the microtask queue; the next frame does not come yet. */
const beforePaint = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

interface Blocks {
  setBlockParent: (id: string, parent: string | null) => void;
  convert: (id: string, type: string, data: Record<string, unknown>) => Promise<unknown>;
}

interface Peer {
  encodeStateAsUpdate: () => Uint8Array;
  applyRemoteUpdate: (update: Uint8Array) => void;
}

const blocksOf = ({ editor }: Booted): Blocks => editor.blocks as unknown as Blocks;

describe('the empty line of a container', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await state.booted?.destroy();
    state.booted = null;
  });

  it.each(KINDS)('$name: goes when a block moves in, and comes back when it moves out', async ({ blocks, line }) => {
    const booted = await boot([...blocks([]), P('a', 'a')]);

    expect(showsLine(booted, line)).toBe(true);
    blocksOf(booted).setBlockParent('a', 'box');
    await beforePaint();
    expect(showsLine(booted, line)).toBe(false);

    blocksOf(booted).setBlockParent('a', null);
    await beforePaint();
    expect(showsLine(booted, line)).toBe(true);
  });

  it.each(KINDS)('$name: undo and redo of a move leave it right', async ({ blocks, line }) => {
    const booted = await boot([...blocks([]), P('a', 'a')]);
    const { history, module } = booted.editor;

    blocksOf(booted).setBlockParent('a', 'box');
    await settle();
    module.yjsManager.stopCapturing();

    history.undo();
    await beforePaint();
    expect(showsLine(booted, line)).toBe(true);
    await settle();

    history.redo();
    await beforePaint();
    expect(showsLine(booted, line)).toBe(false);
  });

  it.each(KINDS)('$name: a block another person moves in or out counts too', async ({ blocks, line }) => {
    const booted = await boot([...blocks([]), P('a', 'a')]);
    const mine = booted.editor.module.yjsManager as unknown as Peer;
    const other = new DocumentStore(new YBlockSerializer());
    const pass = async (parentId: string | null): Promise<void> => {
      other.applyRemoteUpdate(mine.encodeStateAsUpdate());
      other.applyPlacement('a', { parentId, afterId: null }, 'local');
      mine.applyRemoteUpdate(other.encodeStateAsUpdate());
      await beforePaint();
    };

    await pass('box');
    expect(booted.editor.module.blockManager.getBlockById('a')?.parentId).toBe('box');
    expect(showsLine(booted, line)).toBe(false);
    await settle();

    await pass(null);
    expect(booted.editor.module.blockManager.getBlockById('a')?.parentId).toBeNull();
    expect(showsLine(booted, line)).toBe(true);
  });

  it('never shows in a heading that takes in the lines after it', async () => {
    const booted = await boot([{ id: 'box', type: 'header', data: { text: 'H', level: 2 } }, P('a', 'a'), P('b', 'b')]);

    await blocksOf(booted).convert('box', 'header', { level: 2, isToggleable: true });
    await beforePaint();

    expect(booted.editor.module.blockManager.getBlockById('box')?.contentIds).toEqual(['a', 'b']);
    expect(showsLine(booted, TOGGLE_LINE)).toBe(false);
  });

  it('moving a block into one toggle asks no other toggle for its children', async () => {
    const booted = await boot([
      ...KINDS[0].blocks([]),
      ...Array.from({ length: 20 }, (_, at): OutputBlockData => ({ id: `t${at}`, type: 'toggle', data: { text: 'x', isOpen: true }, content: [] })),
      P('a', 'a'),
    ]);
    const read = vi.spyOn(BlocksAPI.prototype, 'getChildren');

    blocksOf(booted).setBlockParent('a', 'box');
    await beforePaint();

    expect(read.mock.calls.filter(([id]) => id.startsWith('t'))).toHaveLength(0);
    expect(showsLine(booted, TOGGLE_LINE)).toBe(false);
  });
});
