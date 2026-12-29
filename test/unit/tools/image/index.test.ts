import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { ImageTool } from '../../../../src/tools/image';
import { imageEditor } from '../../../../src/tools/image/editor-loader';
import { RESEND_STAGE_MS } from '../../../../src/tools/image/constants';
import { updateOverlayTier, isTinyImage, applyAutoFull } from '../../../../src/tools/image/ui';
import type { ImageData, ImageConfig } from '../../../../types/tools/image';
import type { API, BlockToolConstructorOptions, BlockAPI, FilePasteEvent, HTMLPasteEvent, PatternPasteEvent } from '../../../../types';
import { simulateClick, simulateKeydown } from '../../../helpers/simulate';

vi.mock('../../../../src/tools/image/gif-to-webm', () => ({
  convertGifToWebm: vi.fn(),
}));
import { convertGifToWebm } from '../../../../src/tools/image/gif-to-webm';
const mockConvert = vi.mocked(convertGifToWebm);

vi.mock('../../../../src/components/media-variants/image-variants', () => ({
  produceImageVariants: vi.fn(async () => []),
}));
import { produceImageVariants } from '../../../../src/components/media-variants/image-variants';
const mockProduce = vi.mocked(produceImageVariants);

vi.mock('../../../../src/tools/image/tone-sampler', async (importOriginal) => ({
  ...(await importOriginal<typeof ToneSampler>()),
  sampleToneGrid: vi.fn(async () => ({ width: 1, height: 1, luminance: new Float32Array([1]) })),
  applyTones: vi.fn(() => ({ 'image-overlay': 'graphite' })),
  stampTones: vi.fn(),
}));
import { applyTones, sampleToneGrid, stampTones } from '../../../../src/tools/image/tone-sampler';
import type * as ToneSampler from '../../../../src/tools/image/tone-sampler';

const createMockApi = (messages: Record<string, string> = {}): API => ({
  styles: { block: 'blok-block' },
  media: { reportFailure: vi.fn(), clearFailure: vi.fn(), confirmLeave: vi.fn() },
  toolbar: { close: vi.fn() },
  i18n: {
    t: (k: string) => messages[k] ?? k,
    has: (k: string) => k in messages,
  },
} as unknown as API);

const createMockBlock = (): BlockAPI => ({
  id: 'b1',
  name: 'image',
  holder: document.createElement('div'),
  dispatchChange: vi.fn(),
} as unknown as BlockAPI);

const createOptions = (
  data: Partial<ImageData> = {},
  config: ImageConfig = {},
  block?: BlockAPI
): BlockToolConstructorOptions<ImageData, ImageConfig> => ({
  data: { url: '', ...data },
  config,
  api: createMockApi(),
  block: block ?? createMockBlock(),
  readOnly: false,
});

describe('ImageTool — RENDERED state', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('render() returns a wrapper containing an <img> when data.url is present', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector('img');
    expect(img).not.toBeNull();
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
  });

  it('drags the image block from a press on the picture, as Notion', () => {
    const root = new ImageTool(createOptions({ url: 'https://x/y.png' })).render();

    expect(root.querySelector('img')).toHaveAttribute('data-blok-drag-surface');
  });

  it('uses the localized caption placeholder when config does not override it', () => {
    const tool = new ImageTool({
      ...createOptions({ url: 'https://x/y.png' }),
      api: createMockApi({ 'tools.image.captionPlaceholder': 'Bildunterschrift schreiben…' }),
    });
    const root = tool.render();

    expect(root.querySelector('.blok-image-caption')?.getAttribute('data-placeholder'))
      .toBe('Bildunterschrift schreiben…');
  });

  it('save() returns the persisted shape', () => {
    const tool = new ImageTool(createOptions({
      url: 'https://x/y.png',
      caption: 'hi',
      width: 50,
      alignment: 'center',
      alt: 'pic',
    }));
    const root = tool.render();
    expect(tool.save(root)).toEqual({
      url: 'https://x/y.png',
      caption: 'hi',
      width: 50,
      alignment: 'center',
      alt: 'pic',
    });
  });

  it('validate({ url: "" }) returns false', () => {
    const tool = new ImageTool(createOptions());
    expect(tool.validate({ url: '' })).toBe(false);
  });

  it('validate({ url: "https://..." }) returns true', () => {
    const tool = new ImageTool(createOptions());
    expect(tool.validate({ url: 'https://x/y.png' })).toBe(true);
  });
});

describe('ImageTool — onPaste', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('onPaste(pattern) sets data.url and renders image', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    const event = new CustomEvent('paste', {
      detail: { key: 'image', data: 'https://x/y.png' },
    }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await Promise.resolve();
    expect(tool.save().url).toBe('https://x/y.png');
    const img = root.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
  });

  it('pasteConfig.tags registers IMG so HTML <img> paste is routed to ImageTool', () => {
    /**
     * Google Docs clipboard HTML contains <img src="https://lh3.googleusercontent.com/…">
     * tags.  Without tag registration, the HTML handler routes them to the default
     * paragraph tool (and the sanitizer strips them).  Declaring IMG in pasteConfig.tags
     * wires the HTML handler to dispatch a 'tag' paste event to the image tool with
     * src/alt preserved.
     */
    const { pasteConfig } = ImageTool;
    if (pasteConfig === false) throw new Error('pasteConfig is false');
    expect(pasteConfig.tags).toBeDefined();
    expect(Array.isArray(pasteConfig.tags)).toBe(true);

    const entries = (pasteConfig.tags ?? []) as Array<string | Record<string, unknown>>;
    const hasImg = entries.some((entry) => {
      if (typeof entry === 'string') return entry.toUpperCase() === 'IMG';
      return Object.keys(entry).some((k) => k.toLowerCase() === 'img');
    });
    expect(hasImg).toBe(true);
  });

  it('onPaste(tag) extracts src from <img> and applies URL', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://lh3.googleusercontent.com/abc123');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().url).toBe('https://lh3.googleusercontent.com/abc123');
    const rendered = root.querySelector('img');
    if (!rendered) throw new Error('img missing');
    expect(rendered.getAttribute('src')).toBe('https://lh3.googleusercontent.com/abc123');
  });

  it('onPaste(tag) keeps the alt text of the pasted <img>', async () => {
    const tool = new ImageTool(createOptions());
    tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://lh3.googleusercontent.com/dice');
    img.setAttribute('alt', '  Dice  ');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().alt).toBe('Dice');
  });

  it('onPaste(tag) leaves alt unset when the pasted <img> has a blank alt', async () => {
    const tool = new ImageTool(createOptions());
    tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://lh3.googleusercontent.com/blank');
    img.setAttribute('alt', '   ');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save()).not.toHaveProperty('alt');
  });

  it('onPaste(tag) forwards URL through Uploader.uploadByUrl when configured', async () => {
    const uploadByUrl = vi.fn(async (src: string) => ({ url: `https://cdn/${encodeURIComponent(src)}` }));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl } }));
    tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://lh3.googleusercontent.com/xyz');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByUrl).toHaveBeenCalledWith('https://lh3.googleusercontent.com/xyz', expect.any(Object));
    expect(tool.save().url).toBe('https://cdn/https%3A%2F%2Flh3.googleusercontent.com%2Fxyz');
  });

  it('onPaste(tag) keeps the url of an img Blok copied, without uploading it again', async () => {
    const uploadByUrl = vi.fn(async (src: string) => ({ url: `https://cdn/${encodeURIComponent(src)}` }));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl } }));
    tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://cdn/already-hosted.png');
    img.setAttribute('data-blok-hosted', '');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByUrl).not.toHaveBeenCalled();
    expect(tool.save().url).toBe('https://cdn/already-hosted.png');
  });

  it('onPaste(file) updates the upload bar fill width when uploader reports progress', async () => {
    /**
     * Bug: when pasting an image (e.g. from Google Docs) through a real
     * uploader, the upload bar stayed stuck at 0%.  Root cause: the
     * progress reported by uploadByFile was never piped to the
     * uploading-state element's setProgress.
     */
    // Hold uploadByFile pending so we can assert the bar updates BEFORE completion.
    const uploadByFile = vi.fn().mockImplementation(
      async (_file: File, ctx?: { onProgress?: (percent: number) => void }) => {
        ctx?.onProgress?.(60);
        return new Promise<{ url: string }>(() => { /* never resolves */ });
      }
    );
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile } }));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));

    const fill = root.querySelector<HTMLElement>('[data-role="fill"]');
    const pct = root.querySelector<HTMLElement>('[data-role="pct"]');
    if (!fill || !pct) throw new Error('uploading state DOM missing');
    expect(fill.style.width).toBe('60%');
    expect(pct.textContent).toBe('60%');
  });

  it('onPaste(file) routes through Uploader and sets blob URL', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().url).toBe('blob:fake');
    const img = root.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('blob:fake');
  });
});

describe('ImageTool — the host uploader decides whether a pasted url is uploaded', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const pasteImg = (tool: ImageTool, src: string, marked = false): void => {
    const img = document.createElement('img');
    img.setAttribute('src', src);
    if (marked) img.setAttribute('data-blok-hosted', '');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
  };
  const pasteUrl = (tool: ImageTool, url: string): void => {
    const event = new CustomEvent('paste', { detail: { key: 'image', data: url } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
  };
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const rehost = () => vi.fn(async (src: string) => ({ url: `https://cdn/${encodeURIComponent(src)}` }));

  it('uploads an img marked as a Blok copy when the host says upload, so a forged marker decides nothing', async () => {
    const uploadByUrl = rehost();
    const shouldUploadUrl = vi.fn(() => true);
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl } }));
    tool.render();
    pasteImg(tool, 'https://evil.example/a.png', true);
    await settle();
    expect(tool.save().url).toBe('https://cdn/https%3A%2F%2Fevil.example%2Fa.png');
    expect(shouldUploadUrl).toHaveBeenCalledWith('https://evil.example/a.png', { kind: 'image', tool: 'image', source: 'html', copiedFromBlok: true });
  });

  it('keeps an unmarked img as it is when the host says keep', async () => {
    const uploadByUrl = rehost();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl: () => false } }));
    tool.render();
    pasteImg(tool, 'https://x/a.png');
    await settle();
    expect(uploadByUrl).not.toHaveBeenCalled();
    expect(tool.save().url).toBe('https://x/a.png');
  });

  it('uploads a bare pasted url when the host says upload', async () => {
    const uploadByUrl = rehost();
    const shouldUploadUrl = vi.fn(async () => true);
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl } }));
    tool.render();
    pasteUrl(tool, 'https://x/y.png');
    await settle();
    expect(tool.save().url).toBe('https://cdn/https%3A%2F%2Fx%2Fy.png');
    expect(shouldUploadUrl).toHaveBeenCalledWith('https://x/y.png', { kind: 'image', tool: 'image', source: 'url', copiedFromBlok: false });
  });

  it('keeps a bare pasted url when the host says keep', async () => {
    const uploadByUrl = rehost();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl: async () => false } }));
    tool.render();
    pasteUrl(tool, 'https://x/y.png');
    await settle();
    expect(uploadByUrl).not.toHaveBeenCalled();
    expect(tool.save().url).toBe('https://x/y.png');
  });

  it('writes the pasted url at once, while the host is still deciding', () => {
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl: rehost(), shouldUploadUrl: () => new Promise<boolean>(() => undefined) } }));
    tool.render();
    pasteImg(tool, 'https://x/a.png');
    expect(tool.save().url).toBe('https://x/a.png');
  });

  it('still refuses a url that is not http or https when the host says keep', async () => {
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl: rehost(), shouldUploadUrl: () => false } }));
    tool.render();
    pasteImg(tool, 'ftp://x/a.png');
    await settle();
    expect(tool.save().url).toBe('');
  });

  it('does not ask about a pasted data: url, which is not an outside link', async () => {
    const shouldUploadUrl = vi.fn(() => false);
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl: rehost(), shouldUploadUrl } }));
    tool.render();
    pasteImg(tool, 'data:image/png;base64,iVBORw0KGgo=');
    await settle();
    expect(shouldUploadUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['without a host decision', 'data:image/png;base64,iVBORw0KGgo=', {}],
    ['with a host decision', 'data:image/png;base64,iVBORw0KGgo=', { shouldUploadUrl: () => false }],
    ['after a leading space', ' data:image/png;base64,iVBORw0KGgo=', {}],
  ])('checks a pasted data: url marked as a Blok copy like any other file, %s', async (_label, src, decides) => {
    const uploadByFile = vi.fn(async () => ({ url: 'https://cdn/file.png' }));
    const tool = new ImageTool(createOptions({}, { types: ['image/jpeg'], uploader: { uploadByFile, ...decides } }));
    tool.render();
    // Any page can write the mark, and a raster data: url survives the paste sanitizer.
    pasteImg(tool, src, true);
    await settle();
    expect(tool.save().url).toBe('');
    expect(uploadByFile).not.toHaveBeenCalled();
  });

  it.each([
    'blob:https://evil.example/6f1c',
    'ftp://evil.example/a.png',
    'javascript:alert(1)',
    'java\nscript:alert(1)',
    'file:///etc/passwd',
  ])('refuses %s under a forged Blok mark when no host decides', async (src) => {
    const tool = new ImageTool(createOptions());
    tool.render();
    pasteImg(tool, src, true);
    await settle();
    expect(tool.save().url).toBe('');
  });

  it.each([
    'https://cdn.example/already-hosted.png',
    '/uploads/a.png',
    'images/a.png',
  ])('keeps %s from a real Blok copy when no host decides', async (src) => {
    const uploadByUrl = rehost();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl } }));
    tool.render();
    pasteImg(tool, src, true);
    await settle();
    expect(tool.save().url).toBe(src);
    expect(uploadByUrl).not.toHaveBeenCalled();
  });

  it('falls back to the marker when the host decision throws', async () => {
    const uploadByUrl = rehost();
    const shouldUploadUrl = (): boolean => {
      throw new Error('boom');
    };
    const marked = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl } }));
    const plain = new ImageTool(createOptions({}, { uploader: { uploadByUrl, shouldUploadUrl } }));
    marked.render();
    plain.render();
    pasteImg(marked, 'https://x/kept.png', true);
    pasteImg(plain, 'https://x/sent.png');
    await settle();
    expect(marked.save().url).toBe('https://x/kept.png');
    expect(plain.save().url).toBe('https://cdn/https%3A%2F%2Fx%2Fsent.png');
  });

  it('does not turn a GIF link the host keeps into a video', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByUrl: rehost(), shouldUploadUrl: () => false } }), api });
    tool.render();
    pasteUrl(tool, 'https://x/cat.gif');
    await settle();
    expect(mockConvert).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(tool.save().url).toBe('https://x/cat.gif');
    vi.unstubAllGlobals();
  });

  it('asks the editor-level uploader through api.uploader', async () => {
    const uploadByUrl = vi.fn();
    const shouldUploadUrl = vi.fn(async () => false);
    const api = createMockApi();
    (api as unknown as { uploader: unknown }).uploader = { isConfigured: () => true, uploadByUrl, shouldUploadUrl };
    const tool = new ImageTool({ ...createOptions(), api });
    tool.render();
    pasteImg(tool, 'https://x/a.png');
    await settle();
    expect(shouldUploadUrl).toHaveBeenCalledWith('https://x/a.png', { kind: 'image', tool: 'image', source: 'html', copiedFromBlok: false });
    expect(uploadByUrl).not.toHaveBeenCalled();
    expect(tool.save().url).toBe('https://x/a.png');
  });
});

