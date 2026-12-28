/** The image editor is downloaded for its first use, and the click that asks for it is not lost. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API, BlockAPI, BlockToolConstructorOptions } from '../../../../types';
import type { ImageConfig, ImageData } from '../../../../types/tools/image';
import type { ImageTool } from '../../../../src/tools/image';

const DARKROOM = '../../../../src/tools/image/darkroom';
const openDarkroom = vi.fn();
const download: { arrive: () => void; failures: number; count: number } = { arrive: () => undefined, failures: 0, count: 0 };

const later = async (): Promise<unknown> => {
  download.count += 1;
  if (download.failures > 0) {
    download.failures -= 1;
    throw new Error('offline');
  }
  await new Promise<void>((resolve) => {
    download.arrive = resolve;
  });

  return { openDarkroom };
};

const options = (): BlockToolConstructorOptions<ImageData, ImageConfig> => ({
  data: { url: 'https://x/y.png' },
  config: {},
  api: {
    styles: { block: 'blok-block' },
    media: { reportFailure: vi.fn(), clearFailure: vi.fn(), confirmLeave: vi.fn() },
    i18n: { t: (key: string) => key, has: () => false },
  } as unknown as API,
  block: { id: 'a', name: 'image', holder: document.createElement('div'), dispatchChange: vi.fn() } as unknown as BlockAPI,
  readOnly: false,
});

const start = async (): Promise<ImageTool> => {
  const { ImageTool: Tool } = await import('../../../../src/tools/image');
  const tool = new Tool(options());

  tool.render();

  return tool;
};

const clickCrop = (tool: ImageTool): void => {
  const items = tool.renderSettings() as unknown as Array<{ name?: string; onActivate?: () => void }>;

  items.find((item) => item.name === 'image-crop')?.onActivate?.();
};

const arrive = async (): Promise<void> => {
  await vi.waitFor(() => expect(download.count).toBeGreaterThan(0));
  download.arrive();
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.doMock(DARKROOM, later);
  openDarkroom.mockReturnValue(vi.fn());
  Object.assign(download, { arrive: () => undefined, failures: 0, count: 0 });
});

afterEach(() => {
  vi.doUnmock(DARKROOM);
  vi.restoreAllMocks();
});

describe('the image editor', () => {
  it('opens once for the clicks made while it downloads, and at once after that', async () => {
    const tool = await start();

    expect(download.count).toBe(0);
    clickCrop(tool);
    clickCrop(tool);
    expect(openDarkroom).not.toHaveBeenCalled();
    await arrive();
    expect(openDarkroom).toHaveBeenCalledTimes(1);

    const [{ onCancel }] = openDarkroom.mock.calls[0] as [{ onCancel: () => void }];

    onCancel();
    clickCrop(tool);
    expect(openDarkroom).toHaveBeenCalledTimes(2);
    expect(download.count).toBe(1);
  });

  it.each([
    ['the block is removed', (tool: ImageTool): void => tool.removed()],
    ['the editor is destroyed', (tool: ImageTool): void => tool.destroy()],
    ['the page turns read-only', (tool: ImageTool): void => tool.setReadOnly(true)],
  ])('does not open when %s meanwhile', async (_when, leave) => {
    const tool = await start();

    clickCrop(tool);
    leave(tool);
    await arrive();

    expect(openDarkroom).not.toHaveBeenCalled();
  });

  it('is asked for again by the next click after a failed download', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    download.failures = 1;
    const tool = await start();

    clickCrop(tool);
    await vi.waitFor(() => expect(download.count).toBe(1));
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    clickCrop(tool);
    await vi.waitFor(() => expect(download.count).toBe(2));
    await arrive();

    expect(openDarkroom).toHaveBeenCalledTimes(1);
  });

  it('is on the list core downloads while an editable page is idle', async () => {
    const { ImageTool: Tool } = await import('../../../../src/tools/image');
    const { editingPartsOf } = await import('../../../../src/components/utils/editing-parts');
    const { imageEditor } = await import('../../../../src/tools/image/editor-loader');
    const { imageScene } = await import('../../../../src/tools/image/preview');

    expect(editingPartsOf({ image: { class: Tool }, other: class {} })).toEqual([imageEditor, imageScene]);
  });
});
