import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, P, settle, type Booted } from './helpers/exactness';

/**
 * With no uploader, an image, video or audio block shows its file from a `blob:` url.
 * Undo can bring a removed block back, so removing it must not revoke that
 * url: the restored block would show a broken file.
 */

describe('local media url after the block is removed', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  for (const type of ['image', 'video']) {
    it(`keeps the ${type}'s blob url alive for undo`, async () => {
      const url = `blob:https://test/${type}-local`;
      const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      const b = await bootExact([P('keep', 'keep'), { id: 'm', type, data: { url } }]);

      booted = b;
      await (b.editor.blocks.delete as (index: number) => Promise<void>)(1);
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      expect(revoke).not.toHaveBeenCalledWith(url);

      b.editor.history.undo();
      await settle();
      const saved = await b.editor.save();

      expect(saved.blocks.find(block => block.id === 'm')?.data).toMatchObject({ url });
      expect(revoke).not.toHaveBeenCalledWith(url);
    });
  }

  it('keeps the audio and cover blob urls alive for undo', async () => {
    const url = 'blob:https://test/audio-local';
    const coverUrl = 'blob:https://test/cover-local';
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const b = await bootExact([P('keep', 'keep'), { id: 'm', type: 'audio', data: { url, coverUrl } }]);

    booted = b;
    await (b.editor.blocks.delete as (index: number) => Promise<void>)(1);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    const saved = await b.editor.save();

    expect(saved.blocks.find(block => block.id === 'm')?.data).toMatchObject({ url, coverUrl });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('keeps a removed audio cover blob url alive for undo', async () => {
    const coverUrl = 'blob:https://test/cover-removed';
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const b = await bootExact([{ id: 'm', type: 'audio', data: { url: 'https://cdn.example.com/a.mp3', coverUrl } }, P('out', 'outside')]);

    booted = b;
    const items = (b.editor.module.blockManager.getBlockById('m')?.getTunes().toolTunes ?? []) as Array<{ name?: string; onActivate?: () => void }>;
    const remove = items.find(item => item.name === 'audio-cover-remove');

    if (remove?.onActivate === undefined) {
      throw new Error('no remove-cover item');
    }
    remove.onActivate();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    const saved = await b.editor.save();

    expect(saved.blocks.find(block => block.id === 'm')?.data).toMatchObject({ coverUrl });
    expect(revoke).not.toHaveBeenCalled();
  });
});
