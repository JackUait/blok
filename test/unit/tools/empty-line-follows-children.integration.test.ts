/**
 * An open container without children shows an empty line. Whatever gives it
 * children or takes them, the line must be right before the browser paints:
 * a line that comes and goes pushes the whole page down and up again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BlokConfig, OutputBlockData } from '../../../types';
import { BlocksAPI } from '../../../src/components/modules/api/blocks';
import { onEmptyChange } from '../../../src/components/utils/block-structure';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { bootExact, P, settle, sleep, type Booted } from '../undo-audit/helpers/exactness';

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

/** Change events and saves wait for a batch first. */
const OVER_THE_BATCH = 600;

const state: { booted: Booted | null } = { booted: null };

const boot = async (blocks: OutputBlockData[], config: Partial<BlokConfig> = {}): Promise<Booted> => {
  state.booted = await bootExact(blocks, config);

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
  insertMany: (blocks: OutputBlockData[], index: number) => unknown;
  transact: (fn: () => void) => void;
  delete: (index: number) => Promise<void>;
  getBlockIndex: (id: string) => number;
}

interface Peer {
  encodeStateAsUpdate: () => Uint8Array;
  applyRemoteUpdate: (update: Uint8Array) => void;
  onDocUpdate: (callback: (update: Uint8Array) => void) => () => void;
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

