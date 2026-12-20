import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ImageTool } from '../../../../src/tools/image';
import type { ImageData, ImageConfig } from '../../../../types/tools/image';
import type { API, BlockToolConstructorOptions, BlockAPI, FilePasteEvent } from '../../../../types';

const createOptions = (data: Partial<ImageData> = {}): BlockToolConstructorOptions<ImageData, ImageConfig> => ({
  data: { url: '', ...data },
  config: {},
  api: {
    styles: { block: 'blok-block' },
    media: { reportFailure: vi.fn(), clearFailure: vi.fn(), confirmLeave: vi.fn() },
    toolbar: { close: vi.fn() },
    i18n: { t: (k: string) => k, has: () => false },
  } as unknown as API,
  block: { id: 'b1', name: 'image', holder: document.createElement('div'), dispatchChange: vi.fn() } as unknown as BlockAPI,
  readOnly: false,
});

/** Drops a file on the tool and loads the picture at the given natural size, in a column of `column` px. */
const uploadAndLoad = async (tool: ImageTool, root: HTMLElement, natural: { w: number; h: number }, column: number): Promise<HTMLElement> => {
  const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
  const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;

  Object.defineProperty(event, 'type', { value: 'file' });
  tool.onPaste(event);
  await new Promise((r) => setTimeout(r, 0));

  const img = root.querySelector('img');
  const figure = root.querySelector<HTMLElement>('[data-role="image-figure"]');

  if (!img || !figure?.parentElement) {
    throw new Error('picture missing');
  }
  Object.defineProperty(img, 'naturalWidth', { value: natural.w });
  Object.defineProperty(img, 'naturalHeight', { value: natural.h });
  vi.spyOn(figure.parentElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, column, 100));
  img.dispatchEvent(new Event('load'));

  return figure;
};

describe('ImageTool — an uploaded picture keeps its own size, as Notion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows a picture narrower than the column at its natural width', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    const figure = await uploadAndLoad(tool, root, { w: 280, h: 200 }, 700);

    expect(tool.save().width).toBe(40);
    expect(figure.style.width).toBe('40%');
  });

  it('keeps a tiny picture at the smallest width the data allows', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();

    await uploadAndLoad(tool, root, { w: 40, h: 30 }, 704);

    expect(tool.save().width).toBe(10);
  });

  it('leaves a picture as wide as the column or wider at the full width', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();

    await uploadAndLoad(tool, root, { w: 1400, h: 900 }, 704);

    expect(tool.save().width).toBeUndefined();
  });

  it('does not resize a picture that loads again later', async () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector('img');

    if (!img) {
      throw new Error('picture missing');
    }
    Object.defineProperty(img, 'naturalWidth', { value: 100 });
    Object.defineProperty(img, 'naturalHeight', { value: 100 });
    img.dispatchEvent(new Event('load'));

    expect(tool.save().width).toBeUndefined();
  });
});