describe('ImageTool — onPaste honors sources config', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('with sources "url" ignores a pasted file (no upload)', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
    const tool = new ImageTool(createOptions({}, { sources: 'url' }));
    tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().url).toBe('');
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('with sources "upload" ignores a pasted URL pattern (no url set)', async () => {
    const tool = new ImageTool(createOptions({}, { sources: 'upload' }));
    tool.render();
    const event = new CustomEvent('paste', {
      detail: { key: 'image', data: 'https://x/y.png' },
    }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().url).toBe('');
  });

  it('with sources "upload" ignores a pasted <img> tag (no url set)', async () => {
    const tool = new ImageTool(createOptions({}, { sources: 'upload' }));
    tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://x/y.png');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(tool.save().url).toBe('');
  });
});

describe('ImageTool — EMPTY state', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('renders empty-state with file + tab buttons when data.url is empty', () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    expect(root.querySelector('input[type="file"]')).not.toBeNull();
    expect(root.querySelector('[data-action="from-link"]')).not.toBeNull();
  });

  it('submitting URL via empty-state transitions to RENDERED', async () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    const embedTab = root.querySelector<HTMLButtonElement>('[data-action="from-link"]');
    if (!embedTab) throw new Error('embed tab missing');
    embedTab.click();
    const input = root.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('url input missing');
    input.value = 'https://x/y.png';
    const submit = root.querySelector<HTMLButtonElement>('[data-action="submit-url"]');
    if (!submit) throw new Error('submit missing');
    submit.click();
    await new Promise((r) => setTimeout(r, 0));
    const img = root.querySelector('img');
    if (!img) throw new Error('img missing');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
  });
});

describe('ImageTool — overlay actions', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('renders overlay when data.url is set and not readOnly', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    expect(root.querySelector('[data-role="image-overlay"]')).not.toBeNull();
  });

  it('does not render overlay in readOnly mode', () => {
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }), readOnly: true });
    const root = tool.render();
    expect(root.querySelector('[data-role="image-overlay"]')).toBeNull();
  });

  it('clicking a popover alignment option sets that exact value and dispatches change', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u' }, {}, block));
    const root = tool.render();
    const openPopover = (): void => {
      root.querySelector<HTMLButtonElement>('[data-action="align-trigger"]')?.click();
    };
    openPopover();
    root.querySelector<HTMLButtonElement>('[data-action="align-right"]')?.click();
    expect(tool.save().alignment).toBe('right');
    openPopover();
    root.querySelector<HTMLButtonElement>('[data-action="align-left"]')?.click();
    expect(tool.save().alignment).toBe('left');
    openPopover();
    root.querySelector<HTMLButtonElement>('[data-action="align-center"]')?.click();
    expect(tool.save().alignment).toBe('center');
    expect(block.dispatchChange).toHaveBeenCalled();
  });

  it('with no side saved, stands where its place puts it, and saves nothing', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const trigger = root.querySelector('[data-action="align-trigger"]');

    if (figure === null) throw new Error('no figure');
    document.body.appendChild(root);
    expect(root).toHaveAttribute('data-align-default');
    expect(figure.style.textAlign).toBe('');
    expect(trigger?.getAttribute('data-current')).toBe('center');

    // What image.css gives it inside a toggle or a list.
    root.style.setProperty('--_blok-image-default-align', 'start');
    figure.dispatchEvent(new Event('pointerenter'));
    expect(trigger?.getAttribute('data-current')).toBe('left');
    expect(root.querySelector('[data-action="align-left"]')).toHaveAttribute('aria-pressed', 'true');
    expect(root.querySelector('[data-action="align-center"]')).toHaveAttribute('aria-pressed', 'false');

    root.style.direction = 'rtl';
    figure.dispatchEvent(new Event('pointerenter'));
    expect(trigger?.getAttribute('data-current')).toBe('right');
    expect(tool.save().alignment).toBeUndefined();
    root.remove();
  });

  it('a saved side is not a default one', () => {
    const root = new ImageTool(createOptions({ url: 'u', alignment: 'center' })).render();

    expect(root).not.toHaveAttribute('data-align-default');
  });

  it('alignment trigger exposes current alignment on data-current', () => {
    const tool = new ImageTool(createOptions({ url: 'u', alignment: 'right' }));
    const root = tool.render();
    const trigger = root.querySelector<HTMLButtonElement>('[data-action="align-trigger"]');
    expect(trigger?.getAttribute('data-current')).toBe('right');
  });

  it('clicking replace returns the tool to EMPTY state', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const replace = root.querySelector<HTMLButtonElement>('[data-action="replace"]');
    if (!replace) throw new Error('replace missing');
    replace.click();
    expect(root.querySelector('input[type="file"]')).not.toBeNull();
  });

  it('replace plays an exit animation, deferring the swap to EMPTY until it finishes', () => {
    // jsdom has no Web Animations API, so stub it to exercise the animated path.
    const fakes: { onfinish: (() => void) | null; oncancel: (() => void) | null }[] = [];
    const animate = vi.fn((): Animation => {
      const fake = { onfinish: null as (() => void) | null, oncancel: null as (() => void) | null };
      fakes.push(fake);
      return fake as unknown as Animation;
    });
    const proto = HTMLElement.prototype as unknown as { animate?: typeof animate };
    proto.animate = animate;
    try {
      const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
      const root = tool.render();
      const replace = root.querySelector<HTMLButtonElement>('[data-action="replace"]');
      if (!replace) throw new Error('replace missing');
      replace.click();

      // Exit animation started; the image is still mounted and no uploader yet.
      expect(animate).toHaveBeenCalled();
      expect(root.querySelector('img')).not.toBeNull();
      expect(root.querySelector('input[type="file"]')).toBeNull();

      // Finishing the exit animation performs the swap to the empty uploader.
      fakes[0].onfinish?.();
      expect(root.querySelector('img')).toBeNull();
      expect(root.querySelector('input[type="file"]')).not.toBeNull();
    } finally {
      delete proto.animate;
    }
  });

  it('img is a direct child of .blok-image-inner — no frame wrapper, image itself is the container', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const img = root.querySelector('img');
    if (!figure || !img) throw new Error('dom missing');
    expect(img.parentElement).toBe(figure);
    expect(root.querySelector('.blok-image-frame')).toBeNull();
  });

  // image-resize-full-bleed, measured in Notion: toolbar and grips are back 360ms after the
  // release, with the pointer off the picture, and stay while it moves about outside.
  it('keeps the toolbar and grips after a side drag released off the picture, until the picture is left', () => {
    const root = new ImageTool(createOptions({ url: 'https://x/y.png' })).render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (figure === null || handle === null) throw new Error('dom missing');
    document.body.appendChild(root);
    handle.setPointerCapture = vi.fn();
    handle.releasePointerCapture = vi.fn();
    vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 200 }));
    const fire = (target: EventTarget, type: string, clientX: number): boolean =>
      target.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, clientY: 100, bubbles: true }));
    const drag = (to: number): void => {
      fire(handle, 'pointerdown', 295);
      fire(handle, 'pointermove', to);
      expect(root).not.toHaveAttribute('data-chrome-held');
      fire(handle, 'pointerup', to);
    };

    drag(280);
    expect(root).not.toHaveAttribute('data-chrome-held');

    drag(900);
    expect(root).toHaveAttribute('data-chrome-held');
    fire(document.body, 'pointermove', 910);
    expect(root).toHaveAttribute('data-chrome-held');
    fire(figure, 'pointermove', 200);
    fire(document.body, 'pointermove', 910);
    expect(root).not.toHaveAttribute('data-chrome-held');

    drag(900);
    fire(document.body, 'pointerdown', 910);
    expect(root).not.toHaveAttribute('data-chrome-held');
    root.remove();
  });

  it('getToolbarAnchorElement() returns the image wrapper so block toolbar centers at image top, not on the caption', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', caption: 'hi' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');
    expect(tool.getToolbarAnchorElement()).toBe(figure);
  });

  it('getContentOffset() returns horizontal offset of the image figure relative to tool root (content area) so block toolbar (+ / ⋮⋮) aligns with image left edge, not the wider block wrapper that includes the left gutter', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', width: 60, alignment: 'center' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');

    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 0, right: 700, bottom: 100, width: 600, height: 100, x: 100, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue({
      left: 220, top: 0, right: 580, bottom: 100, width: 360, height: 100, x: 220, y: 0, toJSON: () => ({}),
    });

    expect(tool.getContentOffset(figure)).toStrictEqual({ left: 120, right: 120 });
  });

  it('getContentOffset() reports physical insets: a figure flush with the root left edge has only a right inset, whatever the caption direction', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', width: 60, alignment: 'left', caption: 'مرحبا بالعالم' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');
    root.setAttribute('dir', 'rtl');
    document.body.appendChild(root);

    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 0, right: 700, bottom: 100, width: 600, height: 100, x: 100, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 0, right: 460, bottom: 100, width: 360, height: 100, x: 100, y: 0, toJSON: () => ({}),
    });

    expect(tool.getContentOffset(figure)).toStrictEqual({ left: 0, right: 240 });
    root.remove();
  });

  it('getContentOffset() returns undefined when figure is missing (empty state)', () => {
    const tool = new ImageTool(createOptions());
    tool.render();
    expect(tool.getContentOffset(document.createElement('div'))).toBeUndefined();
  });

  it('getContentOffset() returns undefined when image fills the content area (no horizontal offset to apply)', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');

    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 0, right: 700, bottom: 100, width: 600, height: 100, x: 100, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(figure, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 0, right: 700, bottom: 100, width: 600, height: 100, x: 100, y: 0, toJSON: () => ({}),
    });

    expect(tool.getContentOffset(figure)).toBeUndefined();
  });
});

describe('ImageTool — renderSettings (block settings menu)', () => {
  // Its first use downloads it; editor-on-demand.test.ts covers the wait.
  beforeAll(() => imageEditor.load());
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const names = (cfg: unknown[]): string[] =>
    cfg.map((i) => (i as { name?: string }).name ?? '');

  it('returns download + copy-url items matching the 3-dots popover', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    expect(Array.isArray(items)).toBe(true);
    expect(names(items)).toContain('image-download');
    expect(names(items)).toContain('image-copy-url');
  });

  it('does not expose a size submenu (inline resize handles cover sizing)', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', size: 'lg' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    expect(names(items)).not.toContain('image-size');
  });

  it('activating copy-url writes the image URL to the clipboard', () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const copy = items.find((i) => (i as { name?: string }).name === 'image-copy-url') as {
      onActivate?: () => void;
    };
    copy.onActivate?.();
    expect(writeText).toHaveBeenCalledWith('https://x/y.png');
  });

  it('duplicates every inline-toolbar action in the 3-dots menu', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const nameList = names(items);
    expect(nameList).toEqual(expect.arrayContaining([
      'image-alignment',
      'image-caption',
      'image-replace',
      'image-crop',
      'image-fullscreen',
      'image-download',
      'image-copy-url',
    ]));
  });

  it('alignment item has left/center/right children with isActive reflecting current alignment', () => {
    const tool = new ImageTool(createOptions({ url: 'u', alignment: 'right' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const align = items.find((i) => (i as { name?: string }).name === 'image-alignment') as {
      children?: { items?: Array<{ title?: string; isActive?: boolean; onActivate?: () => void }> };
    };
    const children = align.children?.items ?? [];
    const titles = children.map((c) => c.title ?? '');
    expect(titles).toEqual(expect.arrayContaining([
      'tools.image.alignmentLeft',
      'tools.image.alignmentCenter',
      'tools.image.alignmentRight',
    ]));
    expect(children.find((c) => c.title === 'tools.image.alignmentRight')?.isActive).toBe(true);
  });

  it('activating an alignment child updates data.alignment and dispatches change', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u' }, {}, block));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const align = items.find((i) => (i as { name?: string }).name === 'image-alignment') as {
      children?: { items?: Array<{ title?: string; onActivate?: () => void }> };
    };
    align.children?.items?.find((c) => c.title === 'tools.image.alignmentLeft')?.onActivate?.();
    expect(tool.save().alignment).toBe('left');
    expect(block.dispatchChange).toHaveBeenCalled();
  });

  it('caption item toggles captionVisible and reflects current state via isActive', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u', caption: 'hi' }, {}, block));
    const root = tool.render();
    let items = tool.renderSettings() as unknown[];
    let caption = items.find((i) => (i as { name?: string }).name === 'image-caption') as {
      isActive?: boolean;
      onActivate?: () => void;
    };
    expect(caption.isActive).toBe(true);
    caption.onActivate?.();
    expect(tool.save().captionVisible).toBe(false);
    expect(root.getAttribute('data-caption')).toBe('off');
    items = tool.renderSettings() as unknown[];
    caption = items.find((i) => (i as { name?: string }).name === 'image-caption') as {
      isActive?: boolean;
      onActivate?: () => void;
    };
    expect(caption.isActive).toBe(false);
  });

  it('activating replace transitions the tool back to EMPTY state', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const items = tool.renderSettings() as unknown[];
    const replace = items.find((i) => (i as { name?: string }).name === 'image-replace') as {
      onActivate?: () => void;
    };
    replace.onActivate?.();
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('activating crop opens the crop modal', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const crop = items.find((i) => (i as { name?: string }).name === 'image-crop') as {
      onActivate?: () => void;
    };
    crop.onActivate?.();
    expect(document.querySelector('[data-role="image-crop-modal"], [role="dialog"][aria-label="Crop image"]')).not.toBeNull();
    document.body.replaceChildren();
  });

  it('activating fullscreen opens the lightbox dialog', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    const items = tool.renderSettings() as unknown[];
    const full = items.find((i) => (i as { name?: string }).name === 'image-fullscreen') as {
      onActivate?: () => void;
    };
    full.onActivate?.();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();
    document.body.replaceChildren();
  });
});

describe('ImageTool — more button opens BlockSettings', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('clicking overlay "..." opens BlockSettings anchored to three-dots button and placed to its right', () => {
    const toggleBlockSettings = vi.fn();
    const api = {
      styles: { block: 'blok-block' },
      i18n: { t: (k: string) => k, has: () => false },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      toolbar: { toggleBlockSettings },
    } as unknown as API;
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }), api });
    const root = tool.render();
    const more = root.querySelector<HTMLButtonElement>('[data-action="more"]');
    if (!more) throw new Error('more button missing');
    more.click();
    expect(toggleBlockSettings).toHaveBeenCalledWith(true, more, { placeLeftOfAnchor: false });
  });

  it('does not render a custom more-popover inside the figure', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    expect(root.querySelector('[data-role="image-popover"]')).toBeNull();
  });
});

