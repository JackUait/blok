import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { API, BlockAPI, BlockTool, BlockToolConstructorOptions } from '../../../../types';
import type { MenuConfig } from '../../../../types/tools/menu-config';
import type { AudioConfig, AudioData } from '../../../../types/tools/audio';
import type * as CoverPickerModule from '../../../../src/tools/audio/cover-picker';
import { AudioTool } from '../../../../src/tools/audio';
import { leakedListeners } from '../../../helpers/listener-leaks';

const toMenuArray = (config: MenuConfig): Array<Record<string, unknown>> => {
  return (Array.isArray(config) ? config : [config]) as Array<Record<string, unknown>>;
};

vi.mock('../../../../src/tools/audio/metadata', () => ({
  readTrackMetadata: vi.fn().mockResolvedValue({}),
  resolveCover: vi.fn().mockResolvedValue(undefined),
}));

const coverPickerCalls: Array<{
  anchor: HTMLElement;
  trigger?: HTMLElement;
  onFile: (f: File) => void;
  onUrl: (u: string) => void;
  onClose?: () => void;
  surface?: string;
  current?: string;
  handle: { close: ReturnType<typeof vi.fn>; setError: ReturnType<typeof vi.fn>; settle: ReturnType<typeof vi.fn> };
}> = [];
/** Set to hold the picker's `settle()` open; call the stored function to let it go. */
const coverSettle: { hold: boolean; release: Array<() => void> } = { hold: false, release: [] };

vi.mock('../../../../src/tools/audio/cover-picker', async (importOriginal) => {
  const actual = await importOriginal<typeof CoverPickerModule>();
  return {
    ...actual,
    openCoverPicker: vi.fn((o: {
      anchor: HTMLElement;
      trigger?: HTMLElement;
      onFile: (f: File) => void;
      onUrl: (u: string) => void;
      onClose?: () => void;
      surface?: string;
      current?: string;
    }) => {
      const handle = {
        close: vi.fn(),
        setError: vi.fn(),
        settle: vi.fn(() => (coverSettle.hold ? new Promise<void>((resolve) => { coverSettle.release.push(resolve); }) : Promise.resolve())),
      };
      coverPickerCalls.push({
        anchor: o.anchor,
        trigger: o.trigger,
        onFile: o.onFile,
        onUrl: o.onUrl,
        onClose: o.onClose,
        surface: o.surface,
        current: o.current,
        handle,
      });
      return handle;
    }),
  };
});

vi.mock('../../../../src/tools/audio/waveform', () => ({
  decodePeaks: vi.fn().mockResolvedValue(null),
  attachWaveform: vi.fn().mockReturnValue({ destroy: vi.fn() }),
}));

vi.mock('../../../../src/tools/audio/wire', () => ({
  attachWire: vi.fn(() => ({ destroy: vi.fn() })),
}));

// Helper to get the mocked decodePeaks function after module mocking
async function getDecodePeaksMock() {
  const mod = await import('../../../../src/tools/audio/waveform');
  return mod.decodePeaks as ReturnType<typeof vi.fn>;
}

const uploaderInstances = vi.hoisted(
  () => [] as Array<{ handleFile: ReturnType<typeof vi.fn>; handleUrl: ReturnType<typeof vi.fn> }>,
);

vi.mock('../../../../src/tools/audio/uploader', () => {
  class AudioUploadError extends Error {
    constructor(public readonly code: string, public readonly detail?: string) {
      super(code);
    }
  }
  class Uploader {
    handleFile = vi.fn().mockResolvedValue({ url: 'https://cdn/track.mp3', fileName: 'track.mp3' });
    handleUrl = vi.fn().mockResolvedValue({ url: 'https://cdn/track.mp3' });
    constructor() {
      uploaderInstances.push(this);
    }
  }
  return { AudioUploadError, Uploader };
});

/**
 * The editor's asset-kind-routed uploader. Cover art goes through this, NOT
 * through the audio tool's own `config.uploader`.
 */
const uploaderApi = {
  uploadByFile: vi.fn(async (file: File) => ({ url: `https://cdn/${file.name}` })),
  uploadByUrl: vi.fn(async (url: string) => ({ url })),
  isConfigured: vi.fn(() => true),
};

const createMockApi = (messages: Record<string, string> = {}): API => ({
  styles: { block: 'blok-block' },
  i18n: {
    t: (k: string) => messages[k] ?? k,
    has: (k: string) => k in messages,
  },
  uploader: uploaderApi,
} as unknown as API);

const createMockBlock = (): BlockAPI => ({
  id: 'a1',
  name: 'audio',
  holder: document.createElement('div'),
  dispatchChange: vi.fn(),
} as unknown as BlockAPI);

