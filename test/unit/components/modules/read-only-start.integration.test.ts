/** What a page that is only read builds, and what the switch to editing adds. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok as Editor } from '../../../../src/blok';
import type * as LazyStyles from '../../../../src/components/utils/lazy-styles';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { Blok, BlokConfig } from '../../../../types';
import type { Toolbar } from '../../../../src/components/modules/toolbar';

const loadSheet = vi.hoisted(() => vi.fn((_name: string) => Promise.resolve()));
const sheets = vi.hoisted(() => ({ asked: new Set<string>() }));

vi.mock('../../../../src/components/utils/lazy-styles', async (importOriginal) => ({
  ...(await importOriginal<typeof LazyStyles>()),
  loadSheet,
  isSheetLoaded: (name: string): boolean => sheets.asked.has(name),
  loadSheets: (names: readonly string[]): Promise<void> => {
    names.forEach((name) => sheets.asked.add(name));

    return Promise.resolve();
  },
  showWithSheets: (_element: HTMLElement, names: readonly string[]): void => {
    names.forEach((name) => sheets.asked.add(name));
  },
  readySheets: (names: readonly string[]): Promise<void> => {
    names.forEach((name) => sheets.asked.add(name));

    return Promise.resolve();
  },
}));

const state: { editor: Blok | null; idle: Array<() => void> } = { editor: null, idle: [] };

const runIdle = async (): Promise<void> => {
  while (state.idle.length > 0) {
    state.idle.splice(0).forEach((task) => task());
    await Promise.resolve();
  }
};

/** The renderer waits for an idle page too. Newest first, so what was asked at boot stays for later. */
const idleUntil = async (work: Promise<unknown>): Promise<void> => {
  const wait = { done: false };

  void work.finally(() => {
    wait.done = true;
  });
  while (!wait.done) {
    state.idle.pop()?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  await work;
};

const open = async (readOnly: boolean): Promise<Blok> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const created: unknown = new Editor({
    holder,
    readOnly,
    tools: { paragraph: Paragraph },
    data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'Text' } }] },
  });
  const editor = created as Blok;

  state.editor = editor;
  await idleUntil(editor.isReady);
  await runIdle();

  return editor;
};

const toolboxes = (): number => document.querySelectorAll('[data-blok-testid="toolbox"]').length;
const toolbars = (): number => document.querySelectorAll('[data-blok-testid="toolbar"]').length;