describe('ImageTool — overlay stays visible while block settings popover open', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  /**
   * Build an api stub with a capturing events bus and a toolbar.toggleBlockSettings spy.
   */
  const createApiStub = (): {
    api: API;
    emit: (name: string) => void;
    toggleBlockSettings: ReturnType<typeof vi.fn>;
  } => {
    const handlers = new Map<string, Array<(data?: unknown) => void>>();
    const toggleBlockSettings = vi.fn();
    const api = {
      styles: { block: 'blok-block' },
      i18n: { t: (k: string) => k, has: () => false },
      events: {
        on: (name: string, cb: (data?: unknown) => void): void => {
          const arr = handlers.get(name) ?? [];
          arr.push(cb);
          handlers.set(name, arr);
        },
        off: (name: string, cb: (data?: unknown) => void): void => {
          const arr = handlers.get(name) ?? [];
          handlers.set(name, arr.filter((h) => h !== cb));
        },
        emit: vi.fn(),
      },
      toolbar: { toggleBlockSettings },
    } as unknown as API;
    const emit = (name: string): void => {
      (handlers.get(name) ?? []).forEach((h) => h());
    };
    return { api, emit, toggleBlockSettings };
  };

  it('sets data-settings-open="true" on the tool root when the three-dots button opens block settings', () => {
    const { api } = createApiStub();
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }), api });
    const root = tool.render();
    const more = root.querySelector<HTMLButtonElement>('[data-action="more"]');
    if (!more) throw new Error('more button missing');
    more.click();
    expect(root.getAttribute('data-settings-open')).toBe('true');
  });

  it('removes data-settings-open when block-settings-closed event fires', () => {
    const { api, emit } = createApiStub();
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }), api });
    const root = tool.render();
    root.querySelector<HTMLButtonElement>('[data-action="more"]')?.click();
    expect(root.getAttribute('data-settings-open')).toBe('true');
    emit('block-settings-closed');
    expect(root.getAttribute('data-settings-open')).toBeNull();
  });
});

describe('ImageTool — resize', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  function stubRect(el: Element, width: number, left = 0): void {
    Object.defineProperty(el, 'getBoundingClientRect', {
      value: () => ({
        left,
        right: left + width,
        width,
        top: 0,
        bottom: 100,
        height: 100,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }),
      configurable: true,
    });
  }

  it('updates data.width and dispatches change after resize commit', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u', width: 100 }, {}, block));
    const root = tool.render();
    const figure = root.querySelector('figure');
    if (!figure) throw new Error('figure missing');
    stubRect(root, 1000);
    stubRect(figure, 1000);
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 700, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 700, bubbles: true }));
    expect(tool.save().width).toBe(36.8);
    expect(block.dispatchChange).toHaveBeenCalled();
  });

  it('puts the width back on Escape mid-drag and saves nothing on release, as Notion', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u', width: 80 }, {}, block));
    const root = tool.render();
    const figure = root.querySelector('figure');
    if (!figure) throw new Error('figure missing');
    stubRect(root, 1000);
    stubRect(figure, 800);
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    const before = figure.style.width;
    const beforeStyle = figure.getAttribute('style');

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));
    expect(figure.style.width).not.toBe(before);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(figure.style.width).toBe(before);
    expect(figure.getAttribute('style')).toBe(beforeStyle);
    expect(root.hasAttribute('data-resizing')).toBe(false);
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 900, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 900, bubbles: true }));
    expect(figure.style.width).toBe(before);
    expect(tool.save().width).toBe(80);
    expect(block.dispatchChange).not.toHaveBeenCalled();
  });

  it('uses parent root width as the 100% reference, not the figure width', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u' }, {}, block));
    const root = tool.render();
    const figure = root.querySelector('figure');
    if (!figure) throw new Error('figure missing');
    // parent (root) is 1000px; figure currently 520px (e.g. data-size="md").
    // Tiny rightward drag MUST stay near 60% — not jump to 100% just because
    // the resizer mistakenly sized against the figure itself.
    stubRect(root, 1000);
    stubRect(figure, 520);
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 520, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 560, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 560, bubbles: true }));
    expect(tool.save().width).toBe(60.8);
  });

  it('flags the figure as resize-blocked while dragged below its minimum width, clears on commit', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u', width: 100 }, {}, block));
    const root = tool.render();
    const figure = root.querySelector('figure');
    if (!figure) throw new Error('figure missing');
    stubRect(root, 1000);
    stubRect(figure, 1000);
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    // Yank past the floor: the width pins at the minimum.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).toBe('true');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
  });
});

describe('ImageTool — fullscreen triggers', () => {
  it('clicking the image opens lightbox', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector('img');
    if (!img) throw new Error('img missing');
    img.click();
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) simulateClick(dialog);
  });

  it.each([
    ['finger', 'touch', false],
    ['mouse', 'mouse', true],
  ])('a %s press (%s) opens the preview with its bar out of sight: %s', (_name, pointerType, hidden) => {
    const root = new ImageTool(createOptions({ url: 'https://x/y.png' })).render();

    root.querySelector('img')?.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType }));
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');

    expect(dialog?.hasAttribute('data-idle')).toBe(hidden);
    if (dialog) simulateClick(dialog);
  });

  it.each([
    ['Shift', { shiftKey: true }],
    ['Cmd+Shift', { shiftKey: true, metaKey: true }],
  ])('a %s click on the image selects blocks and opens no lightbox', (_name, modifiers) => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector('img');
    if (!img) throw new Error('img missing');
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, ...modifiers }));
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });
});

describe('ImageTool — blob lifecycle', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('keeps blob URLs in removed(), so undo can bring the block back', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions({ url: 'blob:abc' }));
    tool.render();
    tool.removed();
    expect(revoke).not.toHaveBeenCalled();
  });

  it('does not revoke non-blob URLs', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    tool.render();
    tool.removed();
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe('ImageTool — data attributes on root', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('applies data-state reflecting the tool state', () => {
    const tool = new ImageTool(createOptions());
    const root = tool.render();
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('rendered state has data-state="rendered" with size/align/frame/rounded/caption/alt defaults', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    expect(root.getAttribute('data-state')).toBe('rendered');
    expect(root.getAttribute('data-size')).toBe('full');
    expect(root.getAttribute('data-align')).toBe('center');
    expect(root.getAttribute('data-frame')).toBe('none');
    expect(root.getAttribute('data-rounded')).toBe('on');
    expect(root.getAttribute('data-caption')).toBe('on');
    expect(root.getAttribute('data-alt')).toBe('none');
  });

  it('reflects persisted data in data attributes', () => {
    const tool = new ImageTool(createOptions({
      url: 'u',
      size: 'lg',
      alignment: 'right',
      frame: 'shadow',
      rounded: false,
      captionVisible: false,
      alt: 'hello',
    }));
    const root = tool.render();
    expect(root.getAttribute('data-size')).toBe('lg');
    expect(root.getAttribute('data-align')).toBe('right');
    expect(root.getAttribute('data-frame')).toBe('shadow');
    expect(root.getAttribute('data-rounded')).toBe('off');
    expect(root.getAttribute('data-caption')).toBe('off');
    expect(root.getAttribute('data-alt')).toBe('set');
  });
});

describe('ImageTool — alt button next to caption', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('puts the alt pill on the figure, not in the caption row', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();

    expect(root.querySelector('.blok-image-inner > [data-action="alt-edit"]')).not.toBeNull();
    expect(root.querySelector('.blok-image-caption-row [data-action="alt-edit"]')).toBeNull();
  });

  it('does not render alt-edit button in readOnly mode', () => {
    const tool = new ImageTool({ ...createOptions({ url: 'u' }), readOnly: true });
    const root = tool.render();
    expect(root.querySelector('[data-action="alt-edit"]')).toBeNull();
  });

  it('clicking alt-edit opens an inline popover that persists committed value', () => {
    if (!('popover' in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, 'popover', {
        configurable: true,
        get(this: HTMLElement) { return this.getAttribute('popover'); },
        set(this: HTMLElement, v: string) { this.setAttribute('popover', v); },
      });
    }
    if (typeof (HTMLElement.prototype as unknown as { showPopover?: () => void }).showPopover !== 'function') {
      (HTMLElement.prototype as unknown as { showPopover: () => void }).showPopover = function showPopover() {};
      (HTMLElement.prototype as unknown as { hidePopover: () => void }).hidePopover = function hidePopover() {};
    }
    const promptSpy = vi.spyOn(window, 'prompt');
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'u' }, {}, block));
    const root = tool.render();
    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="alt-edit"]')?.click();
    expect(promptSpy).not.toHaveBeenCalled();
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    );
    expect(textarea).not.toBeNull();
    textarea!.value = 'pretty picture';
    simulateKeydown(textarea!, 'Enter', { cancelable: true });
    expect(tool.save().alt).toBe('pretty picture');
    expect(block.dispatchChange).toHaveBeenCalled();
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).toBeNull();
    root.remove();
  });

  it('overlay no longer carries an alt button — alt only lives by the caption', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const overlay = root.querySelector<HTMLElement>('[data-role="image-overlay"]');
    if (!overlay) throw new Error('overlay missing');
    expect(overlay.querySelector('[data-action="alt"]')).toBeNull();
  });
});

describe('ImageTool — overlay stays visible while alt popover open', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!('popover' in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, 'popover', {
        configurable: true,
        get(this: HTMLElement) { return this.getAttribute('popover'); },
        set(this: HTMLElement, v: string) { this.setAttribute('popover', v); },
      });
    }
    if (typeof (HTMLElement.prototype as unknown as { showPopover?: () => void }).showPopover !== 'function') {
      (HTMLElement.prototype as unknown as { showPopover: () => void }).showPopover = function showPopover() {};
      (HTMLElement.prototype as unknown as { hidePopover: () => void }).hidePopover = function hidePopover() {};
    }
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('sets data-alt-open="true" on the tool root while the alt popover is open', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="alt-edit"]')?.click();
    expect(root.getAttribute('data-alt-open')).toBe('true');
    root.remove();
  });

  it('removes data-alt-open after saving the alt text via Enter', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="alt-edit"]')?.click();
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    textarea.value = 'alt';
    simulateKeydown(textarea, 'Enter', { cancelable: true });
    expect(root.getAttribute('data-alt-open')).toBeNull();
    root.remove();
  });

  it('removes data-alt-open after cancelling via Escape', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="alt-edit"]')?.click();
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    simulateKeydown(textarea, 'Escape', { cancelable: true });
    expect(root.getAttribute('data-alt-open')).toBeNull();
    root.remove();
  });
});

describe('ImageTool — caption toggle', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('caption-toggle flips captionVisible and updates data-caption', () => {
    const tool = new ImageTool(createOptions({ url: 'u', caption: 'hi' }));
    const root = tool.render();
    expect(root.getAttribute('data-caption')).toBe('on');
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();
    expect(root.getAttribute('data-caption')).toBe('off');
    expect(tool.save().captionVisible).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();
    expect(root.getAttribute('data-caption')).toBe('on');
    expect(tool.save().captionVisible).toBe(true);
  });

  it('an empty caption stays closed and its button is not active, as in Notion', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const items = tool.renderSettings() as Array<{ name?: string; isActive?: boolean }>;

    expect(root.querySelector('.blok-image-caption-row')?.hasAttribute('data-caption-open')).toBe(false);
    expect(items.find((i) => i.name === 'image-caption')?.isActive).toBe(false);
    expect(root.querySelector('[data-action="caption-toggle"]')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('the caption button opens an empty caption and puts the caret in it', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();

    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();

    const caption = root.querySelector<HTMLElement>('.blok-image-caption');

    expect(caption?.closest('.blok-image-caption-row')?.hasAttribute('data-caption-open')).toBe(true);
    expect(caption).toHaveFocus();
    expect(tool.save().captionVisible).not.toBe(false);
    root.remove();
  });

  it('an opened caption left empty closes again', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();

    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();
    const caption = root.querySelector<HTMLElement>('.blok-image-caption');

    caption?.blur();

    expect(caption?.closest('.blok-image-caption-row')?.hasAttribute('data-caption-open')).toBe(false);
    root.remove();
  });

  it('keeps the alt pill when the caption is hidden', () => {
    const tool = new ImageTool(createOptions({ url: 'u', captionVisible: false }));
    const root = tool.render();

    expect(root.querySelector('.blok-image-inner > [data-action="alt-edit"]')).not.toBeNull();
  });

  it('keeps the alt pill after toggling the caption', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();

    expect(root.querySelector('.blok-image-inner > [data-action="alt-edit"]')).not.toBeNull();
  });
});

describe('ImageTool — upload progression', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('shows uploading state with filename during file upload', async () => {
    let resolveUpload!: (v: { url: string; fileName: string }) => void;
    const uploadByFile = (_file: File): Promise<{ url: string; fileName: string }> =>
      new Promise((r) => { resolveUpload = r; });
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await Promise.resolve();
    expect(root.getAttribute('data-state')).toBe('loading');
    expect(root.querySelector('[data-role="uploading"]')).not.toBeNull();
    expect(root.querySelector('[data-role="filename"]')?.textContent).toBe('p.png');
    resolveUpload({ url: 'https://cdn/p.png', fileName: 'p.png' });
    await new Promise((r) => setTimeout(r, 0));
    expect(root.getAttribute('data-state')).toBe('rendered');
  });

  it('shows a URL upload status once without inventing a filename', async () => {
    const uploadByUrl = (): Promise<{ url: string }> => new Promise(() => undefined);
    const tool = new ImageTool({
      ...createOptions({}, { uploader: { uploadByUrl } }),
      api: createMockApi({
        'tools.image.uploading': 'Localized URL upload…',
        'tools.image.uploadingLabel': 'Localized file upload',
      }),
    });
    const root = tool.render();
    root.querySelector<HTMLButtonElement>('[data-action="from-link"]')?.click();
    const input = root.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('url input missing');
    input.value = 'https://x/p.png';

    root.querySelector<HTMLButtonElement>('[data-action="submit-url"]')?.click();
    await Promise.resolve();

    expect(root.getAttribute('data-state')).toBe('loading');
    expect(root.querySelector('.blok-image-uploading__label')?.textContent).toBe('Localized URL upload…');
    expect(root.querySelector('[data-role="filename"]')).toBeNull();
  });

  it('turns the image preview into the upload progress', async () => {
    const uploadByUrl = (): Promise<{ url: string }> => new Promise(() => undefined);
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl } }));
    const root = tool.render();
    root.querySelector<HTMLButtonElement>('[data-action="from-link"]')?.click();
    const input = root.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('url input missing');
    input.value = 'https://x/p.png';

    root.querySelector<HTMLButtonElement>('[data-action="submit-url"]')?.click();
    await Promise.resolve();

    expect(root.querySelector('[data-role="uploading"] [data-blok-media-preview="image"]')).not.toBeNull();
  });

  it('cancel button during upload returns to empty state', async () => {
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => new Promise(() => undefined) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await Promise.resolve();
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();
    expect(root.getAttribute('data-state')).toBe('empty');
  });
});