const opts = (
  data: Partial<AudioData> = {},
  config: AudioConfig = {},
  block?: BlockAPI,
): BlockToolConstructorOptions<AudioData, AudioConfig> => ({
  data: { url: '', ...data },
  config,
  api: createMockApi(),
  block: block ?? createMockBlock(),
  readOnly: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  coverPickerCalls.length = 0;
  coverSettle.hold = false;
  coverSettle.release.length = 0;
  uploaderInstances.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Force prefers-reduced-motion so caption toggles take the instant path. */
const setReducedMotion = (reduced: boolean): void => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
};

describe('AudioTool', () => {
  it('renders an empty state when there is no url', () => {
    const tool = new AudioTool(opts());
    const root = tool.render();
    expect(root.querySelector('.blok-media-empty')).not.toBeNull();
  });

  it('renders an <audio> without native controls when a url is present', () => {
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3' }));
    const root = tool.render();
    const audio = root.querySelector('[data-role="audio-media"]');
    expect(audio).not.toBeNull();
    expect((audio as HTMLAudioElement).hasAttribute('controls')).toBe(false);
  });

  it('an offscreen player downloads nothing until it nears the viewport', () => {
    const near: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];

    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        near.push(callback);
      }
      public observe(): void {}
      public disconnect(): void {}
    });
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3' }));
    const audio = tool.render().querySelector('audio');

    expect(audio?.getAttribute('preload')).toBe('none');

    near.forEach((fire) => fire([{ isIntersecting: true }]));

    expect(audio?.getAttribute('preload')).toBe('metadata');
  });

  it('save() returns only defined fields', () => {
    const tool = new AudioTool(opts({ url: 'u', title: 'T', artist: 'A', width: 50, alignment: 'center', loop: true }));
    tool.render();
    expect(tool.save()).toEqual({ url: 'u', title: 'T', artist: 'A', width: 50, alignment: 'center', loop: true });
  });

  it('validate() requires a non-empty url', () => {
    const tool = new AudioTool(opts());
    expect(tool.validate({ url: '' })).toBe(false);
    expect(tool.validate({ url: 'u' })).toBe(true);
  });

  it('toolbox uses the music icon and audio titleKey', () => {
    expect(AudioTool.toolbox).toMatchObject({ titleKey: 'audio' });
    const tb = AudioTool.toolbox;
    const entry = Array.isArray(tb) ? tb[0] : tb;
    expect(entry.icon).toContain('<svg');
  });

  it('pasteConfig claims audio files and the audio URL pattern', () => {
    const cfg = AudioTool.pasteConfig;
    if (cfg === false) throw new Error('pasteConfig is false');
    expect(cfg.files?.mimeTypes).toContain('audio/*');
    expect(cfg.patterns?.audio).toBeInstanceOf(RegExp);
  });

  it('with sources "url" ignores a pasted file (no upload)', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
    const tool = new AudioTool(opts({ url: '' }, { sources: 'url' }));
    tool.render();
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'track.mp3', { type: 'audio/mpeg' }) } } as never);
    await Promise.resolve();
    await Promise.resolve();
    expect(tool.save().url).toBe('');
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('shows a URL upload status once without inventing a filename', async () => {
    const tool = new AudioTool({
      ...opts({ url: '' }),
      api: createMockApi({
        'tools.image.uploadingLabel': 'Localized file upload',
        'tools.audio.uploading': 'Localized audio URL upload…',
      }),
    });
    const root = tool.render();
    const uploader = uploaderInstances.at(-1);
    if (!uploader) throw new Error('uploader instance not captured');
    uploader.handleUrl.mockImplementation(() => new Promise(() => undefined));

    tool.onPaste({ type: 'pattern', detail: { data: 'https://x/y.mp3' } } as never);
    await Promise.resolve();

    expect(root.getAttribute('data-state')).toBe('loading');
    expect(root.querySelector('.blok-image-uploading__label')?.textContent)
      .toBe('Localized audio URL upload…');
    expect(root.querySelector('[data-role="filename"]')).toBeNull();
  });

  it('turns the audio preview into the upload progress', async () => {
    const tool = new AudioTool(opts({ url: '' }));
    const root = tool.render();
    const uploader = uploaderInstances.at(-1);
    if (!uploader) throw new Error('uploader instance not captured');
    uploader.handleUrl.mockImplementation(() => new Promise(() => undefined));

    tool.onPaste({ type: 'pattern', detail: { data: 'https://x/y.mp3' } } as never);
    await Promise.resolve();

    expect(root.querySelector('[data-role="uploading"] [data-blok-media-preview="audio"]')).not.toBeNull();
  });

  it('shows a Google Drive-specific error when the link needs an upload backend', async () => {
    const { AudioUploadError } = await import('../../../../src/tools/audio/uploader');
    const tool = new AudioTool(opts({ url: '' }, { sources: 'url' }));
    const el = tool.render();
    const uploader = uploaderInstances.at(-1);
    if (!uploader) throw new Error('uploader instance not captured');
    uploader.handleUrl.mockRejectedValue(new AudioUploadError('GOOGLE_DRIVE_NEEDS_UPLOADER'));

    const urlInput = el.querySelector<HTMLInputElement>('input[type="url"]');
    const submit = el.querySelector<HTMLButtonElement>('[data-action="submit-url"]');
    if (!urlInput || !submit) throw new Error('embed input not rendered');
    urlInput.value = 'https://drive.google.com/file/d/1kEpLxTdbrbEFMCUNSIrMkxCixC20ELrM/view';
    urlInput.dispatchEvent(new Event('input'));
    submit.click();
    await Promise.resolve();
    await Promise.resolve();

    const error = el.querySelector('[data-role="audio-error"]');
    expect(error?.querySelector('[data-role="audio-error-title"]')?.textContent).toBe('Google Drive audio can’t play here');
    expect(error?.querySelector('[data-role="audio-error-message"]')?.textContent).toBe('Download the file and upload it here instead.');
  });

  it('shows a OneDrive-specific error when the link needs an upload backend', async () => {
    const { AudioUploadError } = await import('../../../../src/tools/audio/uploader');
    const tool = new AudioTool(opts({ url: '' }, { sources: 'url' }));
    const el = tool.render();
    const uploader = uploaderInstances.at(-1);
    if (!uploader) throw new Error('uploader instance not captured');
    uploader.handleUrl.mockRejectedValue(new AudioUploadError('ONEDRIVE_NEEDS_UPLOADER'));

    const urlInput = el.querySelector<HTMLInputElement>('input[type="url"]');
    const submit = el.querySelector<HTMLButtonElement>('[data-action="submit-url"]');
    if (!urlInput || !submit) throw new Error('embed input not rendered');
    urlInput.value = 'https://1drv.ms/u/c/17750f2933f7e87c/IQBN_hw867fDQrdv3T1itaFiAetZng_WW2PVYK_wQnKWQu4';
    urlInput.dispatchEvent(new Event('input'));
    submit.click();
    await Promise.resolve();
    await Promise.resolve();

    const error = el.querySelector('[data-role="audio-error"]');
    expect(error?.querySelector('[data-role="audio-error-title"]')?.textContent).toBe('OneDrive audio can’t play here');
    expect(error?.querySelector('[data-role="audio-error-message"]')?.textContent).toBe('Download the file and upload it here instead.');
  });

  describe('error state', () => {
    const failDriveLink = async (config: AudioConfig, readOnly = false): Promise<HTMLElement> => {
      const { AudioUploadError } = await import('../../../../src/tools/audio/uploader');
      const tool = new AudioTool({ ...opts({ url: '' }, config), readOnly });
      const el = tool.render();
      const uploader = uploaderInstances.at(-1);
      if (!uploader) throw new Error('uploader instance not captured');
      uploader.handleUrl.mockRejectedValue(new AudioUploadError('GOOGLE_DRIVE_NEEDS_UPLOADER'));
      tool.onPaste({ type: 'pattern', detail: { data: 'https://drive.google.com/file/d/abc/view' } } as never);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      return el;
    };

    it('marks a Google Drive failure so the card can name the service', async () => {
      const el = await failDriveLink({});
      const error = el.querySelector('[data-role="audio-error"]');
      expect(error?.getAttribute('data-reason')).toBe('google-drive');
    });

    it('shows a share-link failure as one of the four broken objects', async () => {
      const el = await failDriveLink({});
      const scene = el.querySelector('[data-role="audio-error"]')?.getAttribute('data-scene');
      expect(['shattered', 'ink-burst', 'sand', 'pulled-plug']).toContain(scene);
    });

    it('lets the user upload the downloaded file straight from the error', async () => {
      const el = await failDriveLink({});
      const input = el.querySelector<HTMLInputElement>('[data-role="audio-error"] input[type="file"]');
      if (!input) throw new Error('upload input not rendered');
      const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' });
      Object.defineProperty(input, 'files', { value: [file] });
      input.dispatchEvent(new Event('change'));

      expect(uploaderInstances.at(-1)?.handleFile).toHaveBeenCalledWith(file, expect.anything());
    });

    it('offers no upload when the tool only takes links', async () => {
      const el = await failDriveLink({ sources: 'url' });
      expect(el.querySelector('[data-role="audio-error"] [data-action="upload"]')).toBeNull();
    });

    it('offers no upload in read-only mode', async () => {
      const el = await failDriveLink({}, true);
      expect(el.querySelector('[data-role="audio-error"] [data-action="upload"]')).toBeNull();
    });
  });

  it('with sources "upload" ignores a pasted URL pattern (no url set)', async () => {
    const tool = new AudioTool(opts({ url: '' }, { sources: 'upload' }));
    tool.render();
    tool.onPaste({ type: 'pattern', detail: { data: 'https://x/y.mp3' } } as never);
    await Promise.resolve();
    await Promise.resolve();
    expect(tool.save().url).toBe('');
  });

  it('setReadOnly(true) locks the editable title', () => {
    const tool = new AudioTool(opts({ url: 'u', title: 'T' }));
    const root = tool.render();
    tool.setReadOnly(true);
    const title = root.querySelector('[data-role="audio-title"]');
    expect(title?.getAttribute('contenteditable')).toBe('false');
  });

  it('I1: removed() sets destroyed flag and enrichment no longer calls dispatchChange', async () => {
    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: '' }, {}, block));
    tool.render();
    // Trigger upload path which fires async enrichment
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'track.mp3', { type: 'audio/mpeg' }) } } as never);
    // Remove block before enrichment resolves
    tool.removed();
    // Flush all microtasks
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    // The initial applyResult calls dispatchChange once; after removal no further calls
    const callCount = (block.dispatchChange as ReturnType<typeof vi.fn>).mock.calls.length;
    // Advance another tick to ensure enrichment callbacks ran
    await Promise.resolve();
    expect((block.dispatchChange as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callCount);
    expect((tool as unknown as { destroyed: boolean }).destroyed).toBe(true);
  });

  it('I2: null peaks (jsdom) does not call dispatchChange or set peaks', async () => {
    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: '' }, {}, block));
    tool.render();
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'track.mp3', { type: 'audio/mpeg' }) } } as never);
    // Flush all microtasks so enrichment callbacks run
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(tool.save().peaks).toBeUndefined();
    // Once for the pick and once for the upload, not again for null peaks.
    expect(vi.mocked(block.dispatchChange).mock.calls).toEqual([[], [{ derived: true, from: ['fileName'] }]]);
  });

  it('I3m: decoded motion is cached in data and round-trips through save()', async () => {
    const decodePeaksMock = await getDecodePeaksMock();
    decodePeaksMock.mockResolvedValueOnce({ peaks: [0.1, 0.5, 1], duration: 8, motion: 'AQAAAAAAAA==' });

    const tool = new AudioTool(opts({ url: '' }, {}, createMockBlock()));
    tool.render();
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'track.mp3', { type: 'audio/mpeg' }) } } as never);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(tool.save().motion).toBe('AQAAAAAAAA==');
  });

  it('I3n: saved motion round-trips, and a non-string motion is dropped', () => {
    expect(new AudioTool(opts({ url: 'https://x/y.mp3', motion: 'AQAAAAAAAA==' })).save().motion).toBe('AQAAAAAAAA==');
    expect(new AudioTool(opts({ url: 'https://x/y.mp3', motion: 5 as never })).save()).not.toHaveProperty('motion');
    expect(new AudioTool(opts({ url: 'https://x/y.mp3' })).save()).not.toHaveProperty('motion');
  });

  it('I3: decoded peaks and duration are cached in data and round-trip through save()', async () => {
    const decodePeaksMock = await getDecodePeaksMock();
    decodePeaksMock.mockResolvedValueOnce({ peaks: [0.1, 0.5, 1], duration: 8 });

    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: '' }, {}, block));
    tool.render();
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'track.mp3', { type: 'audio/mpeg' }) } } as never);
    // Flush all microtasks so enrichment callbacks run
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(tool.save().peaks).toEqual([0.1, 0.5, 1]);
    expect(tool.save().duration).toBe(8);
    // A decoded waveform is not the user's edit.
    expect(block.dispatchChange).toHaveBeenLastCalledWith({ derived: true, from: ['url'] });
  });

  describe('URL-insert enrichment (waveform + metadata from fetched bytes)', () => {
    const insertUrl = (tool: AudioTool): void => {
      tool.onPaste({ type: 'pattern', detail: { data: 'https://x/y.mp3' } } as never);
    };

    it('fetches the resolved URL and caches decoded peaks and duration', async () => {
      const decodePeaksMock = await getDecodePeaksMock();
      decodePeaksMock.mockResolvedValueOnce({ peaks: [0.2, 0.8], duration: 12 });
      const blob = new Blob([new Uint8Array(4)], { type: 'audio/mpeg' });
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob) });
      vi.stubGlobal('fetch', fetchMock);

      const tool = new AudioTool(opts({ url: '' }));
      tool.render();
      insertUrl(tool);

      await vi.waitFor(() => expect(tool.save().peaks).toEqual([0.2, 0.8]));
      expect(tool.save().duration).toBe(12);
      expect(fetchMock).toHaveBeenCalledWith('https://cdn/track.mp3');
      const decoded = decodePeaksMock.mock.calls[0]?.[0] as File;
      expect(decoded.type).toBe('audio/mpeg');
    });

    it('extracts title and artist from the fetched bytes', async () => {
      const metadata = await import('../../../../src/tools/audio/metadata');
      (metadata.readTrackMetadata as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({ title: 'Song', artist: 'Band' });
      const blob = new Blob([new Uint8Array(4)], { type: 'audio/mpeg' });
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob) }));

      const tool = new AudioTool(opts({ url: '' }));
      tool.render();
      insertUrl(tool);

      await vi.waitFor(() => expect(tool.save().title).toBe('Song'));
      expect(tool.save().artist).toBe('Band');
    });

    it('fails soft when the fetch is blocked (CORS): player stays, no peaks, no error state', async () => {
      const block = createMockBlock();
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

      const tool = new AudioTool(opts({ url: '' }, {}, block));
      const root = tool.render();
      insertUrl(tool);

      await vi.waitFor(() => expect(tool.save().url).toBe('https://cdn/track.mp3'));
      await Promise.resolve();
      await Promise.resolve();
      expect(tool.save().peaks).toBeUndefined();
      expect(root.querySelector('[data-role="audio-media"]')).not.toBeNull();
      expect(root.querySelector('[data-role="audio-error"]')).toBeNull();
      // The link is the edit; the upload lands as derived data.
      expect(vi.mocked(block.dispatchChange).mock.calls).toEqual([[], [{ derived: true, from: ['url'] }]]);
    });

    it('discards a stale fetch result when the audio was replaced meanwhile', async () => {
      const decodePeaksMock = await getDecodePeaksMock();
      decodePeaksMock.mockResolvedValue({ peaks: [0.9], duration: 3 });
      let resolveFirst: (v: { ok: boolean; blob: () => Promise<Blob> }) => void = () => {};
      const firstFetch = new Promise((r) => { resolveFirst = r; });
      const fetchMock = vi.fn().mockReturnValueOnce(firstFetch);
      vi.stubGlobal('fetch', fetchMock);

      const tool = new AudioTool(opts({ url: '' }));
      tool.render();
      insertUrl(tool);
      await Promise.resolve();
      await Promise.resolve();

      // Replace the audio before the first fetch resolves
      const uploader = uploaderInstances.at(-1);
      uploader?.handleUrl.mockResolvedValue({ url: 'https://cdn/other.mp3' });
      fetchMock.mockRejectedValueOnce(new TypeError('no bytes for the second'));
      insertUrl(tool);
      await Promise.resolve();
      await Promise.resolve();

      resolveFirst({ ok: true, blob: () => Promise.resolve(new Blob([new Uint8Array(2)], { type: 'audio/mpeg' })) });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(tool.save().url).toBe('https://cdn/other.mp3');
      expect(tool.save().peaks).toBeUndefined();
    });
  });

  it('caption round-trip: blur on [data-role="audio-caption"] updates save().caption', () => {
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: '', captionVisible: true }));
    const root = tool.render();
    const captionEl = root.querySelector<HTMLElement>('[data-role="audio-caption"]');
    expect(captionEl).not.toBeNull();
    captionEl!.textContent = 'My caption';
    captionEl!.dispatchEvent(new Event('blur'));
    expect(tool.save().caption).toBe('My caption');
  });

  it('uses the localized caption placeholder when config does not override it', () => {
    const tool = new AudioTool({
      ...opts({ url: 'https://x/y.mp3', captionVisible: true }),
      api: createMockApi({ 'tools.audio.captionPlaceholder': 'Audiobeschriftung schreiben…' }),
    });
    const root = tool.render();

    expect(root.querySelector('[data-role="audio-caption"]')?.getAttribute('data-placeholder'))
      .toBe('Audiobeschriftung schreiben…');
  });

  const activateSetting = (tool: AudioTool, name: string): void => {
    const flat: { name?: string; onActivate?: () => void; children?: { items?: unknown[] } }[] = [];
    const walk = (arr: unknown[]): void => {
      for (const it of arr) {
        const item = it as { name?: string; onActivate?: () => void; children?: { items?: unknown[] } };
        flat.push(item);
        if (item.children?.items) walk(item.children.items);
      }
    };
    const settings = tool.renderSettings();
    walk(Array.isArray(settings) ? settings : [settings]);
    const target = flat.find((it) => it.name === name);
    if (!target?.onActivate) throw new Error(`no activatable setting named ${name}`);
    target.onActivate();
  };

  it('a fresh block renders no caption field until the setting is switched on', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3' }));
    const root = tool.render();

    expect(root.querySelector('[data-role="audio-caption-row"]')).toBeNull();
    const settings = tool.renderSettings();
    const flat = Array.isArray(settings) ? settings : [settings];
    const captionItem = flat.find((it) => (it as { name?: string }).name === 'audio-caption') as { isActive?: boolean };
    expect(captionItem.isActive).toBe(false);
    expect(tool.save().captionVisible).toBeUndefined();
  });

  it('switching the Caption setting on adds the field and records the opt-in', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3' }));
    const root = tool.render();

    activateSetting(tool, 'audio-caption');

    expect(root.querySelector('[data-role="audio-caption"]')).not.toBeNull();
    expect(tool.save().captionVisible).toBe(true);
  });

  it('the caption sits under the card, not inside it, as in Notion', () => {
    const below = (root: HTMLElement): boolean => {
      const row = root.querySelector('[data-role="audio-caption-row"]');

      return row?.parentElement === root && row.previousElementSibling?.getAttribute('data-role') === 'audio-figure';
    };
    const saved = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Words' }));

    expect(below(saved.render())).toBe(true);

    setReducedMotion(false);
    const opened = new AudioTool(opts({ url: 'https://x/y.mp3' }));
    const root = opened.render();

    activateSetting(opened, 'audio-caption');
    expect(below(root)).toBe(true);
  });

  it('keeps a caption saved before the opt-in switch visible without a flag', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Legacy words' }));
    const root = tool.render();

    expect(root.querySelector('[data-role="audio-caption"]')?.textContent).toBe('Legacy words');
  });

  it('removing the caption hides the field in edit mode and clears the text', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Hello' }));
    const root = tool.render();
    expect(root.querySelector('[data-role="audio-caption"]')).not.toBeNull();

    activateSetting(tool, 'audio-caption'); // toggle off → remove

    // Field gone even though we are in edit mode (not read-only).
    expect(root.querySelector('[data-role="audio-caption"]')).toBeNull();
    const saved = tool.save();
    expect(saved.captionVisible).toBe(false);
    expect(saved.caption).toBeUndefined();
  });

  it('the Caption setting reflects the removed state as inactive', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Hello' }));
    tool.render();
    activateSetting(tool, 'audio-caption'); // off
    const settings = tool.renderSettings();
    const flat = Array.isArray(settings) ? settings : [settings];
    const captionItem = flat.find((it) => (it as { name?: string }).name === 'audio-caption') as { isActive?: boolean };
    expect(captionItem.isActive).toBe(false);
  });

  it('re-enabling the caption restores an empty field without resurrecting old text', () => {
    setReducedMotion(true);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Hello' }));
    const root = tool.render();
    activateSetting(tool, 'audio-caption'); // off
    activateSetting(tool, 'audio-caption'); // on again

    const captionEl = root.querySelector<HTMLElement>('[data-role="audio-caption"]');
    expect(captionEl).not.toBeNull();
    expect(captionEl!.textContent).toBe('');
    expect(tool.save().captionVisible).toBe(true);
    expect(tool.save().caption).toBeUndefined();
  });

  it('adding the caption animates in without rebuilding the player', () => {
    setReducedMotion(false);
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', captionVisible: false }));
    const root = tool.render();
    const figureBefore = root.querySelector('[data-role="audio-figure"]');
    expect(root.querySelector('[data-role="audio-caption-row"]')).toBeNull();

    activateSetting(tool, 'audio-caption'); // enable → animate in

    expect(root.querySelector('[data-role="audio-caption-row"]')).not.toBeNull();
    // Same figure instance — the card was not torn down and rebuilt.
    expect(root.querySelector('[data-role="audio-figure"]')).toBe(figureBefore);
    expect(tool.save().captionVisible).toBe(true);
  });

  it('removing the caption collapses the row, then removes it after the transition', () => {
    setReducedMotion(false);
    vi.useFakeTimers();
    try {
      const tool = new AudioTool(opts({ url: 'https://x/y.mp3', caption: 'Hello' }));
      const root = tool.render();
      const figureBefore = root.querySelector('[data-role="audio-figure"]');

      activateSetting(tool, 'audio-caption'); // disable → animate out

      // Row still present, collapsing; data already updated; card not rebuilt.
      const row = root.querySelector<HTMLElement>('[data-role="audio-caption-row"]');
      expect(row).not.toBeNull();
      expect(row!.classList.contains('is-collapsed')).toBe(true);
      expect(tool.save().captionVisible).toBe(false);
      expect(root.querySelector('[data-role="audio-figure"]')).toBe(figureBefore);

      // Once the collapse transition finishes, the row is gone.
      vi.advanceTimersByTime(500);
      expect(root.querySelector('[data-role="audio-caption-row"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('toolbar anchor', () => {
    it('anchors the +/tunes toolbar to the top of the card, not the title row', () => {
      const tool = new AudioTool(opts({ url: 'https://x/y.mp3', title: 'T', artist: 'A' }));
      const root = tool.render();

      const anchor = tool.getToolbarAnchorElement();
      expect(anchor).toBeDefined();
      // The anchor is a dedicated top-of-card marker so the generic positioner
      // centers the gutter buttons flush with the cover art, not on the title.
      expect(anchor?.getAttribute('data-role')).toBe('audio-toolbar-anchor');

      const figure = root.querySelector('[data-role="audio-figure"]');
      expect(figure?.contains(anchor as Node)).toBe(true);
      // It must be the first child so it sits at the very top of the card.
      expect(figure?.firstElementChild).toBe(anchor);
    });
  });

  describe('custom cover', () => {
    const renderTool = (data = {}, config = {}) => {
      const block = createMockBlock();
      const tool = new AudioTool(opts({ url: 'https://cdn/a.mp3', ...data }, config, block));
      const root = tool.render();
      document.body.appendChild(root);
      return { tool, root, block };
    };

    it('stores a submitted cover URL and re-renders the image', async () => {
      const { root, block } = renderTool();
      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();
      coverPickerCalls[0].onUrl('https://cdn/cover.png');

      // The URL now goes through the editor's image pipeline first, so the
      // re-render lands a microtask later. See cover-uploader.test.ts.
      await vi.waitFor(() => {
        const img = root.querySelector<HTMLImageElement>('[data-role="audio-cover"] img');
        expect(img?.getAttribute('src')).toBe('https://cdn/cover.png');
      });
      expect(block.dispatchChange).toHaveBeenCalled();
      expect(coverPickerCalls[0].handle.close).toHaveBeenCalled();
    });

    it('passes the Change-cover button as the picker trigger (aria state target) and the cover div as anchor', () => {
      const { root } = renderTool();
      const cover = root.querySelector<HTMLElement>('[data-role="audio-cover"]')!;
      const button = root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!;
      button.click();

      expect(coverPickerCalls[0].anchor).toBe(cover);
      // AT hears expanded/collapsed on the real button, not the role-less div.
      expect(coverPickerCalls[0].trigger).toBe(button);
    });

    it('keeps the cover marked open while the picker is mounted', () => {
      const { root } = renderTool();
      const cover = root.querySelector<HTMLElement>('[data-role="audio-cover"]')!;
      expect(cover.classList.contains('is-picker-open')).toBe(false);

      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();
      expect(cover.classList.contains('is-picker-open')).toBe(true);

      coverPickerCalls[0].onClose?.();
      expect(cover.classList.contains('is-picker-open')).toBe(false);
    });

    it('uploads a cover file as an image asset, never through the audio uploader', async () => {
      const audioUploadByFile = vi.fn();
      const { root } = renderTool({}, { uploader: { uploadByFile: audioUploadByFile } });
      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();

      const file = new File(['x'], 'c.png', { type: 'image/png' });
      coverPickerCalls[0].onFile(file);
      await vi.waitFor(() => {
        expect(uploaderApi.uploadByFile).toHaveBeenCalledWith(file, { kind: 'image', tool: 'audio' });
      });
      await vi.waitFor(() => {
        const img = root.querySelector<HTMLImageElement>('[data-role="audio-cover"] img');
        expect(img?.getAttribute('src')).toBe('https://cdn/c.png');
      });
      // The audio tool's own uploader is an audio endpoint — it must not see an image.
      expect(audioUploadByFile).not.toHaveBeenCalled();
    });

    it('opens the ink well, showing the cover the track has now', () => {
      const { root } = renderTool({ coverUrl: 'https://cdn/old.png' });
      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();

      expect(coverPickerCalls[0].surface).toBe('ink-well');
      expect(coverPickerCalls[0].current).toBe('https://cdn/old.png');
    });

    it('waits for the ink well to open onto the picture before it sets the cover and closes', async () => {
      coverSettle.hold = true;
      const { root, block } = renderTool();
      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();
      (block.dispatchChange as ReturnType<typeof vi.fn>).mockClear();

      coverPickerCalls[0].onFile(new File(['x'], 'c.png', { type: 'image/png' }));
      await vi.waitFor(() => expect(coverPickerCalls[0].handle.settle).toHaveBeenCalled());

      // Uploaded, but the well is still opening: closing now would hide it.
      expect(root.querySelector('[data-role="audio-cover"] img')).toBeNull();
      expect(coverPickerCalls[0].handle.close).not.toHaveBeenCalled();

      coverSettle.release.forEach((release) => release());
      await vi.waitFor(() => {
        expect(root.querySelector<HTMLImageElement>('[data-role="audio-cover"] img')?.getAttribute('src')).toBe('https://cdn/c.png');
      });
      expect(coverPickerCalls[0].handle.close).toHaveBeenCalled();
      expect(block.dispatchChange).toHaveBeenCalledTimes(1);
      // The new cover pops on the player.
      expect(root.querySelector('[data-role="audio-cover"]')?.classList.contains('is-fresh')).toBe(true);
    });

    it('a cover that was there on load does not pop', () => {
      const { root } = renderTool({ coverUrl: 'https://cdn/old.png' });

      expect(root.querySelector('[data-role="audio-cover"]')?.classList.contains('is-fresh')).toBe(false);
    });

    it('rejects a non-image file via setError without mutating data', () => {
      const { root, block } = renderTool();
      root.querySelector<HTMLButtonElement>('[data-role="audio-cover-change"]')!.click();
      (block.dispatchChange as ReturnType<typeof vi.fn>).mockClear();

      coverPickerCalls[0].onFile(new File(['x'], 'song.mp3', { type: 'audio/mpeg' }));
      expect(coverPickerCalls[0].handle.setError).toHaveBeenCalled();
      expect(block.dispatchChange).not.toHaveBeenCalled();
    });

    it('removeCover reverts to the ink drop', () => {
      const { tool, root, block } = renderTool({ coverUrl: 'https://cdn/cover.png' });
      expect(root.querySelector('[data-role="audio-cover"] img')).not.toBeNull();

      const remove = toMenuArray(tool.renderSettings()).find((i) => 'name' in i && i.name === 'audio-cover-remove');
      expect(remove).toBeDefined();
      (remove as { onActivate: () => void }).onActivate();

      expect(root.querySelector('[data-role="audio-cover"] img')).toBeNull();
      expect(root.querySelector('[data-role="audio-cover-ink"]')).not.toBeNull();
      expect(block.dispatchChange).toHaveBeenCalled();
    });

    it('hides Remove cover when no cover is set', () => {
      const { tool } = renderTool();
      const remove = toMenuArray(tool.renderSettings()).find((i) => 'name' in i && i.name === 'audio-cover-remove');
      expect(remove).toBeUndefined();
    });
  });
});

describe('AudioTool — the viewer\'s loop preference on a rebuild', () => {
  const renderedLoop = (options: BlockToolConstructorOptions<AudioData, AudioConfig>): boolean => {
    const root = new AudioTool(options).render();

    return root.querySelector('audio')?.loop ?? false;
  };

  beforeEach(() => {
    localStorage.setItem('blok:audio:loop', 'true');
  });

  afterEach(() => {
    localStorage.removeItem('blok:audio:loop');
  });

  it('keeps the stored preference when a peer\'s change rebuilt the block', () => {
    expect(renderedLoop({ ...opts({ url: 'https://cdn/a.mp3' }), origin: 'replay', replaySource: 'remote' })).toBe(true);
  });

  it('takes the loop from block data when this client\'s undo or redo rebuilt the block', () => {
    expect(renderedLoop({ ...opts({ url: 'https://cdn/a.mp3' }), origin: 'replay', replaySource: 'history' })).toBe(false);
  });
});

describe('AudioTool — Download is scheme-gated (stored XSS)', () => {
  /**
   * Records the href of every anchor that is actually clicked, so a
   * `javascript:` URL reaching the sink is observable instead of silently
   * executing.
   */
  const captureClickedHrefs = (): string[] => {
    const hrefs: string[] = [];

    vi.spyOn(document.body, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
      if (node instanceof HTMLAnchorElement) {
        const anchor: HTMLAnchorElement = node;

        vi.spyOn(anchor, 'click').mockImplementation(() => {
          hrefs.push(anchor.getAttribute('href') ?? '');
        });
      }

      return node;
    });

    return hrefs;
  };

  const downloadItem = (tool: AudioTool): Record<string, unknown> | undefined =>
    toMenuArray(tool.renderSettings()).find((item) => item.name === 'audio-download');

  it('does not navigate to a stored javascript: URL', () => {
    const hrefs = captureClickedHrefs();
    const tool = new AudioTool(opts({ url: 'javascript:fetch("/admin/api", { credentials: "include" })' }));

    tool.render();
    (downloadItem(tool)?.onActivate as (() => void) | undefined)?.();

    expect(hrefs).toEqual([]);
  });

  it('disables the Download item when the stored URL is not downloadable', () => {
    const tool = new AudioTool(opts({ url: 'javascript:alert(1)' }));

    tool.render();

    expect(downloadItem(tool)?.isDisabled).toBe(true);
  });

  it('still downloads http(s) and blob: URLs', () => {
    const hrefs = captureClickedHrefs();
    const tool = new AudioTool(opts({ url: 'https://cdn/track.mp3' }));

    tool.render();
    expect(downloadItem(tool)?.isDisabled).not.toBe(true);
    (downloadItem(tool)?.onActivate as (() => void) | undefined)?.();

    expect(hrefs).toEqual(['https://cdn/track.mp3']);
  });
});