describe('a page opened to read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.idle = [];
    sheets.asked.clear();
    vi.stubGlobal('requestIdleCallback', (task: IdleRequestCallback) => state.idle.push(() => task({ didTimeout: false, timeRemaining: () => 50 })));
  });

  afterEach(async () => {
    await state.editor?.destroy();
    state.editor = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws the toolbar, which holds "Copy link", without a toolbox or its preview sheet', async () => {
    await open(true);

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(0);
    expect(loadSheet).not.toHaveBeenCalledWith('block-preview');
  });

  it('builds the toolbox on the switch to editing, and warms its preview sheet', async () => {
    const editor = await open(true);

    await editor.readOnly.toggle(false);
    expect(toolboxes()).toBe(1);

    await runIdle();
    expect(loadSheet).toHaveBeenCalledWith('block-preview');
  });

  it('keeps one toolbar and one toolbox over later switches', async () => {
    const editor = await open(true);

    await editor.readOnly.toggle(false);
    await editor.readOnly.toggle(true);
    await editor.readOnly.toggle(false);
    await runIdle();

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(1);
  });

  it('draws one toolbar when the switch comes before the browser is idle', async () => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const editor: unknown = new Editor({ holder, readOnly: true, tools: { paragraph: Paragraph } });

    state.editor = editor as Blok;
    await idleUntil(state.editor.isReady);
    await state.editor.readOnly.toggle(false);
    await runIdle();

    expect(toolbars()).toBe(1);
    expect(toolboxes()).toBe(1);
  });

  it('builds the toolbox when a host opens it while reading', async () => {
    const editor = await open(true);

    (editor as unknown as { module: { toolbar: Toolbar } }).module.toolbar.toolbox.open();

    await vi.waitFor(() => expect(toolboxes()).toBe(1));
  });

  it('an editable page still gets both when idle', async () => {
    await open(false);

    expect(toolboxes()).toBe(1);
    expect(loadSheet).toHaveBeenCalledWith('block-preview');
  });

  describe('sheets of the tools', () => {
    /** Tools that need a sheet, over a real one so that they render. */
    class Media extends Paragraph {
      public static get 'blok.toolSheets'(): string[] {
        return ['media'];
      }
    }
    class Database extends Paragraph {
      public static get 'blok.toolSheets'(): string[] {
        return ['database'];
      }
    }

    const openWith = async (types: string[], config: Partial<BlokConfig> = {}): Promise<Blok> => {
      const holder = document.createElement('div');

      document.body.appendChild(holder);
      const created: unknown = new Editor({
        holder,
        readOnly: true,
        tools: { paragraph: Paragraph, media: Media, db: Database },
        data: { blocks: types.map((type, index) => ({ id: `b${index}`, type, data: { text: 'Text' } })) },
        ...config,
      });
      const editor = created as Blok;

      state.editor = editor;
      await idleUntil(editor.isReady);

      return editor;
    };

    it('loads none for a document of text', async () => {
      await openWith(['paragraph']);

      expect([...sheets.asked]).toEqual(['fonts']);
    });

    it('loads the sheet form of the menus before the blocks on a phone, also for a reader', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
      await openWith(['paragraph']);
      vi.unstubAllGlobals();

      expect([...sheets.asked]).toEqual(['fonts', 'phone-sheet']);
    });

    it('loads the one the document uses', async () => {
      await openWith(['paragraph', 'media']);

      expect([...sheets.asked]).toEqual(['fonts', 'media']);
    });

    it.each([
      ['a database, whose rows can hold any block', ['db'], {}],
      ['a type no tool has', ['paragraph', 'legacy'], {}],
      ['a hook that changes the blocks', ['paragraph'], { onBeforeRender: <T>(blocks: T): T => blocks }],
    ])('loads all of them for %s', async (_name, types, config) => {
      await openWith(types, config);

      expect([...sheets.asked].sort()).toEqual(['database', 'editing', 'fonts', 'media']);
    });

    // Any write to #blok-styles restyles every block.
    it.each([
      ['every sheet its tools need', ['db'], {}],
      ['tools that need none', ['paragraph'], { tools: { paragraph: Paragraph } }],
    ])('has nothing left to write at the switch to editing on a page with %s', async (_name, types, config) => {
      const editor = await openWith(types, config);

      const atStart = new Set(sheets.asked);

      await editor.readOnly.toggle(false);

      // The preview sheets have tags of their own.
      expect([...sheets.asked].filter((name) => !atStart.has(name) && !name.includes('preview'))).toEqual([]);
    });

    it.each([
      ['is not downloaded for a reader', { readOnly: true }, 0],
      ['is not downloaded for a reader whose host listens for edits', { readOnly: true, onChange: () => undefined }, 0],
      ['is downloaded once an editable page is idle', { readOnly: false }, 1],
    ])('what only editing draws %s', async (_name, config, times) => {
      const load = vi.fn(() => Promise.resolve('<svg></svg>'));

      class Drawn extends Paragraph {
        public static get 'blok.editingParts'(): unknown[] {
          return [{ loaded: null, load }];
        }
      }
      await openWith(['drawn'], { tools: { drawn: Drawn }, ...config });
      await runIdle();

      expect(load).toHaveBeenCalledTimes(times);
    });

    it('loads all of them for a page that can be edited, and the animations of the preview card', async () => {
      await openWith(['paragraph'], { readOnly: false });

      expect([...sheets.asked].sort()).toEqual(['database', 'editing', 'fonts', 'media', 'preview-motion']);
    });

    it('loads the rest on the switch to editing', async () => {
      const editor = await openWith(['paragraph']);

      await editor.readOnly.toggle(false);

      expect([...sheets.asked].sort()).toEqual(['database', 'editing', 'fonts', 'media', 'preview-motion']);
    });

    it('loads what the next document needs before it shows it', async () => {
      const editor = await openWith(['paragraph']);
      const shown = editor.blocks.render({ blocks: [{ id: 'm', type: 'media', data: { text: 'Media' } }] });

      expect(sheets.asked.has('media')).toBe(true);
      expect(document.body.textContent).not.toContain('Media');
      await idleUntil(shown);
      expect(document.body.textContent).toContain('Media');
    });
  });
});