describe('ImageTool — error state', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('surfaces error-state element when upload rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-role="error-state"]')).not.toBeNull();
    expect(root.querySelector('[data-action="replace"]')).not.toBeNull();
  });

  it('upload error names the file and says the upload failed (not the broken-image title)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    const card = root.querySelector('[data-role="error-state"]');
    expect(card?.querySelector('.blok-image-error__title')?.textContent).toBe('p.png');
    expect(card?.querySelector('.blok-image-error__msg')?.textContent).toBe('tools.image.errorUploadFailed');
  });

  it('routes a FILE_TOO_LARGE rejection through human-readable copy (no raw error code leaks)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions({}, { maxSize: 5 }));
    const root = tool.render();
    const file = new File([new Uint8Array(50)], 'big.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    const msg = root.querySelector('[data-role="error-state"] .blok-image-error__msg');
    // Mock i18n echoes the key, so routing through i18n yields the key — never the raw "FILE_TOO_LARGE: 50 > 5".
    expect(msg?.textContent).toBe('tools.image.errorFileTooLarge');
    expect(msg?.textContent).not.toContain('FILE_TOO_LARGE');
  });

  it('upload error uses a distinct icon (data-variant) vs broken-image error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    const errEl = root.querySelector('[data-role="error-state"]');
    expect(errEl?.getAttribute('data-variant')).toBe('upload');
  });

  it('broken-image error carries data-variant="broken"', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 1 }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');
    img.dispatchEvent(new Event('error'));
    img.dispatchEvent(new Event('error'));
    const errEl = root.querySelector('[data-role="error-state"]');
    expect(errEl?.getAttribute('data-variant')).toBe('broken');
  });

  it('upload error shows BOTH retry and replace buttons', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('[data-action="retry"]')).not.toBeNull();
    expect(root.querySelector('[data-action="replace"]')).not.toBeNull();
  });

  it('retry after file upload error re-runs the uploader with the same file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uploadByFile = vi.fn().mockRejectedValue(new Error('boom'));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile } }));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByFile).toHaveBeenCalledTimes(1);
    root.querySelector<HTMLButtonElement>('[data-action="retry"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByFile).toHaveBeenCalledTimes(2);
    expect(uploadByFile).toHaveBeenLastCalledWith(file, expect.any(Object));
  });

  it('retry after URL fetch error re-runs uploader with the same URL', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uploadByUrl = vi.fn().mockRejectedValue(new Error('404'));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByUrl } }));
    const root = tool.render();
    const embed = root.querySelector<HTMLButtonElement>('[data-action="from-link"]');
    if (!embed) throw new Error('embed tab missing');
    embed.click();
    const input = root.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('url input missing');
    input.value = 'https://x/404.png';
    root.querySelector<HTMLButtonElement>('[data-action="submit-url"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-action="retry"]')).not.toBeNull();
    expect(root.querySelector('[data-action="replace"]')).not.toBeNull();
    expect(uploadByUrl).toHaveBeenCalledTimes(1);
    root.querySelector<HTMLButtonElement>('[data-action="retry"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByUrl).toHaveBeenCalledTimes(2);
    expect(uploadByUrl).toHaveBeenLastCalledWith('https://x/404.png', expect.any(Object));
  });

  it('retry click keeps error card mounted while upload is in flight (no flash to loading)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let resolveRetry!: () => void;
    const uploadByFile = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockImplementationOnce(() => new Promise<{ url: string; fileName: string }>((r) => {
        resolveRetry = () => r({ url: 'https://cdn/ok.png', fileName: 'p.png' });
      }));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile } }));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    const errorEl = root.querySelector('[data-role="error-state"]');
    expect(errorEl).not.toBeNull();
    const retryBtn = root.querySelector<HTMLButtonElement>('[data-action="retry"]');
    if (!retryBtn) throw new Error('retry missing');
    retryBtn.click();
    await Promise.resolve();
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-role="uploading"]')).toBeNull();
    expect(root.querySelector('[data-role="error-state"]')).toBe(errorEl);
    expect(root.getAttribute('data-retrying')).toBe('true');
    expect(retryBtn.disabled).toBe(true);
    resolveRetry();
    await new Promise((r) => setTimeout(r, 0));
    expect(root.getAttribute('data-state')).toBe('rendered');
    expect(root.getAttribute('data-retrying')).toBeNull();
  });

  it('retry click that fails again keeps the same error card and clears retrying flag', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uploadByFile = vi.fn().mockRejectedValue(new Error('still broken'));
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile } }));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    vi.useFakeTimers();
    root.querySelector<HTMLButtonElement>('[data-action="retry"]')?.click();
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);
    vi.useRealTimers();
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.getAttribute('data-retrying')).toBeNull();
    expect(root.querySelector<HTMLButtonElement>('[data-action="retry"]')?.disabled).toBe(false);
  });

  it('replace on error transitions to empty state', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tool = new ImageTool(createOptions(
      {},
      { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }
    ));
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    root.querySelector<HTMLButtonElement>('[data-action="replace"]')?.click();
    expect(root.getAttribute('data-state')).toBe('empty');
  });
});

describe('ImageTool — sending a failed upload again', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const failedUpload = async (
    uploadByFile: (file: File, options: { onProgress?: (percent: number) => void }) => Promise<{ url: string }>
  ): Promise<{ tool: ImageTool; root: HTMLElement; options: BlockToolConstructorOptions<ImageData, ImageConfig> }> => {
    const options = createOptions({}, { uploader: { uploadByFile } });
    const tool = new ImageTool(options);
    const root = tool.render();
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;

    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await vi.advanceTimersByTimeAsync(0);

    return { tool, root, options };
  };
  const card = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-role="error-state"]');
  const retry = (root: HTMLElement): void => {
    root.querySelector<HTMLButtonElement>('[data-action="retry"]')?.click();
  };

  it('turns the failed card into a sending card in place', async () => {
    const { root } = await failedUpload(vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockReturnValueOnce(new Promise(() => undefined)));
    const failed = card(root);

    retry(root);

    expect(card(root)).toBe(failed);
    expect(failed?.getAttribute('data-sending')).toBe('true');
    expect(failed?.getAttribute('aria-busy')).toBe('true');
    expect(failed?.querySelector('.blok-image-error__msg')?.textContent).toBe('Uploading…');
    expect(failed?.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(root.querySelector<HTMLButtonElement>('[data-action="replace"]')?.disabled).toBe(true);
  });

  it('fills the progress line from the uploader', async () => {
    const { root } = await failedUpload(vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockImplementationOnce((_file: File, { onProgress }: { onProgress?: (percent: number) => void }) => {
        onProgress?.(40);

        return new Promise(() => undefined);
      }));

    retry(root);
    await vi.advanceTimersByTimeAsync(0);

    const bar = card(root)?.querySelector('[role="progressbar"]');

    expect(bar?.getAttribute('aria-valuenow')).toBe('40');
    expect(bar?.hasAttribute('data-indeterminate')).toBe(false);
  });

  it('stays empty when a held resend failure lands after the user chose Replace', async () => {
    const { tool, root, options } = await failedUpload(vi.fn().mockRejectedValue(new Error('still broken')));

    retry(root);
    await vi.advanceTimersByTimeAsync(0);
    const items = tool.renderSettings() as unknown as Array<{ name?: string; onActivate?: () => void }>;
    items.find((item) => item.name === 'image-replace')?.onActivate?.();
    expect(root.getAttribute('data-state')).toBe('empty');
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);

    expect(root.getAttribute('data-state')).toBe('empty');
    expect(options.api.media.reportFailure).toHaveBeenCalledOnce();
  });

  it('keeps the sending card up for the whole send even when the server fails at once', async () => {
    const { root } = await failedUpload(vi.fn().mockRejectedValue(new Error('still broken')));

    retry(root);
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS - 50);

    expect(card(root)?.getAttribute('data-sending')).toBe('true');
    await vi.advanceTimersByTimeAsync(50);
    expect(card(root)?.hasAttribute('data-sending')).toBe(false);
    expect(card(root)?.getAttribute('data-resent')).toBe('true');
  });

  it('does not hold back a send that works', async () => {
    const { root } = await failedUpload(vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ url: 'https://cdn/ok.png' }));

    retry(root);
    await vi.advanceTimersByTimeAsync(0);

    expect(root.getAttribute('data-state')).toBe('rendered');
  });

  it('drains the failure from where the fill reached', async () => {
    const { root } = await failedUpload(vi.fn().mockRejectedValue(new Error('still broken')));

    retry(root);
    const sending = card(root);
    const fill = sending?.querySelector<HTMLElement>('.blok-image-error__fill');

    if (!sending || !fill) throw new Error('sending card or fill missing');
    vi.spyOn(sending, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 60));
    vi.spyOn(fill, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 184, 60));
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);

    expect(card(root)?.style.getPropertyValue('--blok-image-drain-from')).toBe('46%');
  });

  it('counts the tries on the card after each failed send', async () => {
    const { root } = await failedUpload(vi.fn().mockRejectedValue(new Error('still broken')));
    const count = (): string | null | undefined => card(root)?.querySelector('.blok-image-error__attempt')?.textContent;

    expect(count()).toBeUndefined();
    retry(root);
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);
    expect(count()).toBe('×2');
    retry(root);
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);
    expect(count()).toBe('×3');
  });

  it('develops the picture that a send brought back', async () => {
    const { root } = await failedUpload(vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ url: 'https://cdn/ok.png' }));

    retry(root);
    await vi.advanceTimersByTimeAsync(0);
    root.querySelector('img')?.dispatchEvent(new Event('load'));

    expect(root.querySelector('.blok-image-inner')?.getAttribute('data-developing')).toBe('true');
  });

  it('drops a held failure when the block is deleted during the send', async () => {
    const { tool, root, options } = await failedUpload(vi.fn().mockRejectedValue(new Error('still broken')));
    const report = vi.mocked(options.api.media.reportFailure);

    retry(root);
    await vi.advanceTimersByTimeAsync(0);
    report.mockClear();
    tool.removed();
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);

    expect(report).not.toHaveBeenCalled();
  });
});

describe('ImageTool — auto-retry on img load failure', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('first img error auto-retries the same src and shows loading overlay, stays RENDERED', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!img || !figure) throw new Error('DOM missing');

    img.dispatchEvent(new Event('error'));

    expect(root.getAttribute('data-state')).toBe('rendered');
    expect(figure.getAttribute('data-loading')).toBe('true');
    expect(img.getAttribute('src')).toBe('https://x/y.png');
    expect(root.querySelector('[data-role="error-state"]')).toBeNull();
  });

  it('load after auto-retry clears the loading overlay', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!img || !figure) throw new Error('DOM missing');

    img.dispatchEvent(new Event('error'));
    expect(figure.getAttribute('data-loading')).toBe('true');
    img.dispatchEvent(new Event('load'));
    expect(figure.getAttribute('data-loading')).toBeNull();
    expect(root.getAttribute('data-state')).toBe('rendered');
  });

  it('falls through to broken image state once the configured retries are exhausted', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 1 }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    img.dispatchEvent(new Event('error'));
    img.dispatchEvent(new Event('error'));

    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-role="error-state"]')).not.toBeNull();
  });

  it('broken image error explicitly says the image failed to load', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 1 }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    img.dispatchEvent(new Event('error'));
    img.dispatchEvent(new Event('error'));

    const title = root.querySelector('[data-role="error-state"] .blok-image-error__title');
    expect(title?.textContent).toBe('tools.image.errorImageFailedToLoad');
  });

  it('does not render the replace button on a broken image in readOnly mode', () => {
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 1 }), readOnly: true });
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    img.dispatchEvent(new Event('error'));
    img.dispatchEvent(new Event('error'));

    expect(root.querySelector('[data-role="error-state"]')).not.toBeNull();
    expect(root.querySelector('[data-action="replace"]')).toBeNull();
    expect(root.querySelector('[data-action="retry"]')).not.toBeNull();
  });
});

describe('ImageTool — configurable reload attempts', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('retries the img src 5 times by default before giving up', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    // 5 errors → 5 retries; still trying, never broken.
    for (let i = 0; i < 5; i++) {
      img.dispatchEvent(new Event('error'));
      expect(root.getAttribute('data-state')).toBe('rendered');
    }

    // 6th error exhausts the 5 retries and falls through to broken.
    img.dispatchEvent(new Event('error'));
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-role="error-state"]')).not.toBeNull();
  });

  it('honours a custom reloadAttempts count', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 2 }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    img.dispatchEvent(new Event('error'));
    img.dispatchEvent(new Event('error'));
    expect(root.getAttribute('data-state')).toBe('rendered');

    img.dispatchEvent(new Event('error'));
    expect(root.getAttribute('data-state')).toBe('error');
  });

  it('reloadAttempts: 0 goes broken on the first failure with no retry', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 }));
    const root = tool.render();
    const img = root.querySelector<HTMLImageElement>('img');
    if (!img) throw new Error('img missing');

    img.dispatchEvent(new Event('error'));
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.querySelector('[data-role="error-state"]')).not.toBeNull();
  });
});

describe('updateOverlayTier', () => {
  const tierOf = (width: number, height?: number): { tier: string | null; compact: string | null } => {
    const el = document.createElement('div');
    updateOverlayTier(el, width, height);
    return { tier: el.getAttribute('data-tier'), compact: el.getAttribute('data-compact') };
  };

  it('grows with the picture: compact, medium, large, full', () => {
    expect(tierOf(200)).toEqual({ tier: 'compact', compact: 'true' });
    expect(tierOf(300, 400)).toEqual({ tier: 'medium', compact: null });
    expect(tierOf(400, 400)).toEqual({ tier: 'large', compact: null });
    expect(tierOf(600, 400)).toEqual({ tier: 'full', compact: null });
  });

  it('zero width (detached) resolves to full, never compact', () => {
    expect(tierOf(0)).toEqual({ tier: 'full', compact: null });
  });

  it('collapses to compact when height below threshold even if width is wide', () => {
    expect(tierOf(600, 50)).toEqual({ tier: 'compact', compact: 'true' });
  });

  it('does not force compact when height omitted', () => {
    expect(tierOf(600)).toEqual({ tier: 'full', compact: null });
  });

  it('clears stale compact state when dimensions grow comfortable', () => {
    const el = document.createElement('div');
    el.setAttribute('data-compact', 'true');
    el.setAttribute('data-tier', 'compact');
    updateOverlayTier(el, 600, 200);
    expect(el.getAttribute('data-tier')).toBe('full');
    expect(el.getAttribute('data-compact')).toBeNull();
  });
});

describe('isTinyImage', () => {
  it('returns true when full-width render height is below threshold', () => {
    // 1400x80 natural image, 1000px container → rendered 57px tall
    expect(isTinyImage(1400, 80, 1000)).toBe(true);
  });

  it('returns false when full-width render height clears threshold', () => {
    // 1000x600 natural, 800px container → rendered 480px
    expect(isTinyImage(1000, 600, 800)).toBe(false);
  });

  it('returns false when any dimension is missing', () => {
    expect(isTinyImage(0, 80, 1000)).toBe(false);
    expect(isTinyImage(1400, 0, 1000)).toBe(false);
    expect(isTinyImage(1400, 80, 0)).toBe(false);
  });
});

describe('applyAutoFull', () => {
  it('sets data-auto-full="true" on root when image is tiny', () => {
    const root = document.createElement('div');
    applyAutoFull(root, { naturalWidth: 1400, naturalHeight: 80 }, 1000);
    expect(root.getAttribute('data-auto-full')).toBe('true');
  });

  it('does not set data-auto-full when image height is ample', () => {
    const root = document.createElement('div');
    applyAutoFull(root, { naturalWidth: 1000, naturalHeight: 600 }, 800);
    expect(root.getAttribute('data-auto-full')).toBeNull();
  });
});

