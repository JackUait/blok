import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Audio, File as FileTool, Image, Video } from '../../../src/tools';
import { ALL_TOOLS, bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/** How an upload ends must not depend on how long the saves of its block take. */

const MEDIA = [
  { name: 'image', class: Image, file: new File(['png'], 'a.png', { type: 'image/png' }) },
  { name: 'video', class: Video, file: new File(['mp4'], 'a.mp4', { type: 'video/mp4' }) },
  { name: 'audio', class: Audio, file: new File(['mp3'], 'a.mp3', { type: 'audio/mpeg' }) },
  { name: 'file', class: FileTool, file: new File(['pdf'], 'a.pdf', { type: 'application/pdf' }) },
];
/** Milliseconds of each save, in turn. 0 answers at once. */
const SAVES = [[0], [2], [6, 0], [0, 6], [6, 0, 0], [0, 6, 2]];

interface Job { resolve: (value: { url: string }) => void; reject: (error: Error) => void }

const state: { booted: Booted | null } = { booted: null };

const open = async (media: typeof MEDIA[number], times: number[]): Promise<{ b: Booted; jobs: Job[]; pick: () => void }> => {
  const jobs: Job[] = [];
  const uploadByFile = (): Promise<{ url: string }> => new Promise((resolve, reject) => {
    jobs.push({ resolve, reject });
  });
  const b = await bootExact([P('keep', 'keep'), { id: 'm', type: media.name, data: { url: '' } }, P('out', 'outside')], {
    tools: { ...ALL_TOOLS, [media.name]: { class: media.class, config: { compress: false, uploader: { uploadByFile } } } },
  });

  state.booted = b;
  const proto = media.class.prototype as { save: (content: HTMLElement) => unknown };
  const save = proto.save;
  const count = { saves: 0 };

  vi.spyOn(proto, 'save').mockImplementation(function slow(this: unknown, content: HTMLElement) {
    const data = save.call(this, content);
    const time = times[count.saves++ % times.length];

    return time === 0 ? data : new Promise((resolve) => {
      setTimeout(() => resolve(data), time);
    });
  });
  const pick = (): void => {
    const input = holderOf(b.root, 'm').querySelector<HTMLInputElement>('input[type="file"]');

    if (input === null) {
      throw new Error('no file input');
    }
    Object.defineProperty(input, 'files', { configurable: true, value: [media.file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  return { b, jobs, pick };
};

const undoAll = async (b: Booted): Promise<void> => {
  for (let steps = 0; b.editor.history.canUndo() && steps < 20; steps++) {
    b.editor.history.undo();
    await settle();
  }
};

describe('an upload that ends while saves of its block run', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await state.booted?.destroy();
    state.booted = null;
    vi.restoreAllMocks();
  });

  for (const media of MEDIA) {
    for (const times of SAVES) {
      const title = `${media.name}, saves of ${times.join(', ')} ms`;

      it(`a failed pick leaves no undo step (${title})`, async () => {
        const { b, jobs, pick } = await open(media, times);
        const before = await snapshot(b.editor, b.root);

        pick();
        await vi.waitFor(() => expect(jobs).toHaveLength(1));
        jobs[0].reject(new Error('500'));
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const after = await snapshot(b.editor, b.root);

        expect(after.saved).toEqual(before.saved);
        expect(after.model).toEqual(before.model);
        expect(b.editor.history.canUndo()).toBe(false);
      });

      it(`undo takes back a finished pick whole (${title})`, async () => {
        const { b, jobs, pick } = await open(media, times);
        const before = await snapshot(b.editor, b.root);

        pick();
        await vi.waitFor(() => expect(jobs).toHaveLength(1));
        jobs[0].resolve({ url: `https://cdn.example.com/${media.file.name}` });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const after = await snapshot(b.editor, b.root);

        expect(JSON.stringify(after.saved)).toContain(media.file.name);
        b.editor.history.undo();
        await settle();
        const undone = await snapshot(b.editor, b.root);

        expect(undone.saved).toEqual(before.saved);
        expect(undone.model).toEqual(before.model);
        expect(b.editor.history.canUndo()).toBe(false);
      });

      it(`undo restores a block deleted during its upload, which then fails (${title})`, async () => {
        const { b, jobs, pick } = await open(media, times);
        const before = await snapshot(b.editor, b.root);

        pick();
        await vi.waitFor(() => expect(jobs).toHaveLength(1));
        await (b.editor.blocks.delete as (index: number) => Promise<void>)(1);
        jobs[0].reject(new Error('500'));
        await settle();
        const gone = await snapshot(b.editor, b.root);

        expect(JSON.stringify(gone.model)).not.toContain(`"${media.name}"`);
        await undoAll(b);
        const undone = await snapshot(b.editor, b.root);

        expect(undone.saved).toEqual(before.saved);
        expect(undone.model).toEqual(before.model);
      });
    }
  }
});
