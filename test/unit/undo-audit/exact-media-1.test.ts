import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { Image, Video } from '../../../src/tools';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: rootIds },
        ...inBox,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    case 'table-cell': {
      const tableInBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'tbl' } : bl));
      const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
      const content = [
        [{ blocks: rootIds, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return [
        P('before', 'before'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content },
          content: [...rootIds, ...others.map(o => o.id as string)],
        },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const URL_A = 'https://cdn.example.com/a.png';
const URL_B = 'https://cdn.example.com/b.png';
const EMPTY_IMG: OutputBlockData = { id: 'img', type: 'image', data: { url: '' } };
const pngFile = (name = 'shot.png'): File => new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const deferred = <T>(): Deferred<T> => {
  const out = {} as Deferred<T>;

  out.promise = new Promise<T>((res, rej) => {
    out.resolve = res;
    out.reject = rej;
  });

  return out;
};

const VIDEO_URL = 'https://cdn.example.com/clip.mp4';
const mp4File = (): File => new File([new Uint8Array([0, 0, 0, 24])], 'clip.mp4', { type: 'video/mp4' });

const imageConfig = (uploader: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  tools: { ...ALL_TOOLS, image: { class: Image, config: { compress: false, uploader, ...extra } } },
});

const videoConfig = (uploader: Record<string, unknown>): Record<string, unknown> => ({
  tools: { ...ALL_TOOLS, video: { class: Video, config: { uploader } } },
});

type Data = Record<string, unknown>;

/** The block's own save(): editor save() leaves out a media block with no url. */
const blockData = async (b: Booted, id: string): Promise<Data | undefined> => {
  const block = b.editor.blocks.getById(id) as { save: () => Promise<{ data: Data } | undefined> } | null;

  return (await block?.save())?.data;
};

const toolRoot = (b: Booted, id: string): HTMLElement => {
  const root = holderOf(b.root, id).querySelector<HTMLElement>('[data-blok-tool]');

  if (root === null) {
    throw new Error(`no tool root in ${id}`);
  }

  return root;
};

/** Settles until `check` holds, so a late upload write lands inside the gesture. */
const until = async (check: () => Promise<boolean> | boolean, what: string): Promise<void> => {
  for (let i = 0; i < 40; i++) {
    if (await check()) {
      return;
    }
    await settle();
  }
  throw new Error(`timed out waiting for ${what}`);
};

const pickFile = (b: Booted, id: string, file: File): void => {
  const input = toolRoot(b, id).querySelector<HTMLInputElement>('input[type="file"]');

  if (input === null) {
    throw new Error('no file input');
  }
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
};

const enterUrl = (b: Booted, id: string, url: string): void => {
  const root = toolRoot(b, id);
  const field = root.querySelector<HTMLInputElement>('input[type="url"]');
  const submit = root.querySelector<HTMLElement>('[data-action="submit-url"]');

  if (field === null || submit === null) {
    throw new Error('no url field');
  }
  field.value = url;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  submit.click();
};

interface TuneItem {
  name?: string;
  onActivate?: () => void;
  children?: { items?: TuneItem[] };
}

const toolTune = (b: Booted, id: string, name: string): TuneItem => {
  const block = b.editor.module.blockManager.getBlockById(id);
  const items = (block?.getTunes().toolTunes ?? []) as TuneItem[];
  const flat = items.flatMap(item => [item, ...(item.children?.items ?? [])]);
  const found = flat.find(item => item.name === name);

  if (found?.onActivate === undefined) {
    throw new Error(`no tune ${name}`);
  }

  return found;
};

const callTool = (b: Booted, id: string, method: string, arg: unknown): void => {
  (b.editor.blocks.getById(id) as { call: (m: string, p?: unknown) => void }).call(method, arg);
};

const update = async (b: Booted, id: string, data: Data): Promise<void> => {
  await (b.editor.blocks.update as (i: string, d: Data) => Promise<unknown>)(id, data);
};

describe('undo exactness: MEDIA part 1 (jsdom)', () => {
  let booted: Booted | null = null;
  const imgProto = HTMLImageElement.prototype;
  const savedComplete = Object.getOwnPropertyDescriptor(imgProto, 'complete');
  const savedNaturalWidth = Object.getOwnPropertyDescriptor(imgProto, 'naturalWidth');

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(blocks, config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // jsdom never loads images: a fresh <img> must not read as a broken one.
    Object.defineProperty(imgProto, 'complete', { configurable: true, get: () => false });
    Object.defineProperty(imgProto, 'naturalWidth', { configurable: true, get: () => 0 });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    window.localStorage.clear();
    if (savedComplete !== undefined) {
      Object.defineProperty(imgProto, 'complete', savedComplete);
    }
    if (savedNaturalWidth !== undefined) {
      Object.defineProperty(imgProto, 'naturalWidth', savedNaturalWidth);
    }
    vi.restoreAllMocks();
  });

  /**
   * A gesture meant to leave no undo step: saved and model stay as they were,
   * and one undo takes back the edit made before it.
   */
  const expectNoStep = async (b: Booted, prior: () => Promise<void>, gesture: () => Promise<void>): Promise<void> => {
    const fresh = await snapshot(b.editor, b.root);

    await prior();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const mid = await snapshot(b.editor, b.root);

    expect(mid.model, 'the prior edit changed nothing').not.toEqual(fresh.model);
    await gesture();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const post = await snapshot(b.editor, b.root);

    expect(post.saved, 'gesture: saved').toEqual(mid.saved);
    expect(post.model, 'gesture: model').toEqual(mid.model);

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(fresh.saved);
    expect(undone.model, 'undo: model').toEqual(fresh.model);
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

    b.editor.history.redo();
    const redone = await snapshot(b.editor, b.root);

    expect(redone.saved, 'redo: saved').toEqual(mid.saved);
    expect(redone.model, 'redo: model').toEqual(mid.model);
    expect(b.editor.history.canRedo(), 'redo: a phantom step remains above').toBe(false);
  };

  const editOut = async (b: Booted): Promise<void> => update(b, 'out', { text: 'outside edited' });

  // MEDIA-1: tracked fileName + derived url must be one step.
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-1 image file pick with upload (${ctx})`, async () => {
      const b = await boot(place(ctx, [EMPTY_IMG]), imageConfig({
        uploadByFile: (f: File) => Promise.resolve({ url: URL_A, fileName: f.name }),
      }));

      await expectExactUndo(b, async () => {
        pickFile(b, 'img', pngFile());
        await until(async () => (await blockData(b, 'img'))?.url === URL_A, 'upload');
      });
      expect(toolRoot(b, 'img').getAttribute('data-state')).toBe('empty');
      b.editor.history.redo();
      await settle();
      expect(toolRoot(b, 'img').getAttribute('data-state')).toBe('rendered');
      expect(await blockData(b, 'img')).toMatchObject({ url: URL_A, fileName: 'shot.png' });
    });
  }
  // MEDIA-2: the upload lands after the pick was undone; it must not reach the document.
  for (const ctx of ['top', 'toggle', 'table-cell']) {
    exactIt(`MEDIA-2 image upload pending while the pick is undone (${ctx})`, async () => {
      const job = deferred<{ url: string; fileName: string }>();
      const b = await boot(place(ctx, [EMPTY_IMG]), imageConfig({ uploadByFile: () => job.promise }));
      const before = await snapshot(b.editor, b.root);

      pickFile(b, 'img', pngFile());
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(after.model).not.toEqual(before.model);
      b.editor.history.undo();
      await settle();
      job.resolve({ url: URL_A, fileName: 'shot.png' });
      await settle();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.saved, 'undo: saved').toEqual(before.saved);
      expect(undone.model, 'undo: model').toEqual(before.model);
      expect(undone.dom, 'undo: dom').toEqual(before.dom);
      expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

      b.editor.history.redo();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved, 'redo: saved').toEqual(after.saved);
      expect(redone.model, 'redo: model').toEqual(after.model);

      b.editor.history.undo();
      const again = await snapshot(b.editor, b.root);

      expect(again.saved, 'undo after redo: saved').toEqual(before.saved);
      expect(again.model, 'undo after redo: model').toEqual(before.model);
      expect(again.dom, 'undo after redo: dom').toEqual(before.dom);
    });
  }

  // MEDIA-3: a failed pick nets to nothing and leaves no step.
  for (const ctx of ['top', 'toggle', 'column']) {
    exactIt(`MEDIA-3 image picked file fails to upload (${ctx})`, async () => {
      const b = await boot(place(ctx, [EMPTY_IMG]), imageConfig({ uploadByFile: () => Promise.reject(new Error('500')) }));

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await expectNoStep(b, () => editOut(b), async () => {
        pickFile(b, 'img', pngFile());
        await until(() => toolRoot(b, 'img').getAttribute('data-state') === 'error', 'error card');
      });
    });
  }

  // MEDIA-4: the failure reaches a block rebuilt by undo + redo of the pick.
  exactIt('MEDIA-4 image picked file fails after the block was rebuilt (top)', async () => {
    const job = deferred<never>();
    const b = await boot(place('top', [EMPTY_IMG]), imageConfig({ uploadByFile: () => job.promise }));
    const fresh = await snapshot(b.editor, b.root);

    await editOut(b);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const mid = await snapshot(b.editor, b.root);

    pickFile(b, 'img', pngFile());
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    b.editor.history.redo();
    await settle();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    job.reject(new Error('500'));
    await until(async () => (await blockData(b, 'img'))?.fileName === undefined, 'put-back');
    b.editor.module.yjsManager.stopCapturing();
    const post = await snapshot(b.editor, b.root);

    expect(post.saved, 'failure: saved').toEqual(mid.saved);
    expect(post.model, 'failure: model').toEqual(mid.model);
    b.editor.history.undo();
    await settle();
    const once = await snapshot(b.editor, b.root);

    expect(once.saved, 'one undo: saved').toEqual(fresh.saved);
    expect(once.model, 'one undo: model').toEqual(fresh.model);
    expect(b.editor.history.canUndo(), 'one undo: a phantom step remains').toBe(false);
  });

  // MEDIA-5: tracked url + derived upload result are one step.
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-5 image URL entered and uploaded by the host (${ctx})`, async () => {
      const b = await boot(place(ctx, [EMPTY_IMG]), imageConfig({
        uploadByUrl: () => Promise.resolve({ url: URL_B, variants: [{ url: URL_B, mimeType: 'image/png' }] }),
      }));

      await expectExactUndo(b, async () => {
        enterUrl(b, 'img', 'https://elsewhere.example.com/pic.png');
        await until(async () => (await blockData(b, 'img'))?.url === URL_B, 'upload');
      });
      expect(toolRoot(b, 'img').getAttribute('data-state')).toBe('empty');
    });
  }

  // MEDIA-6: a failed link upload puts back url and variants as derived data.
  for (const ctx of ['top', 'toggle']) {
    exactIt(`MEDIA-6 image entered URL fails after Replace, variants put back (${ctx})`, async () => {
      const withVariants: OutputBlockData = {
        id: 'img',
        type: 'image',
        data: { url: URL_A, variants: [{ url: URL_A, mimeType: 'image/png' }, { url: 'https://cdn.example.com/a.avif', mimeType: 'image/avif' }] },
      };
      const b = await boot(place(ctx, [withVariants]), imageConfig({ uploadByUrl: () => Promise.reject(new Error('404')) }));

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await expectNoStep(b, async () => {
        toolTune(b, 'img', 'image-replace').onActivate?.();
      }, async () => {
        enterUrl(b, 'img', 'https://elsewhere.example.com/pic.png');
        await until(() => toolRoot(b, 'img').getAttribute('data-state') === 'error', 'error card');
      });
    });
  }

  // MEDIA-16: first alignment adds the key; undo must remove it.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    exactIt(`MEDIA-16 image alignment from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'img', type: 'image', data: { url: URL_A } }]));

      const { after } = await expectExactUndo(b, () => {
        toolTune(b, 'img', 'image-alignment-left').onActivate?.();
      });

      expect(JSON.stringify(after.saved)).toContain('"alignment":"left"');
      expect(toolRoot(b, 'img').getAttribute('data-align')).toBe('center');
    });
  }

  // MEDIA-17: captionVisible absent -> false; undo must remove the key. An empty caption only opens, so it has text.
  for (const ctx of ['top', 'toggle', 'table-cell']) {
    exactIt(`MEDIA-17 image caption toggled from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'img', type: 'image', data: { url: URL_A, caption: 'Hi' } }]));

      const { after } = await expectExactUndo(b, () => {
        toolTune(b, 'img', 'image-caption').onActivate?.();
      });

      expect(JSON.stringify(after.saved)).toContain('"captionVisible":false');
      expect(toolRoot(b, 'img').getAttribute('data-caption')).toBe('on');
    });
  }

  // MEDIA-17: an empty caption only opens to be written. That is no document change and no step.
  exactIt('MEDIA-17 empty image caption opened from the block menu (top)', async () => {
    const b = await boot(place('top', [{ id: 'img', type: 'image', data: { url: URL_A } }]));
    const before = await snapshot(b.editor, b.root);

    toolTune(b, 'img', 'image-caption').onActivate?.();
    await settle();
    const after = await snapshot(b.editor, b.root);

    expect(after.saved, 'saved').toEqual(before.saved);
    expect(after.model, 'model').toEqual(before.model);
    expect(b.editor.history.canUndo(), 'no step').toBe(false);
  });

  // MEDIA-18: no UI caller (renderOverlay never calls onSize), so the tool method is called.
  for (const ctx of ['top', 'column']) {
    exactIt(`MEDIA-18 image size preset (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'img', type: 'image', data: { url: URL_A } }]));

      const { after } = await expectExactUndo(b, () => {
        callTool(b, 'img', 'setSize', 'sm');
      });

      expect(JSON.stringify(after.saved)).toContain('"size":"sm"');
      expect(toolRoot(b, 'img').getAttribute('data-size')).toBe('full');
    });
  }

  exactIt('MEDIA-19 image setFrame (top)', async () => {
    const b = await boot(place('top', [{ id: 'img', type: 'image', data: { url: URL_A } }]));

    const { after } = await expectExactUndo(b, () => {
      callTool(b, 'img', 'setFrame', 'border');
    });

    expect(JSON.stringify(after.saved)).toContain('"frame":"border"');
    expect(toolRoot(b, 'img').getAttribute('data-frame')).toBe('none');
  });

  exactIt('MEDIA-19 image setRounded (top)', async () => {
    const b = await boot(place('top', [{ id: 'img', type: 'image', data: { url: URL_A } }]));

    const { after } = await expectExactUndo(b, () => {
      callTool(b, 'img', 'setRounded', false);
    });

    expect(JSON.stringify(after.saved)).toContain('"rounded":false');
    expect(toolRoot(b, 'img').getAttribute('data-rounded')).toBe('on');
  });

  // MEDIA-20: url '' + variants undefined; fileName/caption stay.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    exactIt(`MEDIA-20 image Replace from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [{
        id: 'img',
        type: 'image',
        data: { url: URL_A, fileName: 'a.png', caption: 'cap', variants: [{ url: URL_A, mimeType: 'image/png' }] },
      }]));

      const { after } = await expectExactUndo(b, () => {
        toolTune(b, 'img', 'image-replace').onActivate?.();
      });

      expect(JSON.stringify(after.model)).not.toContain(URL_A);
      expect(toolRoot(b, 'img').getAttribute('data-state')).toBe('rendered');
    });
  }

  // MEDIA-24: Retry makes the put-back pick again; the late success joins it.
  for (const ctx of ['top', 'toggle']) {
    exactIt(`MEDIA-24 image Retry after a failed upload (${ctx})`, async () => {
      const calls = { n: 0 };
      const b = await boot(place(ctx, [EMPTY_IMG]), imageConfig({
        uploadByFile: (f: File) => {
          calls.n++;

          return calls.n === 1 ? Promise.reject(new Error('500')) : Promise.resolve({ url: URL_A, fileName: f.name });
        },
      }));

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      pickFile(b, 'img', pngFile());
      await until(() => toolRoot(b, 'img').getAttribute('data-state') === 'error', 'error card');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      await expectExactUndo(b, async () => {
        toolRoot(b, 'img').querySelector<HTMLElement>('[data-action="retry"]')?.click();
        await until(async () => (await blockData(b, 'img'))?.url === URL_A, 'retry upload');
      });

      // The card undo put back is a live failure: the save notice counts it and its Retry sends again.
      const failures = (b.editor.module as unknown as { mediaFailures: { list: () => Array<{ blockId: string }> } }).mediaFailures;

      expect(failures.list().map(f => f.blockId)).toEqual(['img']);
      toolRoot(b, 'img').querySelector<HTMLElement>('[data-action="retry"]')?.click();
      await until(async () => (await blockData(b, 'img'))?.url === URL_A, 'retry after undo');
      expect(calls.n).toBe(3);
    });
  }

  // MEDIA-25: delete from the overlay.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-25 image Delete from the overlay (${ctx})`, async () => {
      const b = await boot(place(ctx, [P('keep', 'keep'), { id: 'img', type: 'image', data: { url: URL_A, caption: 'cap' } }]));

      const { after } = await expectExactUndo(b, () => {
        toolRoot(b, 'img').querySelector<HTMLElement>('[data-action="delete"]')?.click();
      });

      expect(JSON.stringify(after.model)).not.toContain(URL_A);
    });
  }

  // MEDIA-26: video pick, tracked fileName + derived url/mimeType.
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-26 video file pick with upload (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'vid', type: 'video', data: { url: '' } }]), videoConfig({
        uploadByFile: (f: File) => Promise.resolve({ url: VIDEO_URL, fileName: f.name }),
      }));

      await expectExactUndo(b, async () => {
        pickFile(b, 'vid', mp4File());
        await until(async () => (await blockData(b, 'vid'))?.url === VIDEO_URL, 'upload');
      });
      expect(toolRoot(b, 'vid').querySelector('input[type="file"]')).not.toBeNull();
    });
  }

  // MEDIA-27: video link, tracked url + derived result; and its failure put-back.
  for (const ctx of ['top', 'toggle', 'table-cell']) {
    exactIt(`MEDIA-27 video URL entered and uploaded (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'vid', type: 'video', data: { url: '' } }]), videoConfig({
        uploadByUrl: () => Promise.resolve({ url: VIDEO_URL }),
      }));

      await expectExactUndo(b, async () => {
        enterUrl(b, 'vid', 'https://elsewhere.example.com/clip.mp4');
        await until(async () => (await blockData(b, 'vid'))?.url === VIDEO_URL, 'upload');
      });
    });

    exactIt(`MEDIA-27 video entered URL fails, no step (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'vid', type: 'video', data: { url: '' } }]), videoConfig({
        uploadByUrl: () => Promise.reject(new Error('404')),
      }));

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await expectNoStep(b, () => editOut(b), async () => {
        enterUrl(b, 'vid', 'https://elsewhere.example.com/clip.mp4');
        await until(() => toolRoot(b, 'vid').querySelector('[data-role="video-error"]') !== null, 'error');
      });
    });
  }

  // MEDIA-28: video failed pick, live and on a rebuilt block.
  exactIt('MEDIA-28 video picked file fails (live, top)', async () => {
    const b = await boot(place('top', [{ id: 'vid', type: 'video', data: { url: '' } }]), videoConfig({
      uploadByFile: () => Promise.reject(new Error('500')),
    }));

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expectNoStep(b, () => editOut(b), async () => {
      pickFile(b, 'vid', mp4File());
      await until(() => toolRoot(b, 'vid').querySelector('[data-role="video-error"]') !== null, 'error');
    });
  });

  exactIt('MEDIA-28 video picked file fails after the block was rebuilt (top)', async () => {
    const job = deferred<never>();
    const b = await boot(place('top', [{ id: 'vid', type: 'video', data: { url: '' } }]), videoConfig({
      uploadByFile: () => job.promise,
    }));
    const fresh = await snapshot(b.editor, b.root);

    await editOut(b);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const mid = await snapshot(b.editor, b.root);

    pickFile(b, 'vid', mp4File());
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    b.editor.history.redo();
    await settle();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    job.reject(new Error('500'));
    await until(async () => (await blockData(b, 'vid'))?.fileName === undefined, 'put-back');
    b.editor.module.yjsManager.stopCapturing();
    const post = await snapshot(b.editor, b.root);

    expect(post.saved, 'failure: saved').toEqual(mid.saved);
    expect(post.model, 'failure: model').toEqual(mid.model);
    b.editor.history.undo();
    await settle();
    const once = await snapshot(b.editor, b.root);

    expect(once.saved, 'one undo: saved').toEqual(fresh.saved);
    expect(once.model, 'one undo: model').toEqual(fresh.model);
    expect(b.editor.history.canUndo(), 'one undo: a phantom step remains').toBe(false);
  });
  // MEDIA-27: the failure put-back after a Replace that cleared the video's url.
  exactIt('MEDIA-27 video entered URL fails after Replace (top)', async () => {
    const b = await boot(place('top', [{ id: 'vid', type: 'video', data: { url: VIDEO_URL } }]), videoConfig({
      uploadByUrl: () => Promise.reject(new Error('404')),
    }));

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expectNoStep(b, async () => {
      toolTune(b, 'vid', 'video-replace').onActivate?.();
    }, async () => {
      enterUrl(b, 'vid', 'https://elsewhere.example.com/clip.mp4');
      await until(() => toolRoot(b, 'vid').querySelector('[data-role="video-error"]') !== null, 'error');
    });
  });
});