describe('ImageTool — compact toolbar when figure is narrow', () => {
  let callbacks: ResizeObserverCallback[] = [];
  let OriginalResizeObserver: typeof ResizeObserver;

  beforeAll(() => {
    OriginalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class MockRO {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb); }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  });
  afterAll(() => {
    window.ResizeObserver = OriginalResizeObserver;
  });
  beforeEach(() => { callbacks = []; vi.clearAllMocks(); });
  afterEach(() => vi.restoreAllMocks());

  it('applies data-compact="true" to overlay when figure width is narrow', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const overlay = root.querySelector<HTMLElement>('[data-role="image-overlay"]');
    if (!figure || !overlay) throw new Error('dom missing');
    Object.defineProperty(figure, 'clientWidth', { configurable: true, value: 200 });
    for (const cb of callbacks) cb([], {} as ResizeObserver);
    expect(overlay.getAttribute('data-compact')).toBe('true');
  });

  it('removes data-compact when figure widens', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const overlay = root.querySelector<HTMLElement>('[data-role="image-overlay"]');
    if (!figure || !overlay) throw new Error('dom missing');
    Object.defineProperty(figure, 'clientWidth', { configurable: true, value: 200 });
    for (const cb of callbacks) cb([], {} as ResizeObserver);
    expect(overlay.getAttribute('data-compact')).toBe('true');
    Object.defineProperty(figure, 'clientWidth', { configurable: true, value: 600 });
    for (const cb of callbacks) cb([], {} as ResizeObserver);
    expect(overlay.getAttribute('data-compact')).toBeNull();
  });
});

describe('ImageTool — lightbox navigation wiring', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll('[role="dialog"][aria-modal="true"]').forEach((el) => el.remove());
  });

  const makeApiWithImages = (images: Array<{ id: string; data: ImageData | { url?: string } }>): API => {
    const blockStubs = images.map(({ id, data }) => ({
      id,
      name: 'image',
      preservedData: data,
    } as unknown as BlockAPI));

    return {
      styles: { block: 'blok-block' },
      i18n: { t: (k: string) => k, has: () => false },
      blocks: {
        getBlocksCount: (): number => blockStubs.length,
        getBlockByIndex: (i: number): BlockAPI | undefined => blockStubs[i],
      },
    } as unknown as API;
  };

  it('clicking the image opens lightbox with nav when the page has multiple image blocks', () => {
    const api = makeApiWithImages([
      { id: 'b1', data: { url: 'https://x/a.png', alt: 'a' } },
      { id: 'b2', data: { url: 'https://x/b.png', alt: 'b' } },
      { id: 'b3', data: { url: 'https://x/c.png', alt: 'c' } },
    ]);
    const block = { ...createMockBlock(), id: 'b2' } as BlockAPI;
    const tool = new ImageTool({
      ...createOptions({ url: 'https://x/b.png', alt: 'b' }, {}, block),
      api,
    });
    const root = tool.render();
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!imgEl) throw new Error('img missing');
    imgEl.click();
    const nav = document.querySelector('[data-role="lightbox-nav"]');
    expect(nav).not.toBeNull();
    // Starts on current block (index 1) → prev enabled, next enabled
    const prev = document.querySelector<HTMLButtonElement>('[data-action="lightbox-prev"]');
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    expect(prev?.disabled).toBe(false);
    expect(next?.disabled).toBe(false);
    // Clicking next advances to b3
    next?.click();
    const dialogImg = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(dialogImg?.getAttribute('src')).toBe('https://x/c.png');
  });

  const turned = {
    rotation: 90 as const,
    flipX: true,
    straighten: 2,
    filter: 'mono' as const,
    adjust: { brightness: 20 },
    naturalWidth: 400,
    naturalHeight: 300,
  };
  const turnedTransform = 'rotate(92deg) scaleX(-1)';
  const turnedFilter = 'grayscale(1) brightness(1.1)';
  const lightboxImg = (): HTMLImageElement | null =>
    document.querySelector<HTMLImageElement>('[role="dialog"] [data-role="lightbox-crop"] [data-role="image-plane"] img');

  it('passes rotation, mirror, straighten and filter to the lightbox from every entry point', () => {
    const open = (via: (tool: ImageTool, root: HTMLElement) => void): HTMLImageElement | null => {
      const tool = new ImageTool(createOptions({ url: 'https://x/t.png', crop: { x: 10, y: 10, w: 80, h: 80 }, ...turned }));
      const root = tool.render();
      via(tool, root);
      const img = lightboxImg();
      document.querySelectorAll('[role="dialog"][aria-modal="true"]').forEach((el) => el.remove());
      return img;
    };
    const viaClick = open((_tool, root) => root.querySelector<HTMLImageElement>('img')?.click());
    const viaOverlay = open((_tool, root) => root.querySelector<HTMLButtonElement>('[data-action="fullscreen"]')?.click());
    const viaMenu = open((tool) => {
      const items = tool.renderSettings() as Array<{ name?: string; onActivate?: () => void }>;
      items.find((i) => i.name === 'image-fullscreen')?.onActivate?.();
    });

    for (const img of [viaClick, viaOverlay, viaMenu]) {
      expect(img?.style.transform).toBe(turnedTransform);
      expect(img?.style.filter).toBe(turnedFilter);
    }
  });

  it('navigation items carry each block\'s edits', () => {
    const api = makeApiWithImages([
      { id: 'b1', data: { url: 'https://x/a.png' } },
      { id: 'b2', data: { url: 'https://x/b.png', ...turned } },
    ]);
    const block = { ...createMockBlock(), id: 'b1' } as BlockAPI;
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/a.png' }, {}, block), api });
    tool.render().querySelector<HTMLImageElement>('img')?.click();
    document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]')?.click();

    expect(lightboxImg()?.style.transform).toBe(turnedTransform);
    expect(lightboxImg()?.style.filter).toBe(turnedFilter);
  });

  it('does not render nav when page has only one image block', () => {
    const api = makeApiWithImages([
      { id: 'b1', data: { url: 'https://x/a.png' } },
    ]);
    const block = { ...createMockBlock(), id: 'b1' } as BlockAPI;
    const tool = new ImageTool({
      ...createOptions({ url: 'https://x/a.png' }, {}, block),
      api,
    });
    const root = tool.render();
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!imgEl) throw new Error('img missing');
    imgEl.click();
    expect(document.querySelector('[data-role="lightbox-nav"]')).toBeNull();
  });

  it('skips broken image blocks (error state) when collecting navigation items', () => {
    const makeImageHolder = (state: string): HTMLElement => {
      const holder = document.createElement('div');
      const root = document.createElement('div');
      root.setAttribute('data-blok-tool', 'image');
      root.setAttribute('data-state', state);
      holder.appendChild(root);
      return holder;
    };
    const blockStubs: BlockAPI[] = [
      { id: 'i1', name: 'image', preservedData: { url: 'https://x/a.png' }, holder: makeImageHolder('rendered') },
      { id: 'i2', name: 'image', preservedData: { url: 'https://x/broken.png' }, holder: makeImageHolder('error') },
      { id: 'i3', name: 'image', preservedData: { url: 'https://x/c.png' }, holder: makeImageHolder('rendered') },
    ] as unknown as BlockAPI[];
    const api = {
      styles: { block: 'blok-block' },
      i18n: { t: (k: string) => k, has: () => false },
      blocks: {
        getBlocksCount: (): number => blockStubs.length,
        getBlockByIndex: (i: number): BlockAPI | undefined => blockStubs[i],
      },
    } as unknown as API;
    const block = { ...createMockBlock(), id: 'i1' } as BlockAPI;
    const tool = new ImageTool({
      ...createOptions({ url: 'https://x/a.png' }, {}, block),
      api,
    });
    const root = tool.render();
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!imgEl) throw new Error('img missing');
    imgEl.click();
    const nav = document.querySelector('[data-role="lightbox-nav"]');
    expect(nav).not.toBeNull();
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    next?.click();
    const dialogImg = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    // Skips i2 (broken) and lands on i3 directly
    expect(dialogImg?.getAttribute('src')).toBe('https://x/c.png');
  });

  it('skips non-image blocks and blocks with empty url when collecting navigation items', () => {
    const blockStubs: BlockAPI[] = [
      { id: 'p1', name: 'paragraph', preservedData: { text: 'hi' } },
      { id: 'i1', name: 'image', preservedData: { url: 'https://x/a.png' } },
      { id: 'i2', name: 'image', preservedData: { url: '' } },
      { id: 'i3', name: 'image', preservedData: { url: 'https://x/c.png' } },
    ] as unknown as BlockAPI[];
    const api = {
      styles: { block: 'blok-block' },
      i18n: { t: (k: string) => k, has: () => false },
      blocks: {
        getBlocksCount: (): number => blockStubs.length,
        getBlockByIndex: (i: number): BlockAPI | undefined => blockStubs[i],
      },
    } as unknown as API;
    const block = { ...createMockBlock(), id: 'i1' } as BlockAPI;
    const tool = new ImageTool({
      ...createOptions({ url: 'https://x/a.png' }, {}, block),
      api,
    });
    const root = tool.render();
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!imgEl) throw new Error('img missing');
    imgEl.click();
    const nav = document.querySelector('[data-role="lightbox-nav"]');
    expect(nav).not.toBeNull();
    // Current image i1 is first in the navigable list → prev disabled, next enabled (i3 after)
    const prev = document.querySelector<HTMLButtonElement>('[data-action="lightbox-prev"]');
    const next = document.querySelector<HTMLButtonElement>('[data-action="lightbox-next"]');
    expect(prev?.disabled).toBe(true);
    expect(next?.disabled).toBe(false);
    next?.click();
    const dialogImg = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(dialogImg?.getAttribute('src')).toBe('https://x/c.png');
  });
});

