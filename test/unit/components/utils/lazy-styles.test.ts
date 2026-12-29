import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as LazyStyles from '../../../../src/components/utils/lazy-styles';
import { REGISTRY as LAZY_REGISTRY } from '../../../../src/components/utils/lazy-styles';

vi.mock('../../../../src/styles/lazy/fonts.css?inline', () => ({ default: '@font-face{font-family:Probe}' }));
vi.mock('../../../../src/styles/lazy/database.css?inline', () => ({ default: '.db{}' }));

const failDatabaseChunk = (): void => {
  vi.doMock('../../../../src/styles/lazy/database.css?inline', () => {
    throw new Error('chunk failed');
  });
};
vi.mock('../../../../src/styles/lazy/block-preview.css?inline', () => ({ default: '.bp{}' }));
vi.mock('../../../../src/styles/lazy/presence.css?inline', () => ({ default: '.pr{}' }));
vi.mock('../../../../src/styles/lazy/media.css?inline', () => ({
  default: '.m1{}[data-blok-sheet=media-2]{--blok-sheet:media-2}.m2{}[data-blok-sheet=media-3]{--blok-sheet:media-3}.m3{}',
}));
vi.mock('../../../../src/styles/lazy/askai.css?inline', () => ({ default: '.ai{}' }));

const REGISTRY = LAZY_REGISTRY;

const marker = (name: string): string => `[data-blok-sheet=${name}]{--blok-sheet:${name}}`;

const lazyStyles = async (): Promise<typeof LazyStyles> => import('../../../../src/components/utils/lazy-styles');

const styleParts = (): HTMLStyleElement[] => [...document.querySelectorAll<HTMLStyleElement>('#blok-styles, style[data-blok-styles]')];

/** Blok's CSS in cascade order. */
const sheetText = (): string => styleParts().map((tag) => tag.textContent).join('');

