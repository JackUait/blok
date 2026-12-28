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
vi.mock('../../../../src/styles/lazy/preview-motion.css?inline', () => ({ default: '@keyframes k{}' }));
vi.mock('../../../../src/styles/lazy/editing.css?inline', () => ({ default: '.ed{}' }));
vi.mock('../../../../src/styles/lazy/presence.css?inline', () => ({ default: '.pr{}' }));
vi.mock('../../../../src/styles/lazy/media.css?inline', () => ({
  default: '.m1{}[data-blok-sheet=media-2]{--blok-sheet:media-2}.m2{}[data-blok-sheet=media-3]{--blok-sheet:media-3}.m3{}',
}));
vi.mock('../../../../src/styles/lazy/askai.css?inline', () => ({ default: '.ai{}' }));

const REGISTRY = LAZY_REGISTRY;

const marker = (name: string): string => `[data-blok-sheet=${name}]{--blok-sheet:${name}}`;

const lazyStyles = async (): Promise<typeof LazyStyles> => import('../../../../src/components/utils/lazy-styles');

const sheetText = (): string | null | undefined => document.getElementById('blok-styles')?.textContent;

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

  it('downloads a sheet ahead without a write, then writes it in the task that needs it', async () => {
    const { mountStyles, downloadSheets, loadSheets, isSheetLoaded } = await lazyStyles();
    const eager = `.a{}${marker('database')}${marker('media')}`;

    mountStyles(eager, undefined);
    downloadSheets(['database']);
    // The mocked chunks arrive in a later task.
    await import('../../../../src/styles/lazy/database.css?inline');
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(sheetText()).toBe(eager);
    expect(isSheetLoaded('database')).toBe(false);

    void loadSheets(['database']);
    expect(sheetText()).toBe(`.a{}.db{}${marker('media')}`);
    expect(isSheetLoaded('database')).toBe(true);
  });

  it('writes a sheet downloaded ahead together with one that is not here yet', async () => {
    const { mountStyles, downloadSheets, loadSheets } = await lazyStyles();

    mountStyles(`${marker('database')}${marker('presence')}`, undefined);
    downloadSheets(['database']);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    await loadSheets(['database', 'presence']);

    expect(sheetText()).toBe('.db{}.pr{}');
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

    expect(sheetText()).toBe('.a{}.m1{}.b{}\n.m2{}\n.m3{}');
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

    expect(sheetText()).toBe('.a{}\n.db{}');
  });

  it('writes sheets loaded together in one go, so the browser parses the CSS once', async () => {
    const { mountStyles, loadSheets } = await lazyStyles();

    mountStyles(`${marker('fonts')}${marker('database')}${marker('presence')}.end{}`, undefined);
    const write = vi.spyOn(Node.prototype, 'textContent', 'set');

    await loadSheets(['fonts', 'database', 'presence']);
    const writes = write.mock.calls.length;

    write.mockRestore();
    expect(writes).toBe(1);
    expect(document.getElementById('blok-styles')?.textContent).toBe('@font-face{font-family:Probe}.db{}.pr{}.end{}');
  });

  it('gives the toolbox preview sheet a tag of its own, so it restyles no block', async () => {
    const { mountStyles, loadSheet } = await lazyStyles();
    const host = document.createElement('style');

    host.id = 'host';
    document.head.append(host);
    mountStyles(`.a{}${marker('database')}`, 'n0nce');
    const write = vi.spyOn(document.getElementById('blok-styles') as HTMLElement, 'textContent', 'set');

    await loadSheet('block-preview');
    await loadSheet('block-preview');

    expect(write).not.toHaveBeenCalled();
    expect([...document.head.querySelectorAll('style')].map((tag) => tag.id)).toEqual(['blok-styles', 'blok-preview-styles', 'host']);
    expect(document.getElementById('blok-preview-styles')?.textContent).toBe('.bp{}');
    expect(document.getElementById('blok-preview-styles')?.getAttribute('nonce')).toBe('n0nce');

    await loadSheet('database');

    expect(sheetText()).toBe('.a{}.db{}');
  });

  it('writes the preview animations with the other start sheets, in a tag of their own', async () => {
    const { mountStyles, loadSheets, sheetsForEditing } = await lazyStyles();

    mountStyles(`.a{}${marker('fonts')}${marker('editing')}`, 'n0nce');
    await loadSheets(['fonts', ...sheetsForEditing({})]);

    expect([...document.head.querySelectorAll('style')].map((tag) => tag.id)).toEqual(['blok-styles', 'blok-preview-motion-styles']);
    expect(document.getElementById('blok-preview-motion-styles')?.textContent).toBe('@keyframes k{}');
    expect(document.getElementById('blok-preview-motion-styles')?.getAttribute('nonce')).toBe('n0nce');
    expect(sheetText()).toBe('.a{}@font-face{font-family:Probe}.ed{}');
  });

  it('answers @supports itself in a sheet with its own tag: WebKit restyles every block for one', async () => {
    vi.stubGlobal('CSS', { supports: (condition: string) => condition === '(color:new)' });
    vi.doMock('../../../../src/styles/lazy/block-preview.css?inline', () => ({
      default: '.a{color:old}@supports (color:new){.a{color:new}.b{color:new}}@media print{@supports (color:never) {.c{color:never}}.d{}}',
    }));
    try {
      const { mountStyles, loadSheet } = await lazyStyles();

      mountStyles('', undefined);
      await loadSheet('block-preview');

      expect(document.getElementById('blok-preview-styles')?.textContent).toBe('.a{color:old}.a{color:new}.b{color:new}@media print{.d{}}');
    } finally {
      vi.unstubAllGlobals();
      vi.doMock('../../../../src/styles/lazy/block-preview.css?inline', () => ({ default: '.bp{}' }));
    }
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

  describe('an element shown with its sheets', () => {
    const WAITS = 'data-blok-awaits-styles';
    const stall = (): void => {
      vi.doMock('../../../../src/styles/lazy/database.css?inline', () => new Promise(() => undefined));
    };

    it('waits for them, then shows', async () => {
      const { showWithSheets, loadSheet } = await lazyStyles();
      const element = document.createElement('div');

      showWithSheets(element, ['database']);
      expect(element.hasAttribute(WAITS)).toBe(true);

      await loadSheet('database');
      await vi.waitFor(() => expect(element.hasAttribute(WAITS)).toBe(false));
    });

    it('is shown at once when they are in, or when it needs none', async () => {
      const { showWithSheets, loadSheet } = await lazyStyles();
      const [styled, plain] = [document.createElement('div'), document.createElement('div')];

      await loadSheet('database');
      showWithSheets(styled, ['database']);
      showWithSheets(plain, []);
      expect([styled, plain].map((element) => element.hasAttribute(WAITS))).toEqual([false, false]);
    });

    it('is shown when a sheet stalls, and the next one does not wait again', async () => {
      stall();
      vi.useFakeTimers();
      try {
        const { showWithSheets, BOOT_SHEET_WAIT_MS } = await lazyStyles();
        const [first, second, third] = ['a', 'b', 'c'].map(() => document.createElement('div'));

        showWithSheets(first, ['database']);
        await vi.advanceTimersByTimeAsync(BOOT_SHEET_WAIT_MS - 1);
        showWithSheets(second, ['database']);
        expect([first, second].map((element) => element.hasAttribute(WAITS))).toEqual([true, true]);

        await vi.advanceTimersByTimeAsync(1);
        showWithSheets(third, ['database']);
        expect([first, second, third].map((element) => element.hasAttribute(WAITS))).toEqual([false, false, false]);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
