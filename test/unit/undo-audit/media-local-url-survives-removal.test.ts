import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, P, settle, type Booted } from './helpers/exactness';

/**
 * With no uploader, an image or video shows its file from a `blob:` url.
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
});
