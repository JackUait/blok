import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { Image } from '../../../src/tools';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted,
} from './helpers/exactness';

/**
 * An image block showing a failed upload is deleted, then the delete is undone.
 * The block must come back as the same error card, not the empty uploader.
 */

const URL_A = 'https://cdn.example.com/a.png';
const pngFile = (): File => new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' });

const place = (ctx: string): OutputBlockData[] => {
  const img: OutputBlockData = { id: 'img', type: 'image', data: { url: '' } };

  return ctx === 'top'
    ? [P('keep', 'keep'), img, P('out', 'outside')]
    : [
      { id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: ['keep', 'img'] },
      P('keep', 'keep', 'box'),
      { ...img, parent: 'box' },
      P('out', 'outside'),
    ];
};

const toolRoot = (b: Booted): HTMLElement => {
  const root = holderOf(b.root, 'img').querySelector<HTMLElement>('[data-blok-tool]');

  if (root === null) {
    throw new Error('no tool root');
  }

  return root;
};

const until = async (check: () => Promise<boolean> | boolean, what: string): Promise<void> => {
  for (let i = 0; i < 40; i++) {
    if (await check()) {
      return;
    }
    await settle();
  }
  throw new Error(`timed out waiting for ${what}`);
};

const failedIds = (b: Booted): string[] =>
  (b.editor.module as unknown as { mediaFailures: { list: () => Array<{ blockId: string }> } }).mediaFailures.list().map(f => f.blockId);

const imgUrl = async (b: Booted): Promise<unknown> => {
  const block = b.editor.blocks.getById('img') as { save: () => Promise<{ data: { url?: unknown } } | undefined> } | null;

  return (await block?.save())?.data.url;
};

const deleteImg = async (b: Booted): Promise<void> => {
  const index = (b.editor.blocks.getBlockIndex as (id: string) => number | undefined)('img');

  if (index === undefined) {
    throw new Error('no img block');
  }
  await (b.editor.blocks.delete as (i: number) => Promise<void>)(index);
};

describe('undo of deleting an image that shows a failed upload', () => {
  let booted: Booted | null = null;
  const imgProto = HTMLImageElement.prototype;
  const savedComplete = Object.getOwnPropertyDescriptor(imgProto, 'complete');
  const savedNaturalWidth = Object.getOwnPropertyDescriptor(imgProto, 'naturalWidth');

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom never loads images: a fresh <img> must not read as a broken one.
    Object.defineProperty(imgProto, 'complete', { configurable: true, get: () => false });
    Object.defineProperty(imgProto, 'naturalWidth', { configurable: true, get: () => 0 });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    if (savedComplete !== undefined) {
      Object.defineProperty(imgProto, 'complete', savedComplete);
    }
    if (savedNaturalWidth !== undefined) {
      Object.defineProperty(imgProto, 'naturalWidth', savedNaturalWidth);
    }
    vi.restoreAllMocks();
  });

  const bootFailed = async (ctx: string): Promise<{ b: Booted; calls: { n: number } }> => {
    const calls = { n: 0 };
    const b = await bootExact(place(ctx), {
      tools: {
        ...ALL_TOOLS,
        image: {
          class: Image,
          config: {
            compress: false,
            uploader: {
              uploadByFile: (f: File) => {
                calls.n++;

                return calls.n === 1 ? Promise.reject(new Error('500')) : Promise.resolve({ url: URL_A, fileName: f.name });
              },
            },
          },
        },
      },
    });

    booted = b;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const input = toolRoot(b).querySelector<HTMLInputElement>('input[type="file"]');

    if (input === null) {
      throw new Error('no file input');
    }
    Object.defineProperty(input, 'files', { configurable: true, value: [pngFile()] });
    input.dispatchEvent(new Event('change'));
    await until(() => toolRoot(b).getAttribute('data-state') === 'error', 'error card');
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    return { b, calls };
  };

  for (const ctx of ['top', 'toggle']) {
    it(`brings back the error card with a working Retry (${ctx})`, async () => {
      const { b, calls } = await bootFailed(ctx);

      expect(failedIds(b)).toEqual(['img']);

      await expectExactUndo(b, async () => {
        await deleteImg(b);
      });

      expect(toolRoot(b).getAttribute('data-state')).toBe('error');
      expect(toolRoot(b).textContent).toContain('shot.png');
      // The save notice counts the restored card again.
      expect(failedIds(b)).toEqual(['img']);
      toolRoot(b).querySelector<HTMLElement>('[data-action="retry"]')?.click();
      await until(async () => (await imgUrl(b)) === URL_A, 'retry after undo');
      expect(calls.n).toBe(2);
    });
  }

  it('a delete with no undo clears the save notice count', async () => {
    const { b } = await bootFailed('top');

    await deleteImg(b);
    await settle();

    expect(failedIds(b)).toEqual([]);
  });

  it('redo deletes the card again and clears its count', async () => {
    const { b } = await bootFailed('top');

    await deleteImg(b);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    expect(failedIds(b)).toEqual(['img']);
    b.editor.history.redo();
    await settle();

    expect(failedIds(b)).toEqual([]);
  });

  it('the failure never reaches saved data after undo', async () => {
    const { b } = await bootFailed('top');

    await deleteImg(b);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    const block = b.editor.blocks.getById('img') as { save: () => Promise<{ data: unknown } | undefined> } | null;
    // editor.save() leaves out a media block with no url, so read the block's own save too.
    const saved = JSON.stringify([(await b.editor.save()).blocks, (await block?.save())?.data]);

    expect(saved).not.toContain('shot.png');
    expect(saved).not.toContain('blob:');
  });

  it('frees the preview url on delete and on editor destroy', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { b } = await bootFailed('top');
    const live = (): string[] => create.mock.results.map(r => String(r.value))
      .filter(url => !revoke.mock.calls.some(([gone]) => gone === url));

    expect(live()).toHaveLength(1);
    await deleteImg(b);
    await settle();
    expect(live()).toEqual([]);

    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    expect(live()).toHaveLength(1);

    await b.destroy();
    booted = null;
    expect(live()).toEqual([]);
  });
});