describe('lazy stylesheets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    Reflect.deleteProperty(globalThis, REGISTRY);
    document.head.innerHTML = '';
  });

  afterEach(() => {
    vi.doMock('../../../../src/styles/lazy/database.css?inline', () => ({ default: '.db{}' }));
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, REGISTRY);
    document.head.innerHTML = '';
  });

  it('mounts one #blok-styles first in head, with the nonce', async () => {
    const { mountStyles } = await lazyStyles();
    const host = document.createElement('style');

    host.id = 'host';
    document.head.append(host);

    mountStyles('.a{color:red}', 'n0nce');

    expect([...document.head.querySelectorAll('style')].map((tag) => tag.id)).toEqual(['blok-styles', 'host']);
    expect(document.getElementById('blok-styles')?.getAttribute('nonce')).toBe('n0nce');
  });

  it('splices a loaded sheet into #blok-styles at its marker, so its rules keep their place', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('database')}.b{}`, undefined);
    await loadSheet('database');

    expect(sheetText()).toBe('.a{}.db{}.b{}');
  });

  it.each([
    ['minified', '[data-blok-sheet=database]{--blok-sheet:database}'],
    ['as authored', "[data-blok-sheet='database'] {\n  --blok-sheet: database;\n}"],
  ])('finds a %s marker', async (_form, written) => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${written}.b{}`, undefined);
    await loadSheet('database');

    expect(sheetText()).toBe('.a{}.db{}.b{}');
  });

  it('splices each part of a sheet at its own marker, so a sheet can sit in several places', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('media')}.b{}${marker('media-2')}.c{}${marker('media-3')}.d{}`, undefined);
    await loadSheet('media');

    expect(sheetText()).toBe('.a{}.m1{}.b{}.m2{}.c{}.m3{}.d{}');
  });

  it('appends the parts whose markers are missing, in order', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('media')}.b{}`, undefined);
    await loadSheet('media');

    expect(sheetText()).toBe('.a{}.m1{}.b{}.m2{}.m3{}');
  });

  it('loads the Ask AI sheet', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('askai')}.b{}`, undefined);
    await loadSheet('askai');

    expect(sheetText()).toBe('.a{}.ai{}.b{}');
  });

  it('writes a sheet that loaded before #blok-styles existed when it mounts', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    await loadSheet('database');
    mountStyles(`.a{}${marker('database')}.b{}`, undefined);

    expect(sheetText()).toBe('.a{}.db{}.b{}');
  });

  it('appends a sheet whose marker is missing, once', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles('.a{}', undefined);
    await loadSheet('database');
    mountStyles('.ignored{}', undefined);
    await loadSheet('database');

    expect(sheetText()).toBe('.a{}.db{}');
  });

  /** Every text put into a <style> while `run` runs: the browser parses each one. */
  const parsedDuring = async (run: () => Promise<void> | void): Promise<string[]> => {
    const write = vi.spyOn(Node.prototype, 'textContent', 'set');

    await run();
    const texts = write.mock.calls.map(([text]) => text ?? '');

    write.mockRestore();

    return texts;
  };

  it('has the browser parse each sheet once, however many arrive after each other', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('fonts')}.b{}${marker('database')}.c{}${marker('presence')}.d{}`, undefined);

    expect(await parsedDuring(() => loadSheet('database'))).toEqual(['.db{}']);
    expect(await parsedDuring(() => loadSheet('presence'))).toEqual(['.pr{}']);
    expect(await parsedDuring(() => loadSheet('fonts'))).toEqual(['@font-face{font-family:Probe}']);
  });

  it('leaves the other elements alone when a sheet arrives', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(`.a{}${marker('database')}.b{}${marker('presence')}.c{}`, undefined);
    const before = styleParts().map((tag) => [tag, tag.firstChild] as const);

    await loadSheet('presence');

    const changed = before.filter(([tag, text]) => tag.firstChild !== text).map(([tag]) => tag.textContent);

    expect(styleParts()).toEqual(before.map(([tag]) => tag));
    expect(changed).toEqual(['.pr{}']);
  });

  it.each([
    [['fonts', 'database', 'media', 'presence']],
    [['presence', 'media', 'database', 'fonts']],
    [['media', 'presence', 'fonts', 'database']],
  ] as const)('keeps the order of the rules when sheets arrive as %j', async (order) => {
    const { mountStyles, loadSheet } = await lazyStyles();

    mountStyles(
      `${marker('fonts')}.a{}${marker('media')}.b{}${marker('database')}${marker('media-2')}.c{}${marker('media-3')}${marker('presence')}.d{}`,
      undefined
    );
    for (const name of order) {
      await loadSheet(name);
    }

    expect(sheetText()).toBe('@font-face{font-family:Probe}.a{}.m1{}.b{}.db{}.m2{}.c{}.m3{}.pr{}.d{}');
  });

  it('keeps every part before the styles of the host, with the nonce', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();
    const host = document.createElement('style');

    host.id = 'host';
    document.head.append(host);
    mountStyles(`.a{}${marker('database')}.b{}`, 'n0nce');
    await loadSheet('database');
    // No marker: this one gets an element of its own after the others.
    await loadSheet('presence');

    const all = [...document.head.querySelectorAll('style')];

    expect(all[0]?.id).toBe('blok-styles');
    expect(all.at(-1)).toBe(host);
    expect(all.slice(0, -1).map((tag) => tag.getAttribute('nonce'))).toEqual(all.slice(0, -1).map(() => 'n0nce'));
    expect(sheetText()).toBe('.a{}.db{}.b{}.pr{}');
  });

  it('a second editor adds and rewrites nothing', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();
    const css = `.a{}${marker('database')}.b{}`;

    mountStyles(css, undefined);
    await loadSheet('database');
    const before = styleParts();

    expect(await parsedDuring(() => mountStyles(css, undefined))).toEqual([]);
    expect(styleParts()).toEqual(before);
  });

  it('starts over when the page has removed #blok-styles, with no part twice', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();
    const css = `.a{}${marker('database')}.b{}`;

    mountStyles(css, undefined);
    await loadSheet('database');
    document.getElementById('blok-styles')?.remove();
    mountStyles(css, undefined);

    expect(sheetText()).toBe('.a{}.db{}.b{}');
  });

  it('writes sheets loaded together in one go, each into its own element', async () => {
    const { mountStyles, loadSheets } = await lazyStyles();

    mountStyles(`${marker('fonts')}${marker('database')}${marker('presence')}.end{}`, undefined);

    expect(await parsedDuring(() => loadSheets(['fonts', 'database', 'presence']))).toEqual(['@font-face{font-family:Probe}', '.db{}', '.pr{}']);
    expect(sheetText()).toBe('@font-face{font-family:Probe}.db{}.pr{}.end{}');
  });

  it('shares one load between callers', async () => {
    const { loadSheet } = await lazyStyles();

    expect(loadSheet('database')).toBe(loadSheet('database'));
  });

  it('keeps loaded sheets page-wide, so a second copy of the module reuses them', async () => {
    const first = await lazyStyles();

    await first.loadSheet('database');
    vi.resetModules();
    failDatabaseChunk();
    const second = await lazyStyles();

    second.mountStyles(`.a{}${marker('database')}`, undefined);

    expect(second.isSheetLoaded('database')).toBe(true);
    expect(sheetText()).toBe('.a{}.db{}');
  });

  it('resolves without the sheet when its chunk fails, and leaves the marker in place', async () => {
    failDatabaseChunk();
    const { mountStyles, loadSheet, isSheetLoaded } = await lazyStyles();

    mountStyles(`.a{}${marker('database')}`, undefined);

    await expect(loadSheet('database')).resolves.toBeUndefined();
    expect(isSheetLoaded('database')).toBe(false);
    expect(sheetText()).toBe(`.a{}${marker('database')}`);
  });

  it('does not import a failed sheet again: browsers keep a failed import', async () => {
    failDatabaseChunk();
    const { loadSheet } = await lazyStyles();
    const first = loadSheet('database');

    await first;

    expect(loadSheet('database')).toBe(first);
  });

  it('keys the page-wide registry by version, so two Blok versions do not share sheets', () => {
    expect(REGISTRY.description).toMatch(/^blok\.lazySheets@.+/);
  });

  it('runs idle work in requestIdleCallback when there is one', async () => {
    const { whenIdle } = await lazyStyles();
    const idle: Array<() => void> = [];
    const task = vi.fn();

    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    try {
      whenIdle(task);
      expect(task).not.toHaveBeenCalled();
      idle.forEach((callback) => callback());
      expect(task).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips queued idle work when window is torn down before it fires', async () => {
    const { whenIdle } = await lazyStyles();
    const idle: Array<() => void> = [];
    const task = vi.fn();

    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    try {
      whenIdle(task);
      vi.stubGlobal('window', undefined);
      idle.forEach((callback) => callback());
      expect(task).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back to a timer for idle work', async () => {
    const { whenIdle } = await lazyStyles();
    const task = vi.fn();

    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    try {
      whenIdle(task);
      expect(task).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(task).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('waits at most the given time for a stalled promise', async () => {
    const { waitAtMost } = await lazyStyles();
    const settled = { done: false };

    vi.useFakeTimers();
    try {
      void waitAtMost(new Promise(() => undefined), 50).then(() => {
        settled.done = true;
      });
      await vi.advanceTimersByTimeAsync(49);
      expect(settled.done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(settled.done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