describe('ImageTool — auto-retry loading dimensions', () => {
  class MockImage {
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public naturalWidth = 0;
    public naturalHeight = 0;
    public src = '';
    public static lastInstance: MockImage | null = null;
    constructor() {
      MockImage.lastInstance = this;
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    MockImage.lastInstance = null;
    vi.stubGlobal('Image', MockImage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it('applies probed aspect-ratio to the figure when retry begins', async () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/cat.png' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!figure || !imgEl) throw new Error('figure or img missing');

    imgEl.dispatchEvent(new Event('error'));
    expect(figure.getAttribute('data-loading')).toBe('true');

    await flushMicrotasks();
    const probe = MockImage.lastInstance;
    if (!probe) throw new Error('probe Image not constructed');
    probe.naturalWidth = 600;
    probe.naturalHeight = 300;
    probe.onload?.();
    await flushMicrotasks();

    expect(figure.style.aspectRatio).toBe('600 / 300');
    expect(figure.style.minHeight).toBe('0px');
  });

  it('does not set aspect-ratio when probe fails', async () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/bad.png' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!figure || !imgEl) throw new Error('figure or img missing');

    imgEl.dispatchEvent(new Event('error'));
    await flushMicrotasks();
    const probe = MockImage.lastInstance;
    if (!probe) throw new Error('probe Image not constructed');
    probe.onerror?.();
    await flushMicrotasks();

    expect(figure.style.aspectRatio).toBe('');
  });

  it('pre-sizes the figure on initial render when naturalWidth/naturalHeight are cached', () => {
    const tool = new ImageTool(createOptions({
      url: 'https://opaque.example.com/z.png',
      naturalWidth: 1600,
      naturalHeight: 900,
    }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');
    expect(figure.style.aspectRatio).toBe('1600 / 900');
  });

  it('pre-sizes the figure with the turned size for a quarter rotation', () => {
    const tool = new ImageTool(createOptions({
      url: 'https://opaque.example.com/z.png',
      naturalWidth: 1600,
      naturalHeight: 900,
      rotation: 90,
    }));
    const figure = tool.render().querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');
    expect(figure.style.aspectRatio).toBe('900 / 1600');
  });

  it('applies aspect-ratio synchronously from persisted naturalWidth/naturalHeight', async () => {
    const tool = new ImageTool(createOptions({
      url: 'https://opaque.example.com/x.png',
      naturalWidth: 1024,
      naturalHeight: 512,
    }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!figure || !imgEl) throw new Error('figure or img missing');

    imgEl.dispatchEvent(new Event('error'));
    expect(figure.style.aspectRatio).toBe('1024 / 512');
    expect(MockImage.lastInstance).toBeNull();
  });

  it('save() persists naturalWidth and naturalHeight', () => {
    const tool = new ImageTool(createOptions({
      url: 'https://x/y.png',
      naturalWidth: 640,
      naturalHeight: 480,
    }));
    tool.render();
    expect(tool.save()).toMatchObject({ naturalWidth: 640, naturalHeight: 480 });
  });

  it('skips Image probe when URL query params already encode dimensions', async () => {
    const tool = new ImageTool(createOptions({ url: 'https://cdn.example.com/cat.png?w=800&h=400' }));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const imgEl = root.querySelector<HTMLImageElement>('img');
    if (!figure || !imgEl) throw new Error('figure or img missing');

    imgEl.dispatchEvent(new Event('error'));
    await flushMicrotasks();

    expect(MockImage.lastInstance).toBeNull();
    expect(figure.style.aspectRatio).toBe('800 / 400');
  });
});

describe('ImageTool — GIF auto-conversion', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const gifFile = (): File => new File([new Uint8Array(8)], 'cat.gif', { type: 'image/gif' });

  const pasteGif = (tool: ImageTool): void => {
    const event = new CustomEvent('paste', { detail: { file: gifFile() } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
  };

  it('swaps to a control-free, autoplaying, looping video block when conversion succeeds', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 2, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    tool.render();
    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockConvert).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledWith(
      'video',
      expect.objectContaining({ autoplay: true, loop: true, hideControls: true, mimeType: 'video/webm' }),
      {}, 2, false, true,
    );
  });

  it('saves the picked GIF\'s file name as an edit before converting it', () => {
    mockConvert.mockReturnValue(new Promise(() => undefined));
    const block = createMockBlock();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 2, insert: vi.fn() };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions({}, {}, block), api });
    tool.render();

    pasteGif(tool);

    expect(tool.save().fileName).toBe('cat.gif');
    expect(block.dispatchChange).toHaveBeenCalledWith();
  });

  it('swaps to the video as data derived from the pick, not as a new edit', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    const scope = { open: false, options: undefined as unknown };
    const insertedInScope: boolean[] = [];
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = {
      getBlockIndex: () => 2,
      insert: vi.fn(() => insertedInScope.push(scope.open)),
      transactWithoutCapture: (fn: () => void, options?: unknown) => {
        scope.open = true;
        scope.options = options;
        fn();
        scope.open = false;
      },
    };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    tool.render();

    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));

    expect(insertedInScope).toEqual([true]);
    expect(scope.options).toEqual({ derivedFrom: 'b1', from: ['fileName'] });
  });

  it('falls back to a normal image upload when conversion returns null', async () => {
    mockConvert.mockResolvedValue(null);
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));
    expect(insert).not.toHaveBeenCalled();
    // blob-url image upload path → rendered image
    expect(root.querySelector('img')).not.toBeNull();
  });

  it('keeps a pasted GIF file as an image when no video tool is registered', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = {
      getToolsConfig: () => ({ tools: {} }),
      getBlockTools: () => [{ name: 'paragraph' }, { name: 'image' }],
    };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockConvert).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    // GIF is uploaded through the normal image path instead
    expect(root.querySelector('img')).not.toBeNull();
  });

  it('keeps a pasted GIF URL as an image when no video tool is registered', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = {
      getToolsConfig: () => ({ tools: {} }),
      getBlockTools: () => [],
    };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/cat.gif' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockConvert).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x/cat.gif');
  });

  it('does not convert when convertGifToVideo is false', async () => {
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions({}, { convertGifToVideo: false }), api });
    tool.render();
    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockConvert).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('falls back to normal image upload when conversion succeeds but WebM upload rejects', async () => {
    const webmBlob = new Blob([new Uint8Array([1])], { type: 'video/webm' });
    mockConvert.mockResolvedValue(webmBlob);
    const insert = vi.fn();
    const uploadByFile = vi.fn().mockRejectedValue(new Error('upload failed'));
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = {
      getToolsConfig: () => ({ tools: { video: { config: { uploader: { uploadByFile } } } } }),
      getBlockTools: () => [{ name: 'video' }],
    };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    pasteGif(tool);
    await new Promise((r) => setTimeout(r, 0));
    // The converted-WebM upload rejected, so swapToVideoBlock was never called
    expect(insert).not.toHaveBeenCalled();
    // The fallback uploadImageFile path ran, producing a blob-url image
    expect(root.querySelector('img')).not.toBeNull();
  });

  it('shows the converting label in the loading UI while GIF is being converted', async () => {
    // Keep conversion pending so we can inspect the loading UI
    mockConvert.mockImplementation(() => new Promise<Blob>(() => { /* never resolves */ }));
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert: vi.fn() };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    pasteGif(tool);
    // Flush the file.arrayBuffer() microtask so convertGifToWebm is called and the
    // renderState() inside convertGifToVideoBlock has run.
    await Promise.resolve();
    await Promise.resolve();
    const label = root.querySelector<HTMLElement>('.blok-image-uploading__label');
    expect(label).not.toBeNull();
    expect(label?.textContent).toBe('tools.image.converting');
  });

  it('converts a remote .gif URL when fetch succeeds', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 1, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/cat.gif' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(insert).toHaveBeenCalledWith('video', expect.objectContaining({ autoplay: true, loop: true, hideControls: true }), {}, 1, false, true);
  });

  it('keeps the GIF as an image when remote fetch is blocked (CORS)', async () => {
    mockConvert.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const insert = vi.fn();
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 1, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/cat.gif' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(insert).not.toHaveBeenCalled();
    expect(mockConvert).not.toHaveBeenCalled();
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x/cat.gif');
  });

  const videoApi = (insert: () => void): API => {
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };

    return api;
  };

  const heldConversion = (): { resolve: (blob: Blob | null) => void } => {
    const gate = { resolve: (_blob: Blob | null): void => undefined };

    mockConvert.mockImplementation(() => new Promise<Blob | null>((r) => {
      gate.resolve = r;
    }));

    return gate;
  };

  const cancel = (root: HTMLElement): void => {
    const button = root.querySelector<HTMLButtonElement>('[data-action="cancel"]');
    if (!button) throw new Error('cancel button missing');
    button.click();
  };

  it('does not swap to a video when the GIF conversion was cancelled', async () => {
    const conversion = heldConversion();
    const insert = vi.fn();
    const tool = new ImageTool({ ...createOptions(), api: videoApi(insert) });
    const root = tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    cancel(root);

    conversion.resolve(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    await new Promise((r) => setTimeout(r, 0));

    expect(insert).not.toHaveBeenCalled();
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('does not upload the GIF as an image when its cancelled conversion gives up', async () => {
    const conversion = heldConversion();
    const uploadByFile = vi.fn(async () => ({ url: 'https://cdn/cat.gif' }));
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByFile } }), api: videoApi(vi.fn()) });
    const root = tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    cancel(root);

    conversion.resolve(null);
    await new Promise((r) => setTimeout(r, 0));

    expect(uploadByFile).not.toHaveBeenCalled();
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('does not swap to a video when the GIF link conversion was cancelled', async () => {
    const conversion = heldConversion();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    const insert = vi.fn();
    const tool = new ImageTool({ ...createOptions(), api: videoApi(insert) });
    const root = tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/cat.gif' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    cancel(root);

    conversion.resolve(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    await new Promise((r) => setTimeout(r, 0));

    expect(insert).not.toHaveBeenCalled();
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('does not swap to a video when a newer image landed during the GIF conversion', async () => {
    const conversion = heldConversion();
    const insert = vi.fn();
    const tool = new ImageTool({ ...createOptions(), api: videoApi(insert) });
    const root = tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    const link = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/other.png' } }) as PatternPasteEvent;
    Object.defineProperty(link, 'type', { value: 'pattern' });
    tool.onPaste(link);

    conversion.resolve(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    await new Promise((r) => setTimeout(r, 0));

    expect(insert).not.toHaveBeenCalled();
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x/other.png');
  });

  it('labels a later link upload as uploading after a newer image replaced the GIF conversion', async () => {
    heldConversion();
    const uploadByUrl = (): Promise<{ url: string }> => new Promise(() => undefined);
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByUrl } }), api: videoApi(vi.fn()) });
    const root = tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    const link = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/other.png' } }) as PatternPasteEvent;
    Object.defineProperty(link, 'type', { value: 'pattern' });
    tool.onPaste(link);

    const img = document.createElement('img');
    img.setAttribute('src', 'https://x/p.png');
    const tag = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(tag, 'type', { value: 'tag' });
    tool.onPaste(tag);
    await Promise.resolve();

    expect(root.querySelector('.blok-image-uploading__label')?.textContent).toBe('tools.image.uploading');
  });

  it('does not upload the GIF when its block was deleted during the conversion', async () => {
    const conversion = heldConversion();
    const uploadByFile = vi.fn(async () => ({ url: 'https://cdn/cat.gif' }));
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => undefined, insert: vi.fn() };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByFile } }), api });
    tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    tool.removed();

    conversion.resolve(new Blob([new Uint8Array([1])], { type: 'video/webm' }));
    await new Promise((r) => setTimeout(r, 0));

    expect(uploadByFile).not.toHaveBeenCalled();
  });

  it('labels a link upload as uploading after a GIF conversion was cancelled', async () => {
    heldConversion();
    const uploadByUrl = (): Promise<{ url: string }> => new Promise(() => undefined);
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByUrl } }), api: videoApi(vi.fn()) });
    const root = tool.render();
    pasteGif(tool);
    await vi.waitFor(() => expect(mockConvert).toHaveBeenCalledOnce());
    cancel(root);
    root.querySelector<HTMLButtonElement>('[data-action="from-link"]')?.click();
    const input = root.querySelector<HTMLInputElement>('input[type="url"]');
    if (!input) throw new Error('url input missing');
    input.value = 'https://x/p.png';

    root.querySelector<HTMLButtonElement>('[data-action="submit-url"]')?.click();
    await Promise.resolve();

    expect(root.querySelector('.blok-image-uploading__label')?.textContent).toBe('tools.image.uploading');
  });

  it('shows the converting label in the loading UI while a remote GIF URL is being converted', async () => {
    // Keep conversion pending so we can inspect the loading UI before it resolves.
    mockConvert.mockImplementation(() => new Promise<Blob>(() => { /* never resolves */ }));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    const api = createMockApi();
    (api as unknown as { blocks: unknown }).blocks = { getBlockIndex: () => 0, insert: vi.fn() };
    (api as unknown as { tools: unknown }).tools = { getToolsConfig: () => ({ tools: {} }), getBlockTools: () => [{ name: 'video' }] };
    const tool = new ImageTool({ ...createOptions(), api });
    const root = tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/anim.gif' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    // Flush fetch + arrayBuffer microtasks so convertGifUrlToVideoBlock reaches convertGifToWebm.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const label = root.querySelector<HTMLElement>('.blok-image-uploading__label');
    expect(label).not.toBeNull();
    expect(label?.textContent).toBe('tools.image.converting');
  });
});

describe('ImageTool — an upload belongs to the pick that started it', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const pasteFile = (tool: ImageTool, name = 'p.png'): void => {
    const file = new File([new Uint8Array(10)], name, { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;
    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
  };

  const heldUpload = (): { uploadByFile: () => Promise<{ url: string }>; resolve: (url: string) => void } => {
    const gate: { resolve: (url: string) => void } = { resolve: () => undefined };

    return {
      uploadByFile: () => new Promise((r) => {
        gate.resolve = (url) => r({ url });
      }),
      resolve: (url) => gate.resolve(url),
    };
  };

  it('saves the picked file name as an edit when the pick starts the upload', () => {
    const block = createMockBlock();
    const { uploadByFile } = heldUpload();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile } }, block));
    tool.render();

    pasteFile(tool);

    expect(tool.save().fileName).toBe('p.png');
    expect(block.dispatchChange).toHaveBeenCalledWith();
  });

  it('reports the finished upload as derived, not as a new edit', async () => {
    const block = createMockBlock();
    const upload = heldUpload();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile: upload.uploadByFile } }, block));
    tool.render();
    pasteFile(tool);
    await Promise.resolve();

    upload.resolve('https://cdn/p.png');
    await new Promise((r) => setTimeout(r, 0));

    expect(block.dispatchChange).toHaveBeenLastCalledWith({ derived: true, from: ['fileName'] });
    expect(tool.save().url).toBe('https://cdn/p.png');
  });

  it('drops an upload that finishes after the block got another image', async () => {
    const block = createMockBlock();
    const upload = heldUpload();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile: upload.uploadByFile } }, block));
    tool.render();
    pasteFile(tool);
    await Promise.resolve();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/other.png' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);

    upload.resolve('https://cdn/p.png');
    await new Promise((r) => setTimeout(r, 0));

    expect(tool.save().url).toBe('https://x/other.png');
  });

  it('drops an upload that finishes after it was cancelled', async () => {
    const block = createMockBlock();
    const upload = heldUpload();
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile: upload.uploadByFile } }, block));
    const root = tool.render();
    pasteFile(tool);
    await Promise.resolve();
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    upload.resolve('https://cdn/p.png');
    await new Promise((r) => setTimeout(r, 0));

    expect(tool.save().url).toBe('');
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('stays empty and reports nothing when a cancelled upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gate: { reject: (err: Error) => void } = { reject: () => undefined };
    const uploadByFile = (): Promise<{ url: string }> => new Promise((_, reject) => {
      gate.reject = reject;
    });
    const options = createOptions({}, { uploader: { uploadByFile } });
    const tool = new ImageTool(options);
    const root = tool.render();
    pasteFile(tool);
    await Promise.resolve();
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    gate.reject(new Error('boom'));
    await new Promise((r) => setTimeout(r, 0));

    expect(root.getAttribute('data-state')).toBe('empty');
    expect(options.api.media.reportFailure).not.toHaveBeenCalled();
  });

  it('stays empty and reports nothing when a cancelled link upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gate: { reject: (err: Error) => void } = { reject: () => undefined };
    const uploadByUrl = (): Promise<{ url: string }> => new Promise((_, reject) => {
      gate.reject = reject;
    });
    const options = createOptions({}, { uploader: { uploadByUrl } });
    const tool = new ImageTool(options);
    const root = tool.render();
    const img = document.createElement('img');
    img.setAttribute('src', 'https://x/p.png');
    const event = new CustomEvent('paste', { detail: { data: img } }) as HTMLPasteEvent;
    Object.defineProperty(event, 'type', { value: 'tag' });
    tool.onPaste(event);
    await Promise.resolve();
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    gate.reject(new Error('boom'));
    await new Promise((r) => setTimeout(r, 0));

    expect(root.getAttribute('data-state')).toBe('empty');
    expect(options.api.media.reportFailure).not.toHaveBeenCalled();
  });

  it('keeps a pasted image link a tracked edit', () => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({}, {}, block));
    tool.render();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/y.png' } }) as PatternPasteEvent;
    Object.defineProperty(event, 'type', { value: 'pattern' });

    tool.onPaste(event);

    expect(block.dispatchChange).toHaveBeenLastCalledWith();
  });
});

describe('ImageTool — variants', () => {
  const variants = [
    { url: 'https://x/a.avif', mimeType: 'image/avif' },
    { url: 'https://x/a.jpg', mimeType: 'image/jpeg' },
  ];

  const pasteLink = (tool: ImageTool, url: string): void => {
    const event = new CustomEvent('paste', { detail: { key: 'image', data: url } }) as PatternPasteEvent;

    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
  };

  const pasteFile = (tool: ImageTool, file: File): void => {
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;

    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
  };

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('saves stored variants and drops malformed ones', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/a.jpg', variants: [
      variants[0],
      { url: 'javascript:1', mimeType: 'image/webp' },
      variants[1],
    ] }));

    expect(tool.save().variants).toEqual(variants);
  });

  it('omits variants from saved data when there are none', () => {
    expect('variants' in new ImageTool(createOptions({ url: 'https://x/a.jpg' })).save()).toBe(false);
  });

  it('drops old variants when the user pastes a link instead', async () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/a.jpg', variants }));

    tool.render();
    pasteLink(tool, 'https://y/b.png');
    await new Promise((r) => setTimeout(r, 0));

    expect(tool.save().url).toBe('https://y/b.png');
    expect(tool.save().variants).toBeUndefined();
  });

  it('stores the variants a finished upload returns', async () => {
    const uploadByFile = vi.fn(async (file: File) => ({ url: `https://cdn/${file.name}` }));
    const api = {
      ...createMockApi(),
      config: { media: { formats: { image: ['jpeg'] } } },
    } as unknown as API;
    const tool = new ImageTool({ ...createOptions({}, { uploader: { uploadByFile } }), api });

    mockProduce.mockResolvedValueOnce([
      { file: new Blob(['a'], { type: 'image/avif' }), mimeType: 'image/avif' },
      { file: new Blob(['j'], { type: 'image/jpeg' }), mimeType: 'image/jpeg' },
    ]);
    tool.render();
    pasteFile(tool, new File([new Uint8Array(10)], 'p.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(tool.save().url).toBe('https://cdn/p.jpg'));

    expect(tool.save().variants).toEqual([
      { url: 'https://cdn/p.avif', mimeType: 'image/avif' },
      { url: 'https://cdn/p.jpg', mimeType: 'image/jpeg' },
    ]);
  });

  it('clears variants when a plain upload replaces a converted image', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:new');
    const tool = new ImageTool(createOptions({ url: 'https://x/a.jpg', variants }));

    tool.render();
    pasteFile(tool, new File([new Uint8Array(10)], 'p.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(tool.save().url).toBe('blob:new'));

    expect(tool.save().variants).toBeUndefined();
  });
});

describe('ImageTool — stale variants', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('does not save variants that describe another image', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/NEW.jpg', variants: [
      { url: 'https://x/a.avif', mimeType: 'image/avif' },
      { url: 'https://x/a.jpg', mimeType: 'image/jpeg' },
    ] }));

    expect(tool.save().variants).toBeUndefined();
  });
});

