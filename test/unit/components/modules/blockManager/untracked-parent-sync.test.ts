import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { Core } from '../../../../../src/components/core';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, BlockAPI } from '../../../../../types';

interface TestEditor { isReady: Promise<unknown>; destroy: () => void; history: { canUndo: () => boolean } }

/**
 * A container that, a frame after it renders, gives itself a child as an
 * untracked repair. Its save() lists its children, so the new child changes
 * the container's own data too.
 */
class RepairingBox {
  public static isReadOnlySupported = true;
  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly kids: string[] = [];

  constructor({ api, block }: { api: API; block: BlockAPI }) {
    this.api = api;
    this.block = block;
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public rendered(): void {
    requestAnimationFrame(() => {
      const blocks = this.api.blocks;

      if (blocks.transactWithoutCapture === undefined) {
        throw new Error('blocks.transactWithoutCapture is missing');
      }

      blocks.transactWithoutCapture(() => {
        const child = this.api.blocks.insert('paragraph', { text: '' }, {}, this.api.blocks.getBlocksCount(), false);

        this.api.blocks.setBlockParent(child.id, this.block.id);
        this.kids.push(child.id);
      });
    });
  }

  public save(): { kids: string[] } {
    return { kids: [...this.kids] };
  }
}

/** A container that takes a new child and reports its own change in one turn, as a table does on paste. */
class ReportingBox {
  public static isReadOnlySupported = true;
  public static saves = 0;
  public static current: ReportingBox | null = null;
  private readonly api: API;
  private readonly block: BlockAPI;
  private readonly kids: string[] = [];

  constructor({ api, block }: { api: API; block: BlockAPI }) {
    this.api = api;
    this.block = block;
    ReportingBox.current = this;
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  /** @param untracked - take the child as a repair, which syncs with other options */
  public take(untracked: boolean): void {
    const adopt = (): void => {
      const child = this.api.blocks.insert('paragraph', { text: '' }, {}, this.api.blocks.getBlocksCount(), false);

      this.api.blocks.setBlockParent(child.id, this.block.id);
      this.kids.push(child.id);
    };

    if (untracked) {
      this.api.blocks.transactWithoutCapture?.(adopt);
    } else {
      adopt();
    }
    this.block.dispatchChange();
  }

  public save(): { kids: string[] } {
    ReportingBox.saves++;

    return { kids: [...this.kids] };
  }
}

const drain = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
};
const frame = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
const settle = async (): Promise<void> => {
  await drain();
  await frame();
  await frame();
  await drain();
  await new Promise((resolve) => setTimeout(resolve, 600));
  await drain();
};

describe('a parent sync caused by an untracked write', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not an undo step', async () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor = new Blok({
      holder,
      tools: { paragraph: Paragraph, box: RepairingBox },
      data: { blocks: [{ id: 'box', type: 'box', data: { kids: [] } }] },
    }) as unknown as TestEditor;

    await editor.isReady;
    await settle();

    const canUndo = editor.history.canUndo();

    editor.destroy();
    await frame();
    await drain();
    holder.remove();

    expect(canUndo).toBe(false);
  });
});

describe('a container that reports a change beside its scheduled parent sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['once when both saves are the same', false, 1],
    ['twice when the parent sync is a repair and the change is an edit', true, 2],
  ])('is saved %s', async (_, untracked, saves) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor = new Blok({
      holder,
      tools: { paragraph: Paragraph, box: ReportingBox },
      data: { blocks: [{ id: 'box', type: 'box', data: { kids: [] } }] },
    }) as unknown as TestEditor;

    await editor.isReady;
    await settle();
    ReportingBox.saves = 0;
    ReportingBox.current?.take(untracked);
    await drain();
    const counted = ReportingBox.saves;

    await settle();
    editor.destroy();
    await frame();
    await drain();
    holder.remove();

    expect(counted).toBe(saves);
  });

  it('does not keep the editor open when the sync that saves for it fails', async () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const core = new Core({
      holder,
      tools: { paragraph: Paragraph, box: ReportingBox },
      data: { blocks: [{ id: 'box', type: 'box', data: { kids: [] } }] },
    });

    await core.isReady;
    await settle();
    const { YjsManager } = core.moduleInstances;
    const settled = vi.fn();
    const begin = YjsManager.beginPendingBlockDataWrite.bind(YjsManager);
    const marks: string[] = [];

    // The box's first mark is the save it leaves to the sync, the second is the sync itself.
    vi.spyOn(YjsManager, 'beginPendingBlockDataWrite').mockImplementation((id) => {
      if (id === 'box' && marks.push(id) === 2) {
        throw new Error('the sync failed');
      }

      return begin(id);
    });
    ReportingBox.current?.take(false);
    await drain();
    await settle();
    YjsManager.onPendingBlockWritesSettled(settled);
    await drain();
    holder.remove();

    expect(marks).toHaveLength(2);
    expect(settled).toHaveBeenCalledTimes(1);
  });
});
