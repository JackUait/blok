import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../../src/blok';
import { BlockManager } from '../../../../../src/components/modules/blockManager/blockManager';
import { YjsManager } from '../../../../../src/components/modules/yjs';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputData } from '../../../../../types';
import { htmlOf } from '../../../helpers/saved-as-html';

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
const gate = (): { promise: Promise<boolean>; settle: (ok: boolean) => void } => {
  let settleGate = (_ok: boolean): void => {};
  const promise = new Promise<boolean>((resolve) => {
    settleGate = resolve;
  });

  releases.push(() => settleGate(false));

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

    yjs.bindOutsideStep(token, { undo, redo: vi.fn(() => Promise.resolve(true)) });
    expect(await ids(instance)).toEqual(['a']);

    yjs.undo(true);
    await settle();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(await ids(instance)).toEqual(['a']);

    outside.settle(true);
    await settle();
    expect(await ids(instance)).toEqual(['a', 'b']);
    expect(yjs.topRedoToken()).toBe(token);
  });

  it('leaves this page unchanged when the outside undo fails', async () => {
    const { instance, yjs, token } = await removeB();

    yjs.bindOutsideStep(token, { undo: () => Promise.resolve(false), redo: vi.fn(() => Promise.resolve(true)) });
    yjs.undo(true);
    await settle();

    expect(await ids(instance)).toEqual(['a']);
    expect(yjs.topUndoToken()).toBe(token);
  });

  it('redoes this page only after the outside redo succeeds, and not when it fails', async () => {
    const { instance, yjs, token } = await removeB();
    const redo = vi.fn<() => Promise<boolean>>(() => Promise.resolve(false));

    yjs.bindOutsideStep(token, { undo: () => Promise.resolve(true), redo });
    yjs.undo(true);
    await settle();
    expect(await ids(instance)).toEqual(['a', 'b']);

    yjs.redo();
    await settle();
    expect(redo).toHaveBeenCalledTimes(1);
    expect(await ids(instance)).toEqual(['a', 'b']);
    expect(yjs.topRedoToken()).toBe(token);

    redo.mockImplementation(() => Promise.resolve(true));
    yjs.redo();
    await settle();
    expect(await ids(instance)).toEqual(['a']);
    expect(yjs.topUndoToken()).toBe(token);
  });
});
