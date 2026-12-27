import { beforeEach, describe, expect, it, vi } from 'vitest';

import { onDemand } from '../../../../src/components/utils/on-demand';

describe('onDemand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('downloads nothing until it is asked', () => {
    const download = vi.fn(() => Promise.resolve('code'));
    const part = onDemand(download);

    expect(download).not.toHaveBeenCalled();
    expect(part.loaded).toBeNull();
  });

  it('shares one download between callers and keeps the result', async () => {
    const download = vi.fn(() => Promise.resolve('code'));
    const part = onDemand(download);

    await expect(Promise.all([part.load(), part.load()])).resolves.toEqual(['code', 'code']);
    await part.load();

    expect(download).toHaveBeenCalledTimes(1);
    expect(part.loaded).toBe('code');
  });

  it('drops a failed download, so the next call tries again', async () => {
    const download = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('code');
    const part = onDemand(download);

    await expect(part.load()).rejects.toThrow('offline');
    expect(part.loaded).toBeNull();
    await expect(part.load()).resolves.toBe('code');
  });
});