describe('AudioTool — an upload belongs to the pick that started it', () => {
  const pasteTrack = (tool: AudioTool): void => {
    tool.onPaste({ type: 'file', detail: { file: new File(['x'], 'song.mp3', { type: 'audio/mpeg' }) } } as never);
  };

  const holdUpload = (): ((url: string) => void) => {
    const gate: { resolve: (url: string) => void } = { resolve: () => undefined };

    uploaderInstances[0].handleFile.mockReturnValueOnce(new Promise((r) => {
      gate.resolve = (url) => r({ url });
    }));

    return (url) => gate.resolve(url);
  };

  it('saves the picked file name as an edit when the pick starts the upload', () => {
    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: '' }, {}, block));
    tool.render();
    holdUpload();

    pasteTrack(tool);

    expect(tool.save().fileName).toBe('song.mp3');
    expect(block.dispatchChange).toHaveBeenCalledWith();
  });

  it('reports the finished upload as derived, not as a new edit', async () => {
    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: '' }, {}, block));
    tool.render();
    const resolve = holdUpload();
    pasteTrack(tool);
    vi.mocked(block.dispatchChange).mockClear();

    resolve('https://cdn/song.mp3');
    await new Promise((r) => setTimeout(r, 0));

    expect(tool.save().url).toBe('https://cdn/song.mp3');
    expect(block.dispatchChange).toHaveBeenCalled();
    expect(vi.mocked(block.dispatchChange).mock.calls.every(([options]) => options?.derived === true)).toBe(true);
  });

  it('drops an upload that finishes after it was cancelled', async () => {
    const tool = new AudioTool(opts({ url: '' }));
    const root = tool.render();
    const resolve = holdUpload();
    pasteTrack(tool);
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    resolve('https://cdn/song.mp3');
    await new Promise((r) => setTimeout(r, 0));

    expect(tool.save().url).toBe('');
  });

  it('ignores a file upload that fails after it was cancelled', async () => {
    const onUploadError = vi.fn();
    const tool = new AudioTool(opts({ url: '' }, { onUploadError }));
    const root = tool.render();
    let reject: (err: Error) => void = () => undefined;

    uploaderInstances[0].handleFile.mockReturnValueOnce(new Promise((_r, rej) => {
      reject = rej;
    }));
    pasteTrack(tool);
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    reject(new Error('network down'));
    await new Promise((r) => setTimeout(r, 0));

    expect(root.querySelector('[data-role="audio-error"]')).toBeNull();
    expect(onUploadError).not.toHaveBeenCalled();
  });

  it('ignores a link upload that fails after it was cancelled', async () => {
    const onUploadError = vi.fn();
    const tool = new AudioTool(opts({ url: '' }, { onUploadError }));
    const root = tool.render();
    let reject: (err: Error) => void = () => undefined;

    uploaderInstances[0].handleUrl.mockReturnValueOnce(new Promise((_r, rej) => {
      reject = rej;
    }));
    tool.onPaste({ type: 'pattern', detail: { data: 'https://example.com/song.mp3' } } as never);
    root.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();

    reject(new Error('network down'));
    await new Promise((r) => setTimeout(r, 0));

    expect(root.querySelector('[data-role="audio-error"]')).toBeNull();
    expect(onUploadError).not.toHaveBeenCalled();
  });
});