  it.each(KINDS)('$name: undo and redo of moving the last block out leave it right', async ({ blocks, line }) => {
    const booted = await boot([...blocks([ 'a' ]), { ...P('a', 'a'), parent: 'box' }, P('b', 'b')]);
    const { history, module } = booted.editor;

    expect(showsLine(booted, line)).toBe(false);
    blocksOf(booted).setBlockParent('a', null);
    await settle();
    expect(showsLine(booted, line)).toBe(true);
    module.yjsManager.stopCapturing();

    history.undo();
    await beforePaint();
    expect(showsLine(booted, line)).toBe(false);
    await settle();

    history.redo();
    await beforePaint();
    expect(showsLine(booted, line)).toBe(true);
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

  describe('is no edit and costs no layout', () => {
    /** Gives `a` a parent in the editor only, so that all that follows comes from the line. */
    const flip = ({ editor }: Booted, parentId: string | null): void => {
      const a = editor.module.blockManager.getBlockById('a');

      if (a === undefined) {
        throw new Error('a is not in the document');
      }
      a.parentId = parentId;
    };

    it.each(KINDS)('$name: no change event, no write to the document, no undo step, no size read', async ({ blocks, line }) => {
      const onChange = vi.fn();
      const booted = await boot([...blocks([]), P('a', 'a')], { onChange });
      const mine = booted.editor.module.yjsManager as unknown as Peer;
      const written = vi.fn();

      await sleep(OVER_THE_BATCH);
      onChange.mockClear();
      mine.onDocUpdate(written);
      const reads = [
        vi.spyOn(Element.prototype, 'getBoundingClientRect'),
        vi.spyOn(Element.prototype, 'getClientRects'),
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get'),
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get'),
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get'),
        vi.spyOn(window, 'getComputedStyle'),
      ];

      flip(booted, 'box');
      await beforePaint();
      expect(showsLine(booted, line)).toBe(false);
      flip(booted, null);
      await beforePaint();
      expect(showsLine(booted, line)).toBe(true);
      reads.forEach((read) => expect(read).not.toHaveBeenCalled());

      await sleep(OVER_THE_BATCH);
      expect(onChange).not.toHaveBeenCalled();
      expect(written).not.toHaveBeenCalled();
      expect(booted.editor.history.canUndo()).toBe(false);
    });

    it.each(KINDS)('$name: never shows in read-only mode', async ({ blocks, line }) => {
      const booted = await boot([...blocks(['b']), P('b', 'b', 'box'), P('a', 'a')], { readOnly: true });
      const { readOnly } = booted.editor as unknown as { readOnly: { toggle: (state: boolean) => Promise<unknown> } };
      const inAndOut = async (): Promise<void> => {
        flip(booted, 'box');
        await beforePaint();
        expect(showsLine(booted, line)).toBe(false);
        flip(booted, null);
        const b = booted.editor.module.blockManager.getBlockById('b');

        if (b !== undefined) {
          b.parentId = null;
        }
        await beforePaint();
        expect(showsLine(booted, line)).toBe(false);
        if (b !== undefined) {
          b.parentId = 'box';
        }
        await settle();
      };

      await inAndOut();
      await readOnly.toggle(false);
      await settle();
      await readOnly.toggle(true);
      await settle();
      await inAndOut();
    });
  });

  it('says it at most once per container when many blocks come or go at once', async () => {
    const boxes = Array.from({ length: 40 }, (_, at) => `box${at}`);
    const kids = (box: string): string[] => Array.from({ length: 25 }, (_, at) => `${box}-${at}`);
    const doc = (prefix: string): OutputBlockData[] => boxes.flatMap((box) => [
      { id: prefix + box, type: 'toggle', data: { text: box, isOpen: true }, content: kids(prefix + box) },
      ...kids(prefix + box).map((id) => P(id, id, prefix + box)),
    ]);
    const said = new Map<string, number>();
    const stops = [...boxes, ...boxes.map((box) => `new-${box}`)]
      .map((box) => onEmptyChange(box, () => said.set(box, (said.get(box) ?? 0) + 1)));
    /** How often each container was told, at most, and how many were. */
    const take = (): { most: number; containers: number } => {
      const counts = [...said.values()];

      said.clear();

      return { most: Math.max(0, ...counts), containers: counts.length };
    };
    const once = { most: 1, containers: boxes.length };

    const booted = await boot(doc(''));
    const { history, module } = booted.editor;
    const api = blocksOf(booted);

    expect(take(), 'load').toEqual(once);

    api.insertMany(doc('new-'), module.blockManager.blocks.length);
    await settle();
    expect(take(), 'insert many').toEqual(once);

    module.yjsManager.stopCapturing();
    api.transact(() => boxes.flatMap(kids).forEach((id) => void api.delete(api.getBlockIndex(id))));
    await settle();
    expect(take(), 'delete').toEqual(once);
    expect(module.blockManager.getBlockById('box0-0')).toBeUndefined();

    history.undo();
    await settle();
    expect(module.blockManager.getBlockById('box0')?.contentIds).toHaveLength(25);
    expect(take(), 'undo').toEqual(once);

    history.redo();
    await settle();
    expect(take(), 'redo').toEqual(once);
    stops.forEach((stop) => stop());
  }, 30_000);

  it('a pasted toggle looks for its children as often with 25 of them as with 5', async () => {
    const readsAfterPaste = async (count: number): Promise<number> => {
      const booted = await boot([P('a', 'a')]);
      const kids = Array.from({ length: count }, (_, at) => `k${at}`);
      const copied = [
        { id: 'src', tool: 'toggle', data: { text: 'T' }, parentId: null, contentIds: kids, tunes: {} },
        ...kids.map((id) => ({ id, tool: 'paragraph', data: { text: id }, parentId: 'src', contentIds: [], tunes: {} })),
      ];
      const text: Record<string, string> = { 'application/x-blok': JSON.stringify(copied), 'text/html': '<p>T</p>', 'text/plain': 'T' };
      const field = booted.root.querySelector<HTMLElement>('[data-blok-id="a"] [contenteditable="true"]');

      field?.focus();
      window.getSelection()?.collapse(field?.firstChild ?? null, 1);
      document.dispatchEvent(new Event('selectionchange'));
      const read = vi.spyOn(BlocksAPI.prototype, 'getChildren');

      field?.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (type: string): string => text[type] ?? '', types: Object.keys(text) },
      }));
      await settle();
      await settle();
      const pasted = booted.editor.module.blockManager.blocks.find(({ name }) => name === 'toggle');

      expect(pasted?.contentIds).toHaveLength(count);
      const reads = read.mock.calls.filter(([id]) => id === pasted?.id).length;

      read.mockRestore();
      await booted.destroy();
      state.booted = null;

      return reads;
    };

    expect(await readsAfterPaste(25)).toBe(await readsAfterPaste(5));
  });
});