const renderRenderedImage = (
  data: Partial<ImageData> = {},
  opts: { readOnly?: boolean } = {}
): { root: HTMLElement; tool: ImageTool } => {
  const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png', ...data }), readOnly: opts.readOnly ?? false });
  const root = tool.render();
  document.body.appendChild(root);

  return { root, tool };
};

describe('ImageTool — image chrome wiring', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('draws no ring around the picture', () => {
    const { root } = renderRenderedImage();

    expect(root.querySelector('[data-role="image-selection-ring"]')).toBeNull();
  });

  it('keeps the islands inside the picture even when there is room above', () => {
    const { root } = renderRenderedImage();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!figure) throw new Error('figure missing');
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => ({ top: 300, left: 0, width: 400, height: 300, right: 400, bottom: 600 }) });
    figure.dispatchEvent(new MouseEvent('mouseenter'));

    expect(root.querySelector('[data-role="image-overlay"]')?.hasAttribute('data-islands-placement')).toBe(false);
  });

  it('marks the root as resizing and draws no size label while a handle is dragged', () => {
    const { root } = renderRenderedImage({ alignment: 'left', width: 60 });
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!figure || !handle) throw new Error('figure or handle missing');
    const rect = (width: number): DOMRect => ({ left: 0, right: width, width, top: 300, bottom: 600, height: 300, x: 0, y: 300, toJSON: () => ({}) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(600) });
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => rect(1000) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, pointerId: 1, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { clientX: -80, pointerId: 1, bubbles: true }));

    expect(root.getAttribute('data-resizing')).toBe('true');
    expect(root.querySelector('[data-role="image-resize-readout"]')).toBeNull();
    expect(figure.style.width).toBe('51.2%');

    handle.dispatchEvent(new PointerEvent('pointerup', { clientX: -80, pointerId: 1, bubbles: true }));

    expect(root.hasAttribute('data-resizing')).toBe(false);
  });

  it('closes the block toolbar when a handle is pressed, as Notion hides the gutter', () => {
    const api = createMockApi();
    const tool = new ImageTool({ ...createOptions({ url: 'https://x/y.png' }), api });
    const root = tool.render();
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, pointerId: 1, bubbles: true }));

    expect(api.toolbar.close).toHaveBeenCalledTimes(1);
  });

  it('clears the resizing mark on a click that never moved', () => {
    const { root } = renderRenderedImage();
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    root.setAttribute('data-resizing', 'true');

    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, pointerId: 1, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, pointerId: 1, bubbles: true }));

    expect(root.hasAttribute('data-resizing')).toBe(false);
  });
});

describe('ImageTool — chrome sized to the picture, not the caption', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('publishes the picture height so the ring, dots and alt pill ignore the caption row', () => {
    const { root } = renderRenderedImage({ caption: 'A caption' });
    const figure = root.querySelector<HTMLElement>('[data-role="image-figure"]');
    const img = figure?.querySelector('img');
    if (!figure || !img) throw new Error('figure or img missing');
    Object.defineProperty(img, 'offsetHeight', { value: 320, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 800, configurable: true });

    img.dispatchEvent(new Event('load'));

    // Written on the parts that read it: on the figure it would restyle the whole picture every eased resize frame.
    const readers = figure.querySelectorAll<HTMLElement>(':scope > [data-role="resize-handle"], :scope > .blok-image-alt-pill');

    expect(readers.length).toBeGreaterThan(1);
    readers.forEach((el) => expect(el.style.getPropertyValue('--blok-image-media-height')).toBe('320px'));
    expect(figure.style.getPropertyValue('--blok-image-media-height')).toBe('');
  });
});

describe('ImageTool — destroy', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('adds no window scroll listener that destroy would have to drop', () => {
    const add = vi.spyOn(window, 'addEventListener');
    renderRenderedImage();

    expect(add).not.toHaveBeenCalledWith('scroll', expect.anything(), expect.anything());
  });
});

describe('ImageTool — snap guides', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('draws no snap lines while a handle is dragged', () => {
    const { root } = renderRenderedImage({ alignment: 'left', width: 60 });
    const figure = root.querySelector<HTMLElement>('[data-role="image-figure"]');
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!figure || !handle) throw new Error('figure or handle missing');
    const rect = (width: number): DOMRect => ({ left: 0, right: width, width, top: 300, bottom: 600, height: 300, x: 0, y: 300, toJSON: () => ({}) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(600) });
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => rect(1000) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, pointerId: 1, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { clientX: -80, pointerId: 1, bubbles: true }));

    expect(root.querySelector('[data-role="image-snap-guides"]')).toBeNull();
    expect(figure.style.width).toBe('51.2%');
  });
});

describe('ImageTool — failure reporting', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const pasteFile = (tool: ImageTool): void => {
    const file = new File([new Uint8Array(10)], 'p.png', { type: 'image/png' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;

    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
  };

  const imgOf = (root: HTMLElement): HTMLImageElement => {
    const img = root.querySelector<HTMLImageElement>('img');

    if (!img) throw new Error('img missing');

    return img;
  };

  it('reports a load failure once reloads run out', () => {
    const options = createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 });
    const tool = new ImageTool(options);
    const root = tool.render();

    imgOf(root).dispatchEvent(new Event('error'));

    expect(options.api.media.reportFailure).toHaveBeenCalledWith(expect.objectContaining({ blockId: 'b1', tool: 'image', kind: 'load', url: 'https://x/y.png' }));
  });

  it('does not report while reloads remain', () => {
    const options = createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 2 });
    const tool = new ImageTool(options);
    const root = tool.render();

    imgOf(root).dispatchEvent(new Event('error'));

    expect(options.api.media.reportFailure).not.toHaveBeenCalled();
  });

  it('reports an upload failure with a retry that re-runs the upload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uploadByFile = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ url: 'https://x/ok.png' });
    const options = createOptions({}, { uploader: { uploadByFile } });
    const tool = new ImageTool(options);

    tool.render();
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    const [ [ reported ] ] = vi.mocked(options.api.media.reportFailure).mock.calls;

    expect(reported).toEqual(expect.objectContaining({ blockId: 'b1', tool: 'image', kind: 'upload' }));
    reported.retry();
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByFile).toHaveBeenCalledTimes(2);
  });

  it('does not report when onUploadError dismisses the error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) }, onUploadError: () => false });
    const tool = new ImageTool(options);

    tool.render();
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));

    expect(options.api.media.reportFailure).not.toHaveBeenCalled();
  });

  it('clears when the image finally loads', () => {
    const options = createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 });
    const tool = new ImageTool(options);
    const root = tool.render();

    imgOf(root).dispatchEvent(new Event('error'));
    const [ [ reported ] ] = vi.mocked(options.api.media.reportFailure).mock.calls;

    reported.retry();
    imgOf(root).dispatchEvent(new Event('load'));

    expect(options.api.media.clearFailure).toHaveBeenCalledWith('b1', { recovered: true });
  });

  it('shows the picked file on the card when its upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }));
    const root = tool.render();

    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    const card = root.querySelector('[data-role="error-state"]');

    expect(card?.getAttribute('data-variant')).toBe('upload');
    expect(card?.querySelector('.blok-image-error__icon img')?.getAttribute('src')).toBe('blob:preview');
    expect(card?.querySelector('.blok-image-error__title')?.textContent).toBe('p.png');
  });

  it('shows no thumbnail for a failed SVG upload, so no SVG blob opens as the host', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const tool = new ImageTool(createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } }));
    const root = tool.render();
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg', { type: 'image/svg+xml' });
    const event = new CustomEvent('paste', { detail: { file } }) as FilePasteEvent;

    Object.defineProperty(event, 'type', { value: 'file' });
    tool.onPaste(event);
    await new Promise((r) => setTimeout(r, 0));
    const card = root.querySelector('[data-role="error-state"]');

    expect(card?.querySelector('.blok-image-error__title')?.textContent).toBe('logo.svg');
    expect(card?.querySelector('.blok-image-error__icon img')).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('keeps a broken image in the shape it was saved with', () => {
    const options = createOptions({ url: 'https://x/y.png', width: 40, naturalWidth: 1200, naturalHeight: 800 }, { reloadAttempts: 0 });
    const root = new ImageTool(options).render();

    imgOf(root).dispatchEvent(new Event('error'));
    const card = root.querySelector<HTMLElement>('[data-role="error-state"]');

    expect(card?.style.aspectRatio).toBe('1200 / 800');
    expect(card?.style.width).toBe('40%');
  });

  it('shows the picked file in the notice when its upload fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } });
    const tool = new ImageTool(options);

    tool.render();
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));

    expect(options.api.media.reportFailure).toHaveBeenCalledWith(expect.objectContaining({ kind: 'upload', preview: 'blob:preview' }));
  });

  it('frees the notice preview when the block is removed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } });
    const tool = new ImageTool(options);

    tool.render();
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    tool.removed();
    await Promise.resolve();

    expect(revoke).toHaveBeenCalledWith('blob:preview');
  });

  it('shows the failed upload again on a rebuilt block (undo), with its preview and a live Retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const uploadByFile = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ url: 'https://x/ok.png' });
    const options = createOptions({}, { uploader: { uploadByFile } });
    const block = options.block;

    options.api.blocks = { ...options.api.blocks, getBlocksCount: () => 1, getBlockByIndex: () => block };
    const first = new ImageTool(options);

    first.render();
    pasteFile(first);
    await new Promise((r) => setTimeout(r, 0));

    // Undo rebuilds the block: a new instance with the same id and data.
    const rebuilt = new ImageTool({ ...options, data: { url: '' } });
    const root = rebuilt.render();

    first.removed();
    await Promise.resolve();
    vi.mocked(options.api.media.reportFailure).mockClear();
    rebuilt.rendered();

    expect(revoke).not.toHaveBeenCalled();
    expect(root.getAttribute('data-state')).toBe('error');
    expect(root.textContent).toContain('p.png');
    expect(options.api.media.reportFailure).toHaveBeenCalledWith(expect.objectContaining({ blockId: 'b1', kind: 'upload', preview: 'blob:preview' }));
    root.querySelector<HTMLElement>('[data-action="retry"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadByFile).toHaveBeenCalledTimes(2);
  });

  it('keeps the same preview when the same file fails again, so the thumbnail never blinks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } });
    const tool = new ImageTool(options);
    const root = tool.render();

    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    vi.useFakeTimers();
    vi.mocked(options.api.media.reportFailure).mock.calls[0][0].retry();
    await vi.advanceTimersByTimeAsync(RESEND_STAGE_MS);
    vi.useRealTimers();

    expect(root.querySelector<HTMLImageElement>('[data-role="error-state"] img')?.getAttribute('src')).toBe('blob:first');
    expect(create).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('frees the old preview when a different file fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } });
    const tool = new ImageTool(options);

    tool.render();
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));

    expect(revoke).toHaveBeenCalledWith('blob:first');
  });

  it('clears when the user swaps the failed image for the empty uploader', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const options = createOptions({}, { uploader: { uploadByFile: () => Promise.reject(new Error('boom')) } });
    const tool = new ImageTool(options);
    const root = tool.render();

    pasteFile(tool);
    await new Promise((r) => setTimeout(r, 0));
    vi.mocked(options.api.media.clearFailure).mockClear();
    root.querySelector<HTMLButtonElement>('[data-role="error-state"] [data-action="replace"]')?.click();

    expect(root.getAttribute('data-state')).toBe('empty');
    expect(options.api.media.clearFailure).toHaveBeenCalledWith('b1', undefined);
  });

  it('does not report a load failure that lands after the block was removed', () => {
    const options = createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 });
    const tool = new ImageTool(options);
    const root = tool.render();
    const img = imgOf(root);

    tool.removed();
    img.dispatchEvent(new Event('error'));

    expect(options.api.media.reportFailure).not.toHaveBeenCalled();
  });

  it('marks its error card and Retry for the Show spotlight', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 }));
    const root = tool.render();

    imgOf(root).dispatchEvent(new Event('error'));
    const card = root.querySelector('[data-blok-spotlight-target]');

    expect(card?.getAttribute('data-role')).toBe('error-state');
    expect(card?.querySelector('[data-blok-spotlight-focus]')?.getAttribute('data-action')).toBe('retry');
  });

  it('clears when the block is removed', () => {
    const options = createOptions({ url: 'https://x/y.png' });
    const tool = new ImageTool(options);

    tool.render();
    tool.removed();

    expect(options.api.media.clearFailure).toHaveBeenCalledWith('b1', undefined);
  });
});

describe('ImageTool — retrying a broken image', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const brokenTool = (): { tool: ImageTool; root: HTMLElement; retry: () => void; img: () => HTMLImageElement } => {
    const options = createOptions({ url: 'https://x/y.png' }, { reloadAttempts: 0 });
    const tool = new ImageTool(options);
    const root = tool.render();
    const img = (): HTMLImageElement => {
      const el = root.querySelector<HTMLImageElement>('img');

      if (!el) throw new Error('img missing');

      return el;
    };

    img().dispatchEvent(new Event('error'));
    const [ [ reported ] ] = vi.mocked(options.api.media.reportFailure).mock.calls;

    return { tool, root, retry: () => reported.retry(), img };
  };

  it('keeps the failed card on screen, mending, while the image reloads', () => {
    const { root, retry, img } = brokenTool();

    retry();

    const card = root.querySelector('[data-role="mend-state"]');

    expect(root.getAttribute('data-mending')).toBe('true');
    expect(card?.getAttribute('aria-busy')).toBe('true');
    expect(root.querySelector('[data-role="error-state"]')).toBeNull();
    expect(img().getAttribute('src')).toBe('https://x/y.png');
    expect(root.getAttribute('data-state')).toBe('rendered');
  });

  it('develops the image when the reload succeeds', () => {
    const { root, retry, img } = brokenTool();

    retry();
    img().dispatchEvent(new Event('load'));

    expect(root.hasAttribute('data-mending')).toBe(false);
    expect(root.querySelector('[data-role="mend-state"]')).toBeNull();
    expect(root.querySelector('.blok-image-inner')?.getAttribute('data-developing')).toBe('true');
  });

  it('breaks the card apart again when the reload fails', () => {
    const { root, retry, img } = brokenTool();

    retry();
    img().dispatchEvent(new Event('error'));

    const card = root.querySelector('[data-role="error-state"]');

    expect(card?.getAttribute('data-unmended')).toBe('true');
    expect(root.hasAttribute('data-mending')).toBe(false);
    expect(root.hasAttribute('data-retrying')).toBe(false);
    expect(card?.querySelector<HTMLButtonElement>('[data-action="retry"]')?.disabled).toBe(false);
  });

  it('stops mending when the image is replaced mid-retry, so the empty state shows', () => {
    const { tool, root, retry } = brokenTool();

    retry();
    const replace = (tool.renderSettings() as unknown[]).find((item): item is { onActivate: () => void } =>
      typeof item === 'object' && item !== null && 'name' in item && item.name === 'image-replace');

    replace?.onActivate();

    expect(root.hasAttribute('data-mending')).toBe(false);
    expect(root.getAttribute('data-state')).toBe('empty');
  });

  it('anchors block controls to the block root while mending, not the hidden caption', () => {
    const { tool, root, retry } = brokenTool();

    retry();

    expect(tool.getToolbarAnchorElement()).toBe(root);
    expect(tool.getContentOffset(document.body)).toBeUndefined();
  });

  it('does not play the break-apart on the first failure', () => {
    const { root } = brokenTool();

    expect(root.querySelector('[data-role="error-state"]')?.hasAttribute('data-unmended')).toBe(false);
  });
});