describe('AudioTool — editor teardown', () => {
  it('leaves no player listener behind when the editor is destroyed', async () => {
    const { attachWaveform } = await import('../../../../src/tools/audio/waveform');
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const tool: BlockTool = new AudioTool(opts({ url: 'https://cdn/track.mp3', peaks: [0.1, 0.5, 1] }));

    await tool.render();
    const waveform = vi.mocked(attachWaveform).mock.results[0]?.value as { destroy: ReturnType<typeof vi.fn> } | undefined;

    expect(added).toHaveBeenCalled();
    expect(waveform).toBeDefined();

    // editor.destroy() reaches the tool only through destroy(), never removed().
    tool.destroy?.();

    expect(leakedListeners(added, removed)).toEqual([]);
    expect(waveform?.destroy).toHaveBeenCalled();
  });
});

describe('AudioTool — compact mode', () => {
  const PEAKS = [0.2, 0.8, 0.4];
  const waveformMock = async (): Promise<ReturnType<typeof vi.fn>> => {
    const mod = await import('../../../../src/tools/audio/waveform');

    return vi.mocked(mod.attachWaveform);
  };
  const compactItem = (tool: AudioTool): { isActive?: boolean; onActivate?: () => void } => {
    const settings = tool.renderSettings();
    const item = (Array.isArray(settings) ? settings : [settings])
      .find((it) => (it as { name?: string }).name === 'audio-compact');

    if (!item) throw new Error('no audio-compact setting');

    return item as { isActive?: boolean; onActivate?: () => void };
  };

  it('saves the flag only when it is on', () => {
    expect(new AudioTool(opts({ url: 'https://x/y.mp3', compact: true })).save().compact).toBe(true);
    expect(new AudioTool(opts({ url: 'https://x/y.mp3' })).save()).not.toHaveProperty('compact');
  });

  it('draws no ridgeline for a compact player', async () => {
    const attach = await waveformMock();
    const root = new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS, compact: true })).render();

    expect(attach).not.toHaveBeenCalled();
    expect(root.getAttribute('data-compact')).toBe('on');
  });

  it('draws the ridgeline for a full player', async () => {
    const attach = await waveformMock();
    const root = new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS })).render();

    expect(attach).toHaveBeenCalledTimes(1);
    expect(root.getAttribute('data-compact')).toBe('off');
  });

  it('draws the wire for a compact player, with or without peaks', async () => {
    const { attachWire } = await import('../../../../src/tools/audio/wire');
    const root = new AudioTool(opts({ url: 'https://x/y.mp3', compact: true, motion: 'm' })).render();

    expect(vi.mocked(attachWire)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(attachWire).mock.calls[0]?.[0]).toMatchObject({
      mount: root.querySelector('[data-role="audio-waveform"]'),
      media: root.querySelector('[data-role="audio-media"]'),
      motion: 'm',
    });
  });

  it('draws no wire for a full player', async () => {
    const { attachWire } = await import('../../../../src/tools/audio/wire');

    new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS })).render();

    expect(vi.mocked(attachWire)).not.toHaveBeenCalled();
  });

  it('switching to compact swaps the ridgeline for the wire, and back', async () => {
    const { attachWire } = await import('../../../../src/tools/audio/wire');
    const attach = await waveformMock();
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS }));

    tool.render();
    compactItem(tool).onActivate?.();

    expect(vi.mocked(attachWire)).toHaveBeenCalledTimes(1);
    const wire = vi.mocked(attachWire).mock.results[0]?.value as { destroy: ReturnType<typeof vi.fn> };

    compactItem(tool).onActivate?.();

    expect(wire.destroy).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledTimes(2);
  });

  it('removing the block tears the wire down', async () => {
    const { attachWire } = await import('../../../../src/tools/audio/wire');
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', compact: true }));

    tool.render();
    tool.destroy();

    const wire = vi.mocked(attachWire).mock.results[0]?.value as { destroy: ReturnType<typeof vi.fn> };

    expect(wire.destroy).toHaveBeenCalledTimes(1);
  });

  it('offers the setting in the block menu and marks it when on', () => {
    expect(compactItem(new AudioTool(opts({ url: 'https://x/y.mp3' }))).isActive).toBe(false);
    expect(compactItem(new AudioTool(opts({ url: 'https://x/y.mp3', compact: true }))).isActive).toBe(true);
  });

  it('switching to compact removes the ridgeline without rebuilding the player', async () => {
    const attach = await waveformMock();
    const block = createMockBlock();
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS }, {}, block));
    const root = tool.render();
    const media = root.querySelector('[data-role="audio-media"]');
    const handle = attach.mock.results[0]?.value as { destroy: ReturnType<typeof vi.fn> };

    compactItem(tool).onActivate?.();

    expect(handle.destroy).toHaveBeenCalledTimes(1);
    expect(root.getAttribute('data-compact')).toBe('on');
    expect(tool.save().compact).toBe(true);
    expect(block.dispatchChange).toHaveBeenCalledTimes(1);
    // A rebuilt <audio> would stop a playing track.
    expect(root.querySelector('[data-role="audio-media"]')).toBe(media);
  });

  it('switching back draws the ridgeline again on the same player', async () => {
    const attach = await waveformMock();
    const tool = new AudioTool(opts({ url: 'https://x/y.mp3', peaks: PEAKS, compact: true }));
    const root = tool.render();

    compactItem(tool).onActivate?.();

    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach.mock.calls[0]?.[0]).toMatchObject({
      mount: root.querySelector('[data-role="audio-waveform"]'),
      media: root.querySelector('[data-role="audio-media"]'),
      peaks: PEAKS,
    });
    expect(root.getAttribute('data-compact')).toBe('off');
    expect(tool.save()).not.toHaveProperty('compact');
  });
});
