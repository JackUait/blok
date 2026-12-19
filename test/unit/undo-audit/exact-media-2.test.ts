import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, sleep, snapshot, type Booted, type Snapshot,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area MEDIA, part 2 (jsdom half): video, audio, file, bookmark and embed
 * writes that Blok owns, in the containers each block can live in.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** A real press: the gesture starts on pointerdown, and mousedown clears the block selection. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

/** Clicks the newest row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const findRow = (): HTMLElement | undefined =>
    Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  const openMore = async (): Promise<HTMLElement | undefined> => {
    const more = document.querySelector<HTMLElement>('[data-blok-item-name="more-options"]');

    if (more === null) {
      return undefined;
    }
    press(more);
    await settle();

    return findRow();
  };

  const row = findRow() ?? await openMore();

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const openMenu = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
};

/** Undo of a menu step selects the block in navigation mode; start from that state too. */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

/** The block's own control matching `selector`, not one inside a nested child. */
const ownControl = <T extends HTMLElement = HTMLElement>(b: Booted, id: string, selector: string): T => {
  const holder = holderOf(b.root, id);
  const el = Array.from(holder.querySelectorAll<T>(selector)).find(c => c.closest('[data-blok-id]') === holder);

  if (el === undefined) {
    throw new Error(`no ${selector} in ${id}`);
  }

  return el;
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

type SavedBlock = { id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const savedOf = (s: Snapshot): SavedBlock[] => s.saved as SavedBlock[];
const dataOf = (s: Snapshot, id: string): Record<string, unknown> | undefined => savedOf(s).find(bl => bl.id === id)?.data;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}

const deferred = <T>(): Deferred<T> => {
  const out = {} as Deferred<T>;

  out.promise = new Promise<T>((res, rej) => {
    out.resolve = res;
    out.reject = rej;
  });

  return out;
};

const pickFile = (b: Booted, id: string, file: File): void => {
  const input = ownControl<HTMLInputElement>(b, id, 'input[type="file"][data-blok-testid="file-input"]');

  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

/** The shared media link field: type the link, then press its own Add button. */
const submitLink = (b: Booted, id: string, url: string): void => {
  const input = ownControl<HTMLInputElement>(b, id, 'input[type="url"]');

  input.value = url;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  ownControl(b, id, '[data-action="submit-url"]').click();
};

const tool = (name: string, config: Record<string, unknown>): Record<string, unknown> =>
  ({ tools: { ...ALL_TOOLS, [name]: { class: (ALL_TOOLS as Record<string, unknown>)[name], config } } });

const VIDEO_URL = 'https://cdn.example.com/clip.mp4';
const AUDIO_URL = 'https://cdn.example.com/song.mp3';
const FILE_URL = 'https://cdn.example.com/report.pdf';

/** jsdom's <video> reports 0x0: give the live element a size and fire loadedmetadata. */
const fireMetadata = (b: Booted, id: string, w: number, h: number): void => {
  const video = ownControl<HTMLVideoElement>(b, id, 'video');

  Object.defineProperty(video, 'videoWidth', { configurable: true, value: w });
  Object.defineProperty(video, 'videoHeight', { configurable: true, value: h });
  video.dispatchEvent(new Event('loadedmetadata'));
};

const waitFor = async (check: () => boolean | Promise<boolean>, tries = 60): Promise<void> => {
  for (let i = 0; i < tries; i++) {
    if (await check()) {
      return;
    }
    await sleep(10);
  }
  throw new Error('condition never held');
};

const FIVE = ['top', 'toggle', 'column', 'table-cell', 'tab'];

describe('undo exactness: MEDIA part 2 (jsdom)', () => {
  let booted: Booted | null = null;
  const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(blocks, config);

    return booted;
  };

  /** The audio caption collapses on a 360 ms timer unless motion is reduced. */
  const reduceMotion = (): void => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // jsdom has none; a press on a menu row reaches the rectangle selection.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    window.localStorage.clear();
    Reflect.deleteProperty(document, 'elementFromPoint');
    if (originalMatchMedia === undefined) {
      Reflect.deleteProperty(window, 'matchMedia');
    } else {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia);
    }
    vi.restoreAllMocks();
  });

  // ---------------------------------------------------------------- video

  for (const ctx of ['top', 'column']) {
    exactIt(`MEDIA-30 video aspect ratio from metadata is derived, no undo step [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'video', data: { url: VIDEO_URL } }]));

      fireMetadata(b, 'm', 640, 480);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(dataOf(after, 'm')?.aspectRatio).toBe('640 / 480');
      expect(b.editor.history.canUndo(), 'derived metadata made an undo step').toBe(false);
    });

    exactIt(`MEDIA-30 video aspect ratio joins the step that entered the link [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'video', data: { url: '' } }]), tool('video', {
        uploader: { uploadByUrl: (url: string) => Promise.resolve({ url }) },
      }));

      const { after } = await expectExactUndo(b, async () => {
        submitLink(b, 'm', VIDEO_URL);
        await settle();
        fireMetadata(b, 'm', 640, 480);
      });

      expect(dataOf(after, 'm')?.aspectRatio).toBe('640 / 480');
    });
  }

  exactIt('MEDIA-31 video background mp4 variant lands in the pick step', async () => {
    const convert = vi.fn(async () => [{ file: new Blob(['mp4'], { type: 'video/mp4' }), mimeType: 'video/mp4' }]);
    const b = await boot(place('top', [{ id: 'm', type: 'video', data: { url: '' } }]), {
      ...tool('video', { uploader: { uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name }) } }),
      media: { formats: { video: ['mp4'] }, convert },
    });

    const { after } = await expectExactUndo(b, async () => {
      pickFile(b, 'm', new File(['webm'], 'clip.webm', { type: 'video/webm' }));
      await waitFor(async () => ((await b.editor.save()).blocks.find(bl => bl.id === 'm')?.data as { url?: string } | undefined)?.url === 'https://cdn.example.com/clip.mp4');
    });

    expect(convert).toHaveBeenCalled();
    expect(dataOf(after, 'm')).toMatchObject({ url: 'https://cdn.example.com/clip.mp4', mimeType: 'video/mp4', fileName: 'clip.mp4' });
  });

  exactIt('MEDIA-31 video variant that lands after the pick was undone writes nothing', async () => {
    const held = deferred<Array<{ file: Blob; mimeType: string }>>();
    const b = await boot(place('top', [{ id: 'm', type: 'video', data: { url: '' } }]), {
      ...tool('video', { uploader: { uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name }) } }),
      media: { formats: { video: ['mp4'] }, convert: () => held.promise },
    });
    const before = await snapshot(b.editor, b.root);

    pickFile(b, 'm', new File(['webm'], 'clip.webm', { type: 'video/webm' }));
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    held.resolve([{ file: new Blob(['mp4'], { type: 'video/mp4' }), mimeType: 'video/mp4' }]);
    await settle();
    await settle();
    const now = await snapshot(b.editor, b.root);

    expect(now.saved).toEqual(before.saved);
    expect(now.model).toEqual(before.model);
    expect(now.dom).toEqual(before.dom);
    expect(b.editor.history.canRedo(), 'a late variant cleared redo').toBe(true);
  });

  exactIt('MEDIA-31 video variant that lands after a later edit joins the pick step, not the later edit', async () => {
    const held = deferred<Array<{ file: Blob; mimeType: string }>>();
    const b = await boot(place('top', [{ id: 'm', type: 'video', data: { url: '' } }]), {
      ...tool('video', { uploader: { uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name }) } }),
      media: { formats: { video: ['mp4'] }, convert: () => held.promise },
    });
    const before = await snapshot(b.editor, b.root);

    pickFile(b, 'm', new File(['webm'], 'clip.webm', { type: 'video/webm' }));
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await (b.editor.blocks as unknown as { update: (id: string, data: unknown) => Promise<unknown> }).update('out', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    held.resolve([{ file: new Blob(['mp4'], { type: 'video/mp4' }), mimeType: 'video/mp4' }]);
    await waitFor(async () => ((await b.editor.save()).blocks.find(bl => bl.id === 'm')?.data as { url?: string } | undefined)?.url === 'https://cdn.example.com/clip.mp4');
    await settle();
    b.editor.module.yjsManager.stopCapturing();

    b.editor.history.undo();
    await settle();
    const first = await snapshot(b.editor, b.root);

    expect(dataOf(first, 'm'), 'undo of the later edit dropped the variant').toMatchObject({ url: 'https://cdn.example.com/clip.mp4', mimeType: 'video/mp4', fileName: 'clip.mp4' });
    expect(JSON.stringify(dataOf(first, 'out'))).not.toContain('edited');

    b.editor.history.undo();
    await settle();
    const second = await snapshot(b.editor, b.root);

    expect(second.saved, 'second undo: saved').toEqual(before.saved);
    expect(second.model, 'second undo: model').toEqual(before.model);
    expect(second.dom, 'second undo: dom').toEqual(before.dom);
    expect(b.editor.history.canUndo(), 'a phantom step remains').toBe(false);
  });

  const VIDEO_TUNES: Array<{ name: string; rows: string[]; data?: Record<string, unknown> }> = [
    { name: 'alignment', rows: ['video-alignment', 'video-alignment-left'] },
    { name: 'caption off', rows: ['video-caption'], data: { caption: 'Hello' } },
    { name: 'autoplay on', rows: ['video-autoplay'] },
    { name: 'autoplay off', rows: ['video-autoplay'], data: { autoplay: true } },
    { name: 'loop on', rows: ['video-loop'] },
    { name: 'loop off', rows: ['video-loop'], data: { loop: true } },
    { name: 'hide controls', rows: ['video-hide-controls'] },
    { name: 'show controls', rows: ['video-hide-controls'], data: { hideControls: true } },
  ];

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    for (const tune of VIDEO_TUNES) {
      exactIt(`MEDIA-34 video block menu ${tune.name} [${ctx}]`, async () => {
        const b = await boot(place(ctx, [{ id: 'm', type: 'video', data: { url: VIDEO_URL, ...tune.data } }]));

        await escapeSelect(b, 'm');
        const { before, after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'm');
          for (const row of tune.rows) {
            await pick(row);
          }
        });

        expect(savedOf(after).find(bl => bl.id === 'm')).not.toEqual(savedOf(before).find(bl => bl.id === 'm'));
      });
    }
  }

  exactIt('MEDIA-35 video player gear Loop clears the saved loop', async () => {
    const b = await boot(place('top', [{ id: 'm', type: 'video', data: { url: VIDEO_URL, loop: true } }]));

    const { after } = await expectExactUndo(b, () => {
      ownControl(b, 'm', '[data-action="loop"]').click();
    });

    expect(dataOf(after, 'm')?.loop).toBeUndefined();
  });

  for (const ctx of ['top', 'table-cell']) {
    exactIt(`MEDIA-36 video Replace empties the block [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'video', data: { url: VIDEO_URL, fileName: 'clip.mp4', caption: 'Cap' } }]));

      await escapeSelect(b, 'm');
      const { before, after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'm');
        await pick('video-replace');
      });

      expect(savedOf(after).find(bl => bl.id === 'm')).not.toEqual(savedOf(before).find(bl => bl.id === 'm'));
    });
  }

  // The running job shows "Converting… 0%" before Replace; Replace aborts it, so the rebuilt
  // block rightly shows no progress after undo. Only the document is compared here.
  exactIt('MEDIA-36 video Replace during a conversion: the aborted job writes nothing after undo', async () => {
    const held = deferred<Array<{ file: Blob; mimeType: string }>>();
    const b = await boot(place('top', [{ id: 'm', type: 'video', data: { url: '' } }]), {
      ...tool('video', { uploader: { uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name }) } }),
      media: { formats: { video: ['mp4'] }, convert: () => held.promise },
    });

    pickFile(b, 'm', new File(['webm'], 'clip.webm', { type: 'video/webm' }));
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await escapeSelect(b, 'm');
    const before = await snapshot(b.editor, b.root);

    await openMenu(b, 'm');
    await pick('video-replace');
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(dataOf(after, 'm')).toBeUndefined();
    b.editor.history.undo();
    await settle();
    held.resolve([{ file: new Blob(['mp4'], { type: 'video/mp4' }), mimeType: 'video/mp4' }]);
    await settle();
    await settle();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(before.saved);
    expect(undone.model, 'undo: model').toEqual(before.model);
    expect(b.editor.history.canRedo(), 'undo: redo stack lost').toBe(true);
    b.editor.history.redo();
    await settle();
    const redone = await snapshot(b.editor, b.root);

    expect(redone.saved, 'redo: saved').toEqual(after.saved);
    expect(redone.model, 'redo: model').toEqual(after.model);
  });

  // ---------------------------------------------------------------- audio

  const audioUploads = (): Record<string, unknown> => tool('audio', {
    uploader: {
      uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name }),
      uploadByUrl: (url: string) => Promise.resolve({ url: `${url}?stored` }),
    },
  });

  for (const ctx of FIVE) {
    exactIt(`MEDIA-37 audio pick a file [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'audio', data: { url: '' } }]), audioUploads());

      const { after } = await expectExactUndo(b, async () => {
        pickFile(b, 'm', new File(['x'], 'song.mp3', { type: 'audio/mpeg' }));
        await settle();
      });

      expect(dataOf(after, 'm')).toMatchObject({ url: 'https://cdn.example.com/song.mp3', fileName: 'song.mp3' });
    });
  }

  exactIt('MEDIA-37 audio picked file that fails to upload nets to nothing', async () => {
    const b = await boot(place('top', [{ id: 'm', type: 'audio', data: { url: '' } }]), tool('audio', {
      uploader: { uploadByFile: () => Promise.reject(new Error('500')) },
    }));
    const before = await snapshot(b.editor, b.root);

    pickFile(b, 'm', new File(['x'], 'song.mp3', { type: 'audio/mpeg' }));
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(after.saved).toEqual(before.saved);
    expect(after.model).toEqual(before.model);
    expect(b.editor.history.canUndo(), 'a failed pick left an undo step').toBe(false);
  });

  for (const ctx of ['top', 'table-cell']) {
    exactIt(`MEDIA-39 audio enter a link [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'audio', data: { url: '' } }]), audioUploads());

      const { after } = await expectExactUndo(b, async () => {
        submitLink(b, 'm', AUDIO_URL);
        await settle();
      });

      expect(dataOf(after, 'm')?.url).toBe(`${AUDIO_URL}?stored`);
    });

    exactIt(`MEDIA-39 audio link that fails to upload puts the old link back [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'audio', data: { url: '' } }]), tool('audio', {
        uploader: { uploadByUrl: () => Promise.reject(new Error('404')) },
      }));
      const before = await snapshot(b.editor, b.root);

      submitLink(b, 'm', AUDIO_URL);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(after.saved).toEqual(before.saved);
      expect(after.model).toEqual(before.model);
      expect(b.editor.history.canUndo(), 'a failed link left an undo step').toBe(false);
    });
  }

  exactIt('MEDIA-41 audio player loop button', async () => {
    const b = await boot(place('top', [{ id: 'm', type: 'audio', data: { url: AUDIO_URL } }]));

    const { after } = await expectExactUndo(b, () => {
      ownControl(b, 'm', '[data-role="audio-loop"]').click();
    });

    expect(dataOf(after, 'm')?.loop).toBe(true);
  });

  const AUDIO_TUNES: Array<{ name: string; rows: string[]; data?: Record<string, unknown> }> = [
    { name: 'alignment', rows: ['audio-alignment', 'audio-alignment-left'] },
    { name: 'caption off clears text', rows: ['audio-caption'], data: { caption: 'Liner', captionVisible: true } },
    { name: 'caption on', rows: ['audio-caption'] },
    { name: 'compact on', rows: ['audio-compact'] },
    { name: 'compact off', rows: ['audio-compact'], data: { compact: true } },
    { name: 'loop on', rows: ['audio-loop'] },
    { name: 'loop off', rows: ['audio-loop'], data: { loop: true } },
    { name: 'replace', rows: ['audio-replace'], data: { fileName: 'song.mp3' } },
  ];

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    for (const tune of AUDIO_TUNES) {
      exactIt(`MEDIA-42 audio block menu ${tune.name} [${ctx}]`, async () => {
        reduceMotion();
        const b = await boot(place(ctx, [{ id: 'm', type: 'audio', data: { url: AUDIO_URL, ...tune.data } }]));

        await escapeSelect(b, 'm');
        const { before, after } = await expectExactUndo(b, async () => {
          await openMenu(b, 'm');
          for (const row of tune.rows) {
            await pick(row);
          }
        });

        expect(savedOf(after).find(bl => bl.id === 'm')).not.toEqual(savedOf(before).find(bl => bl.id === 'm'));
      });
    }
  }

  exactIt('MEDIA-44 audio Remove cover', async () => {
    const b = await boot(place('top', [{ id: 'm', type: 'audio', data: { url: AUDIO_URL, coverUrl: 'https://cdn.example.com/cover.png' } }]));

    await escapeSelect(b, 'm');
    const { after } = await expectExactUndo(b, async () => {
      await openMenu(b, 'm');
      await pick('audio-cover-remove');
    });

    expect(dataOf(after, 'm')?.coverUrl).toBeUndefined();
  });

  // ---------------------------------------------------------------- file

  const fileUploads = (): Record<string, unknown> => tool('file', {
    uploader: {
      uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name, size: 1234, mimeType: f.type }),
      uploadByUrl: (url: string) => Promise.resolve({ url, size: 99 }),
    },
  });

  for (const ctx of FIVE) {
    exactIt(`MEDIA-45 file pick a non-media file [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: '' } }]), fileUploads());

      const { after } = await expectExactUndo(b, async () => {
        pickFile(b, 'm', new File(['%PDF'], 'report.pdf', { type: 'application/pdf' }));
        await settle();
      });

      expect(dataOf(after, 'm')).toMatchObject({ url: FILE_URL, fileName: 'report.pdf', size: 1234, mimeType: 'application/pdf' });
    });
  }

  for (const ctx of FIVE) {
    for (const kind of [{ name: 'image', file: new File(['png'], 'a.png', { type: 'image/png' }) }, { name: 'video', file: new File(['mp4'], 'a.mp4', { type: 'video/mp4' }) }]) {
      exactIt(`MEDIA-46 file picked ${kind.name} file becomes a ${kind.name} block [${ctx}]`, async () => {
        const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: '' } }]), fileUploads());

        const { after } = await expectExactUndo(b, async () => {
          pickFile(b, 'm', kind.file);
          await settle();
        });

        expect(savedOf(after).some(bl => bl.type === kind.name)).toBe(true);
        expect(savedOf(after).some(bl => bl.type === 'file')).toBe(false);
      });
    }
  }

  for (const ctx of ['top', 'table-cell']) {
    exactIt(`MEDIA-47 file enter a link [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: '' } }]), fileUploads());

      const { after } = await expectExactUndo(b, async () => {
        submitLink(b, 'm', FILE_URL);
        await settle();
      });

      expect(dataOf(after, 'm')).toMatchObject({ url: FILE_URL, size: 99 });
    });

    exactIt(`MEDIA-47 file link ending .png becomes an image block [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: '' } }]), fileUploads());

      const { after } = await expectExactUndo(b, async () => {
        submitLink(b, 'm', 'https://cdn.example.com/a.png');
        await settle();
      });

      expect(savedOf(after).some(bl => bl.type === 'image')).toBe(true);
    });

    exactIt(`MEDIA-47 file link that fails to upload puts the old link back [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: '' } }]), tool('file', {
        uploader: { uploadByUrl: () => Promise.reject(new Error('404')) },
      }));
      const before = await snapshot(b.editor, b.root);

      submitLink(b, 'm', FILE_URL);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(after.saved).toEqual(before.saved);
      expect(after.model).toEqual(before.model);
      expect(b.editor.history.canUndo(), 'a failed link left an undo step').toBe(false);
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    exactIt(`MEDIA-49 file caption toggle on [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: FILE_URL, fileName: 'report.pdf' } }]));

      await escapeSelect(b, 'm');
      const { before, after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'm');
        await pick('file-caption');
      });

      expect(savedOf(after).find(bl => bl.id === 'm')).not.toEqual(savedOf(before).find(bl => bl.id === 'm'));
    });

    exactIt(`MEDIA-49 file Replace empties the block [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'file', data: { url: FILE_URL, fileName: 'report.pdf', caption: 'Cap' } }]));

      await escapeSelect(b, 'm');
      const { before, after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'm');
        await pick('file-replace');
      });

      expect(savedOf(after).find(bl => bl.id === 'm')).not.toEqual(savedOf(before).find(bl => bl.id === 'm'));
    });
  }

  exactIt('MEDIA-49 file error card Replace after a failed link writes no step over the old url', async () => {
    const b = await boot(place('top', [{ id: 'm', type: 'file', data: { url: '' } }]), tool('file', {
      uploader: { uploadByUrl: () => Promise.reject(new Error('404')) },
    }));
    const before = await snapshot(b.editor, b.root);

    submitLink(b, 'm', FILE_URL);
    await settle();
    ownControl(b, 'm', '[data-role="file-error"] [data-action="replace"]').click();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(after.saved).toEqual(before.saved);
    expect(after.model).toEqual(before.model);
    expect(b.editor.history.canUndo(), 'Replace on an error card left a no-op undo step').toBe(false);
  });

  // ---------------------------------------------------------------- bookmark

  const BOOKMARK_URL = 'https://example.com/article';
  const UNFURL = { success: 1, link: BOOKMARK_URL, meta: { title: 'Stubbed Title', description: 'Desc', domain: 'example.com' } };
  const bookmarkConfig = (): Record<string, unknown> => tool('bookmark', { endpoint: 'https://unfurl.test/__unfurl' });
  const unfurlResponse = (): Response => new Response(JSON.stringify(UNFURL), { status: 200, headers: { 'Content-Type': 'application/json' } });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-50 bookmark type a link, preview lands [${ctx}]`, async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(unfurlResponse()));
      const b = await boot(place(ctx, [{ id: 'm', type: 'bookmark', data: { url: '' } }]), bookmarkConfig());

      const { after } = await expectExactUndo(b, async () => {
        submitLink(b, 'm', BOOKMARK_URL);
        await settle();
      });

      expect(dataOf(after, 'm')).toMatchObject({ url: BOOKMARK_URL, title: 'Stubbed Title' });
    });
  }

  exactIt('MEDIA-52 bookmark preview that lands after the link was undone writes nothing', async () => {
    const held = deferred<Response>();

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => held.promise);
    const b = await boot(place('top', [{ id: 'm', type: 'bookmark', data: { url: '' } }]), bookmarkConfig());
    const before = await snapshot(b.editor, b.root);

    submitLink(b, 'm', BOOKMARK_URL);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    held.resolve(unfurlResponse());
    await settle();
    await settle();
    const now = await snapshot(b.editor, b.root);

    expect(now.saved, 'undo: saved').toEqual(before.saved);
    expect(now.model, 'undo: model').toEqual(before.model);
    expect(now.dom, 'undo: dom').toEqual(before.dom);
  });

  exactIt('MEDIA-53 bookmark redo of a link whose preview never landed refetches, and one undo removes it all', async () => {
    const held = deferred<Response>();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => held.promise);
    const b = await boot(place('top', [{ id: 'm', type: 'bookmark', data: { url: '' } }]), bookmarkConfig());
    const before = await snapshot(b.editor, b.root);

    submitLink(b, 'm', BOOKMARK_URL);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    // The first fetch never answers; the replay asks again.
    fetchSpy.mockImplementation(() => Promise.resolve(unfurlResponse()));
    b.editor.history.redo();
    await settle();
    await settle();
    const redone = await snapshot(b.editor, b.root);

    expect(dataOf(redone, 'm')).toMatchObject({ url: BOOKMARK_URL, title: 'Stubbed Title' });
    expect(b.editor.history.canRedo(), 'the refetched preview cleared redo').toBe(false);

    b.editor.history.undo();
    await settle();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(before.saved);
    expect(undone.model, 'undo: model').toEqual(before.model);
    expect(undone.dom, 'undo: dom').toEqual(before.dom);
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
    expect(b.editor.history.canRedo(), 'undo: redo stack lost').toBe(true);

    b.editor.history.redo();
    await settle();
    await settle();
    const again = await snapshot(b.editor, b.root);

    expect(again.saved, 'redo: saved').toEqual(redone.saved);
    expect(again.model, 'redo: model').toEqual(redone.model);
    expect(again.dom, 'redo: dom').toEqual(redone.dom);
    held.resolve(unfurlResponse());
  });

  // ---------------------------------------------------------------- embed

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab']) {
    exactIt(`MEDIA-58 embed submit a YouTube link in the empty form [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'm', type: 'embed', data: {} }]));

      const { after } = await expectExactUndo(b, async () => {
        const input = ownControl<HTMLInputElement>(b, 'm', '[data-role="embed-url-input"]');

        input.value = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
      });

      expect(dataOf(after, 'm')).toMatchObject({ service: 'youtube' });
    });
  }
});