describe('ImageTool — save() geometry and adjust', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('keeps rotation, mirror, straighten, filter and adjust', () => {
    const tool = new ImageTool(createOptions({
      url: 'https://x/y.png',
      rotation: 90,
      flipX: true,
      straighten: 12.34,
      filter: 'mono',
      adjust: { brightness: 20, contrast: 0, saturation: -150 },
    }));

    expect(tool.save()).toEqual({
      url: 'https://x/y.png',
      rotation: 90,
      flipX: true,
      straighten: 12.3,
      filter: 'mono',
      adjust: { brightness: 20, saturation: -100 },
    });
  });

  it('drops default and invalid values', () => {
    const bad: unknown = {
      url: 'https://x/y.png',
      rotation: 45,
      flipX: 'yes',
      straighten: 0,
      filter: '',
      filterStrength: 30,
      adjust: { brightness: 0, contrast: 0, saturation: 0 },
    };
    const tool = new ImageTool(createOptions(bad as Partial<ImageData>));

    expect(tool.save()).toEqual({ url: 'https://x/y.png' });
  });

  it('keeps a filter name this host does not know, and its strength', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', filter: 'other-host-look', filterStrength: 40 }));

    expect(tool.save()).toEqual({ url: 'https://x/y.png', filter: 'other-host-look', filterStrength: 40 });
  });

  it('omits full strength', () => {
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', filter: 'noir', filterStrength: 100 }));

    expect(tool.save()).toEqual({ url: 'https://x/y.png', filter: 'noir' });
  });

  it('renders a host filter at its strength from the tool config', () => {
    const config: ImageConfig = { filters: [{ name: 'brand', title: 'Brand', css: 'sepia(0.8)' }] };
    const root = new ImageTool(createOptions({ url: 'https://x/y.png', filter: 'brand', filterStrength: 50 }, config)).render();

    expect(root.querySelector<HTMLImageElement>('[data-role="image-figure"] img')?.style.filter).toBe('sepia(0.4)');
  });

  it('shows a host filter in the lightbox too', () => {
    const config: ImageConfig = { filters: [{ name: 'brand', title: 'Brand', css: 'sepia(0.8)' }] };
    const root = new ImageTool(createOptions({ url: 'https://x/y.png', filter: 'brand' }, config)).render();

    root.querySelector<HTMLImageElement>('img')?.click();
    expect(document.querySelector<HTMLImageElement>('[role="dialog"] img')?.style.filter).toBe('sepia(0.8)');
    document.querySelectorAll('[role="dialog"]').forEach((el) => el.remove());
  });

  it('omits every new key for an old document', () => {
    const saved = new ImageTool(createOptions({ url: 'https://x/y.png' })).save();

    expect(Object.keys(saved)).toEqual(['url']);
  });
});

describe('ImageTool — paper and graphite', () => {
  let resizeCallbacks: ResizeObserverCallback[] = [];
  let OriginalResizeObserver: typeof ResizeObserver;

  beforeAll(() => {
    OriginalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class MockRO {
      constructor(cb: ResizeObserverCallback) { resizeCallbacks.push(cb); }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  });
  afterAll(() => {
    window.ResizeObserver = OriginalResizeObserver;
  });
  beforeEach(() => {
    resizeCallbacks = [];
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const flush = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

  it('reads the picture once it loads and tones the chrome', async () => {
    const { root } = renderRenderedImage();
    const img = root.querySelector('img');
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');
    if (!img || !figure) throw new Error('image missing');

    img.dispatchEvent(new Event('load'));
    await flush();

    expect(sampleToneGrid).toHaveBeenCalledWith(img, expect.objectContaining({ url: 'https://x/y.png' }), expect.anything());
    expect(applyTones).toHaveBeenLastCalledWith(figure, expect.objectContaining({ width: 1 }));
  });

  it('read-only has no chrome, so it reads nothing', async () => {
    const { root } = renderRenderedImage({}, { readOnly: true });

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();

    expect(sampleToneGrid).not.toHaveBeenCalled();
  });

  it('a sample that lands after a re-render does not tone the old, detached figure', async () => {
    const pending: Array<(g: { width: number; height: number; luminance: Float32Array }) => void> = [];

    vi.mocked(sampleToneGrid).mockImplementationOnce(() => new Promise((r) => { pending.push(r); }));
    const { root } = renderRenderedImage();

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();
    vi.mocked(applyTones).mockClear();
    pending.forEach((resolve) => resolve({ width: 1, height: 1, luminance: new Float32Array([0]) }));
    await flush();

    const detached = vi.mocked(applyTones).mock.calls.filter(([fig]) => !fig.isConnected);

    expect(pending).toHaveLength(1);
    expect(detached).toHaveLength(0);
  });

  it('a re-render of the same picture keeps its tones at once and reads no pixels again', async () => {
    const { root } = renderRenderedImage({ caption: 'hi' });

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();
    root.querySelector<HTMLButtonElement>('[data-action="caption-toggle"]')?.click();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');

    // Before the new img loads: the last tones are already on the new chrome.
    expect(stampTones).toHaveBeenLastCalledWith(figure, { 'image-overlay': 'graphite' });
    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();

    expect(sampleToneGrid).toHaveBeenCalledTimes(1);
    expect(applyTones).toHaveBeenLastCalledWith(figure, expect.objectContaining({ width: 1 }));
  });

  it('a resize re-maps the controls over the same grid', async () => {
    const { root } = renderRenderedImage();
    const figure = root.querySelector<HTMLElement>('.blok-image-inner');

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();
    vi.mocked(applyTones).mockClear();
    resizeCallbacks.at(-1)?.([], {} as ResizeObserver);

    expect(applyTones).toHaveBeenCalledWith(figure, expect.objectContaining({ width: 1 }));
  });

  it('before its first sample lands, a resize stamps nothing', () => {
    renderRenderedImage();
    resizeCallbacks.at(-1)?.([], {} as ResizeObserver);

    expect(applyTones).not.toHaveBeenCalled();
  });

  it('a different picture drops the old tones and reads its own pixels', async () => {
    const { root, tool } = renderRenderedImage();

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();
    vi.mocked(stampTones).mockClear();
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/other.png' } }) as PatternPasteEvent;

    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await flush();

    expect(stampTones).not.toHaveBeenCalledWith(expect.anything(), { 'image-overlay': 'graphite' });
    root.querySelector('img')?.dispatchEvent(new Event('load'));
    await flush();

    expect(sampleToneGrid).toHaveBeenCalledTimes(2);
  });

  it('a sample of the old picture that lands after a new one is pasted never reaches the new chrome', async () => {
    const pending: Array<(g: { width: number; height: number; luminance: Float32Array }) => void> = [];

    vi.mocked(sampleToneGrid).mockImplementationOnce(() => new Promise((r) => { pending.push(r); }));
    const { root, tool } = renderRenderedImage();

    root.querySelector('img')?.dispatchEvent(new Event('load'));
    const event = new CustomEvent('paste', { detail: { key: 'image', data: 'https://x/other.png' } }) as PatternPasteEvent;

    Object.defineProperty(event, 'type', { value: 'pattern' });
    tool.onPaste(event);
    await flush();
    const stale = { width: 9, height: 9, luminance: new Float32Array(81) };

    pending.forEach((resolve) => resolve(stale));
    await flush();
    vi.mocked(applyTones).mockClear();
    resizeCallbacks.at(-1)?.([], {} as ResizeObserver);

    expect(applyTones).not.toHaveBeenCalledWith(expect.anything(), stale);
  });
});


describe('ImageTool — whole-pixel slot, as Notion draws a page', () => {
  const observed: Array<{ cb: ResizeObserverCallback; target: Element }> = [];
  let OriginalResizeObserver: typeof ResizeObserver;

  beforeAll(() => {
    OriginalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class MockRO {
      private readonly cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(target: Element): void { observed.push({ cb: this.cb, target }); }
      unobserve(): void {}
      disconnect(): void {}
    };
  });
  afterAll(() => {
    window.ResizeObserver = OriginalResizeObserver;
  });
  beforeEach(() => { observed.length = 0; vi.clearAllMocks(); });
  afterEach(() => vi.restoreAllMocks());

  it('pads a fractional image height up to the next whole pixel', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const watcher = observed.find((entry) => entry.target === root);

    watcher?.cb([{ target: root, contentRect: { height: 469.766 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);

    expect(root.style.getPropertyValue('--_blok-image-slot')).toBe('0.234px');
  });

  it('adds nothing to a whole-pixel height', () => {
    const tool = new ImageTool(createOptions({ url: 'u' }));
    const root = tool.render();
    const watcher = observed.find((entry) => entry.target === root);

    watcher?.cb([{ target: root, contentRect: { height: 470 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);

    expect(root.style.getPropertyValue('--_blok-image-slot')).toBe('0px');
  });
});

describe('ImageTool — the selection plate hugs the picture', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('makes the figure, with its caption, the block\'s one hugging plate part', () => {
    const root = new ImageTool(createOptions({ url: 'https://x/y.png', size: 'sm' })).render();
    const figure = root.querySelector(':scope > .blok-image-inner');

    expect(root.hasAttribute('data-blok-plate-parts')).toBe(true);
    expect(figure?.hasAttribute('data-blok-plate-part')).toBe(true);
    expect(figure?.hasAttribute('data-blok-plate-hug')).toBe(true);
  });

  it('gives an empty block its plain plate', () => {
    expect(new ImageTool(createOptions()).render().hasAttribute('data-blok-plate-parts')).toBe(false);
  });
});

describe('ImageTool — full width', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const rect = (left: number, width: number): DOMRect => ({ left, right: left + width, width, top: 0, bottom: 300, height: 300, x: left, y: 0, toJSON: () => ({}) });

  /** A top-level image in a 1000px editor: the root spans 720 at x 140, its picture 704. */
  const mount = (data: Partial<ImageData>): { tool: ImageTool; root: HTMLElement; figure: HTMLElement } => {
    const block = createMockBlock();
    const tool = new ImageTool(createOptions({ url: 'https://x/y.png', ...data }, {}, block));
    const root = tool.render();
    const editor = document.createElement('div');
    const holder = document.createElement('div');
    const content = document.createElement('div');
    editor.setAttribute('data-blok-redactor', '');
    holder.setAttribute('data-blok-element', '');
    content.setAttribute('data-blok-element-content', '');
    content.appendChild(root);
    holder.appendChild(content);
    editor.appendChild(holder);
    document.body.appendChild(editor);
    root.style.paddingLeft = '8px';
    root.style.paddingRight = '8px';
    Object.defineProperty(editor, 'getBoundingClientRect', { value: () => rect(0, 1000) });
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => rect(140, 720) });
    const figure = root.querySelector<HTMLElement>('[data-role="image-figure"]');
    if (!figure) throw new Error('figure missing');

    return { tool, root, figure };
  };

  const drag = (figure: HTMLElement, dx: number, edge = 'right'): void => {
    const handle = figure.querySelector<HTMLElement>(`[data-role="resize-handle"][data-edge="${edge}"]`);
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, clientY: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 500 + dx, clientY: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 500 + dx, clientY: 500, bubbles: true }));
  };

  it('draws saved full-width data at the page width with Notion\'s 320px crop', () => {
    const { figure } = mount({ fullWidth: true });

    expect(figure.hasAttribute('data-full-width')).toBe(true);
    expect(figure.style.getPropertyValue('--blok-image-crop-height')).toBe('320px');
    expect(figure.style.width).toBe('');
    // renderImage's inline zero margin would pin it in the column.
    expect(figure.style.margin).toBe('');
  });

  it('goes full width when dragged within a step of the page width, and saves it', () => {
    const { tool, figure } = mount({ width: 100 });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(148, 704) });

    // Page width 1000 - 16 = 984; centred, a 120px drag makes 944, within 48 of it.
    drag(figure, 120);

    expect(figure.hasAttribute('data-full-width')).toBe(true);
    expect(tool.save()).toMatchObject({ fullWidth: true });
  });

  it('grows past the column while dragged short of the page, then lands back in the column', () => {
    const { tool, figure } = mount({ width: 100 });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(148, 704) });
    const handle = figure.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    // Centred: 50px makes 804, 100 past the column and short of the 984 page.
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 550, bubbles: true }));

    expect(figure.hasAttribute('data-full-width')).toBe(true);
    expect(figure.style.marginLeft).toBe('-50px');
    expect(figure.style.marginRight).toBe('-50px');

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 550, bubbles: true }));

    expect(figure.hasAttribute('data-full-width')).toBe(false);
    expect(figure.style.width).toBe('100%');
    expect(tool.save().fullWidth).toBeUndefined();
  });

  it('leaves the column width after 16px of travel, as Notion\'s picture', () => {
    const widthAfter = (dx: number): string => {
      const { figure } = mount({ width: 100 });
      Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(148, 704) });
      drag(figure, dx);

      return figure.style.width;
    };

    expect(widthAfter(-15)).toBe('100%');
    // 656 of 704.
    expect(widthAfter(-16)).toBe('93.18%');
  });

  // r12-notion item 4: each step eases over 0.2s, but a change made by the first pointermove jumps.
  it('eases its width steps from the second move of a side drag, as Notion\'s picture', () => {
    const { figure } = mount({ width: 100 });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(148, 704) });
    const handle = figure.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 480, bubbles: true }));
    expect(figure.hasAttribute('data-resize-ease')).toBe(false);
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 470, bubbles: true }));
    expect(figure.hasAttribute('data-resize-ease')).toBe(true);
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 470, bubbles: true }));
    expect(figure.hasAttribute('data-resize-ease')).toBe(false);
  });

  // USER rule: a picture is never under 10% of its column (ImageData.width is 10–100), on the drag path too.
  it('stops a dragged picture at 10% of its column, live and on release', () => {
    const { tool, figure } = mount({ width: 100 });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(148, 704) });
    const handle = figure.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!handle) throw new Error('handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 100, bubbles: true }));
    expect(figure.style.width).toBe('10%');
    expect(figure.hasAttribute('data-resize-blocked')).toBe(true);
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 100, bubbles: true }));

    expect(figure.style.width).toBe('10%');
    expect(tool.save().width).toBe(10);
  });

  it('leaves full width when dragged in, and drops its height', () => {
    const { tool, figure } = mount({ fullWidth: true, fullWidthHeight: 400 });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(8, 984) });

    drag(figure, -200);

    expect(figure.hasAttribute('data-full-width')).toBe(false);
    const saved = tool.save();
    expect(saved.fullWidth).toBeUndefined();
    expect(saved.fullWidthHeight).toBeUndefined();
    expect(saved.width).toBe(79.55);
  });

  it('sets the crop height from the bottom handle', () => {
    const { tool, figure } = mount({ fullWidth: true });
    const handle = figure.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="bottom"]');
    if (!handle) throw new Error('bottom handle missing');
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 100, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 180, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 180, bubbles: true }));

    expect(figure.style.getPropertyValue('--blok-image-crop-height')).toBe('400px');
    expect(tool.save()).toMatchObject({ fullWidth: true, fullWidthHeight: 400 });
  });
});
