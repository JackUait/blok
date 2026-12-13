import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeFontFace {
  static made: FakeFontFace[] = [];
  static fail = false;
  constructor(public family: string, public source: string, public descriptors: FontFaceDescriptors) { FakeFontFace.made.push(this); }
  load(): Promise<FakeFontFace> { return FakeFontFace.fail ? Promise.reject(new Error('offline')) : Promise.resolve(this); }
}

describe('loadFace', () => {
  const added: unknown[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    FakeFontFace.made = [];
    FakeFontFace.fail = false;
    added.length = 0;
    vi.stubGlobal('FontFace', FakeFontFace);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add: (font: unknown) => added.push(font) } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
  });

  it('fetches nothing when the module loads', async () => {
    await import('./faces');

    expect(FakeFontFace.made).toEqual([]);
  });

  it('fetches a face from this site, in the weight and style the greeting is styled in', async () => {
    const { loadFace } = await import('./faces');

    await loadFace('el');

    expect(FakeFontFace.made).toHaveLength(1);
    expect(FakeFontFace.made[0].family).toBe('Alegreya');
    expect(FakeFontFace.made[0].source).toBe('url("/fonts/hello/alegreya.woff2") format("woff2")');
    expect(FakeFontFace.made[0].descriptors).toEqual({ weight: '700', style: 'italic' });
    expect(added).toEqual([FakeFontFace.made[0]]);
  });

  it('fetches a file once, even for two faces that share it', async () => {
    const { loadFace } = await import('./faces');

    await Promise.all([loadFace('lat'), loadFace('cyr'), loadFace('lat')]);

    expect(FakeFontFace.made).toHaveLength(1);
  });

  it('resolves when the font cannot be fetched, and adds nothing', async () => {
    FakeFontFace.fail = true;

    const { loadFace } = await import('./faces');

    await expect(loadFace('ja')).resolves.toBeUndefined();
    expect(added).toEqual([]);
  });

  it('resolves for a face it does not know and where fonts cannot be added', async () => {
    const { loadFace } = await import('./faces');

    await expect(loadFace('nope')).resolves.toBeUndefined();
    vi.unstubAllGlobals();
    await expect(loadFace('th')).resolves.toBeUndefined();
    expect(FakeFontFace.made).toEqual([]);
  });
});
