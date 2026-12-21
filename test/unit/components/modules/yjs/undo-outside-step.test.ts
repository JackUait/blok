import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../../src/blok';
import { BlockManager } from '../../../../../src/components/modules/blockManager/blockManager';
import { YjsManager } from '../../../../../src/components/modules/yjs';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputData } from '../../../../../types';
import { htmlOf } from '../../../helpers/saved-as-html';
import type { OutsideResult } from '../../../../../src/components/modules/yjs/types';

class TestEditor extends Blok {
  declare public readonly blocks: API['blocks'];
  declare public save: () => Promise<OutputData>;
}

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;
let releases: Array<() => void> = [];

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
};

// API gestures end in a later task, not just a microtask.
const settle = async (): Promise<void> => {
  await flush();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await flush();
};

const boot = async (): Promise<{
  instance: TestEditor;
  blockManager: BlockManager;
  yjs: YjsManager;
}> => {
  const preparation = vi.spyOn(BlockManager.prototype, 'prepare');
  const wiring = vi.spyOn(YjsManager.prototype, 'state', 'set');
  const instance = new TestEditor({
    holder,
    tools: { paragraph: Paragraph },
    data: {
      blocks: [
        { id: 'a', type: 'paragraph', data: { text: 'A' } },
        { id: 'b', type: 'paragraph', data: { text: 'B' } },
      ],
    },
  });

  editor = instance;
  await instance.isReady;
  await settle();

  const blockManager = preparation.mock.contexts[0];
  const yjs = wiring.mock.contexts[0];

  if (blockManager instanceof BlockManager && yjs instanceof YjsManager) {
    await vi.waitFor(() => {
      expect(blockManager.isSyncingFromYjs).toBe(false);
    });
    return { instance, blockManager, yjs };
  }

  throw new Error('The editor did not wire its real modules');
};

const group = async (
  blockManager: BlockManager,
  yjs: YjsManager,
  operation: () => void
): Promise<void> => {
  yjs.beginApiCall();
  blockManager.beginToolTransaction();

  try {
    operation();
  } finally {
    blockManager.endToolTransaction();
  }
  await settle();
};

const saved = async (instance: TestEditor) =>
  (await instance.save()).blocks.map((block) => ({
    id: block.id,
    parentId: block.parent ?? null,
    text: htmlOf(block.data.text),
  }));


/** A promise the test settles by hand. */
const gate = (): { promise: Promise<OutsideResult>; settle: (result: OutsideResult) => void } => {
  let settleGate = (_result: OutsideResult): void => {};
  const promise = new Promise<OutsideResult>((resolve) => {
    settleGate = resolve;
  });

  releases.push(() => settleGate('failed'));

  return { promise, settle: settleGate };
};

const ids = async (instance: TestEditor): Promise<Array<string | undefined>> => (await saved(instance)).map((block) => block.id);

// A drop into another page writes that page's document too. Its undo and redo
// must change that page first, and leave this one alone when it cannot.
describe('undo steps with an effect outside this document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    releases = [];
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    for (const release of releases) {
      release();
    }
    await flush();
    editor?.destroy();
    await flush();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    releases = [];
    vi.restoreAllMocks();
  });

  const removeB = async (): Promise<{ instance: TestEditor; yjs: YjsManager; token: NonNullable<ReturnType<YjsManager['topUndoToken']>> }> => {
    const { instance, blockManager, yjs } = await boot();

    // An older step, so a stuck top would hide it.
    await group(blockManager, yjs, () => {
      instance.blocks.insert('paragraph', { text: 'C' }, undefined, 2, false, false, 'c');
    });
    await group(blockManager, yjs, () => {
      const b = blockManager.getBlockById('b');

      if (b !== undefined) {
        void blockManager.removeBlock(b, true);
      }
    });
    const token = yjs.topUndoToken();

    if (token === undefined) {
      throw new Error('The removal has no undo token');
    }

    return { instance, yjs, token };
  };

  it('undoes this page only after the outside undo succeeds', async () => {
    const { instance, yjs, token } = await removeB();
    const outside = gate();
    const undo = vi.fn(() => outside.promise);

    yjs.bindOutsideStep(token, { undo, redo: vi.fn(() => Promise.resolve<OutsideResult>('applied')) });
    expect(await ids(instance)).toEqual(['a', 'c']);

    yjs.undo(true);
    await settle();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(await ids(instance)).toEqual(['a', 'c']);

    outside.settle('applied');
    await settle();
    expect(await ids(instance)).toEqual(['a', 'b', 'c']);
    expect(yjs.topRedoToken()).toBe(token);
  });

  // gate r10: a page that is gone left the step on top for good.
  it('undoes this page alone when the other page is gone', async () => {
    const { instance, yjs, token } = await removeB();

    yjs.bindOutsideStep(token, { undo: () => Promise.resolve<OutsideResult>('gone'), redo: vi.fn(() => Promise.resolve<OutsideResult>('applied')) });
    yjs.undo(true);
    await settle();

    expect(await ids(instance)).toEqual(['a', 'b', 'c']);
    expect(yjs.topRedoToken()).toBe(token);
  });

  // The block then lives only in the other page; the next undo reaches the older step.
  it('drops the step unapplied when the other page cannot be saved, so older steps still undo', async () => {
    const { instance, yjs, token } = await removeB();
    const undo = vi.fn(() => Promise.resolve<OutsideResult>('failed'));

    yjs.bindOutsideStep(token, { undo, redo: vi.fn(() => Promise.resolve<OutsideResult>('applied')) });
    yjs.undo(true);
    await settle();

    expect(await ids(instance)).toEqual(['a', 'c']);
    expect(yjs.topUndoToken()).not.toBe(token);
    expect(yjs.topRedoToken()).not.toBe(token);

    yjs.undo(true);
    await settle();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(await ids(instance)).toEqual(['a']);
  });

  it('redoes this page only after the outside redo succeeds, and drops the redo when it fails', async () => {
    const first = await removeB();
    const redo = vi.fn(() => Promise.resolve<OutsideResult>('applied'));

    first.yjs.bindOutsideStep(first.token, { undo: () => Promise.resolve<OutsideResult>('applied'), redo });
    first.yjs.undo(true);
    await settle();
    expect(await ids(first.instance)).toEqual(['a', 'b', 'c']);

    first.yjs.redo();
    await settle();
    expect(redo).toHaveBeenCalledTimes(1);
    expect(await ids(first.instance)).toEqual(['a', 'c']);
    expect(first.yjs.topUndoToken()).toBe(first.token);

    first.yjs.undo(true);
    await settle();
    redo.mockImplementation(() => Promise.resolve<OutsideResult>('failed'));
    first.yjs.redo();
    await settle();
    // The block stays here, once; the redo is gone.
    expect(await ids(first.instance)).toEqual(['a', 'b', 'c']);
    expect(first.yjs.topRedoToken()).not.toBe(first.token);
  });
});
