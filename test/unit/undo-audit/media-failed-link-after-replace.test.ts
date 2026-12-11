import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { Image, Video } from '../../../src/tools';
import { ALL_TOOLS, bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Replace clears a media block's url. A link entered after it fails, and the
 * failure puts the cleared url back, leaving no undo step. The next undo is
 * the Replace: it must bring the old url back, not leave the block empty.
 */

interface TuneItem {
  name?: string;
  onActivate?: () => void;
  children?: { items?: TuneItem[] };
}

const toolRoot = (b: Booted, id: string): HTMLElement => {
  const root = holderOf(b.root, id).querySelector<HTMLElement>('[data-blok-tool]');

  if (root === null) {
    throw new Error(`no tool root in ${id}`);
  }

  return root;
};

const replace = (b: Booted, id: string, name: string): void => {
  const items = (b.editor.module.blockManager.getBlockById(id)?.getTunes().toolTunes ?? []) as TuneItem[];
  const found = items.flatMap(item => [item, ...(item.children?.items ?? [])]).find(item => item.name === name);

  if (found?.onActivate === undefined) {
    throw new Error(`no tune ${name}`);
  }
  found.onActivate();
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

const until = async (check: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 40; i++) {
    if (check()) {
      return;
    }
    await settle();
  }
  throw new Error(`timed out waiting for ${what}`);
};

const IMAGE: OutputBlockData = {
  id: 'm',
  type: 'image',
  data: { url: 'https://cdn.example.com/a.png', variants: [{ url: 'https://cdn.example.com/a.avif', mimeType: 'image/avif' }] },
};
const VIDEO: OutputBlockData = { id: 'm', type: 'video', data: { url: 'https://cdn.example.com/clip.mp4' } };

const CASES = [
  {
    name: 'image',
    block: IMAGE,
    tools: { ...ALL_TOOLS, image: { class: Image, config: { compress: false, uploader: { uploadByUrl: () => Promise.reject(new Error('404')) } } } },
    tune: 'image-replace',
    failed: (b: Booted) => toolRoot(b, 'm').getAttribute('data-state') === 'error',
  },
  {
    name: 'video',
    block: VIDEO,
    tools: { ...ALL_TOOLS, video: { class: Video, config: { uploader: { uploadByUrl: () => Promise.reject(new Error('404')) } } } },
    tune: 'video-replace',
    failed: (b: Booted) => toolRoot(b, 'm').querySelector('[data-role="video-error"]') !== null,
  },
];

describe('undo of Replace after a failed link', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  for (const c of CASES) {
    it(`brings the ${c.name} url back`, async () => {
      const b = await bootExact([c.block, P('out', 'outside')], { tools: c.tools });

      booted = b;
      const fresh = await snapshot(b.editor, b.root);

      replace(b, 'm', c.tune);
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const mid = await snapshot(b.editor, b.root);

      enterUrl(b, 'm', 'https://elsewhere.example.com/file');
      await until(() => c.failed(b), 'the error card');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      b.editor.history.undo();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.model, 'undo: model').toEqual(fresh.model);
      expect(undone.saved, 'undo: saved').toEqual(fresh.saved);
      expect(b.editor.history.canUndo()).toBe(false);

      b.editor.history.redo();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.model, 'redo: model').toEqual(mid.model);

      b.editor.history.undo();
      expect((await snapshot(b.editor, b.root)).model, 'undo after redo: model').toEqual(fresh.model);
    });
  }
});
