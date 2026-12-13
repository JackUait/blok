import type { SampleBlock } from './samples';

export type PoolTheme = 'light' | 'dark';

interface BlokInstance {
  isReady: Promise<unknown>;
  destroy: () => void;
}

interface EditorKit {
  Blok: new (config: Record<string, unknown>) => BlokInstance;
  tools: Record<string, unknown>;
  samples: Record<string, () => SampleBlock[]>;
}

export interface PoolEntry {
  /** The element the block's editor lives in. It moves between the lot and the stage. */
  hold: HTMLDivElement;
  theme: PoolTheme;
  done: boolean;
  /** Settles when the block is built and has stopped changing. */
  ready: Promise<void>;
}

export interface EditorPool {
  /** Starts fetching the editor. Safe to call many times. */
  load: () => void;
  /** The block's editor, built once per theme and kept. */
  warm: (tool: string, theme: PoolTheme, width: number) => PoolEntry;
  /** Builds every block's editor ahead of time, one after another. */
  warmAll: (tools: readonly string[], theme: () => PoolTheme, width: number) => void;
  /** Takes a block off the stage and keeps it for the next visit. */
  park: (hold: HTMLElement) => void;
  /** Throws away the editors built for another theme. */
  keepOnly: (theme: PoolTheme) => void;
  destroy: () => void;
}

/** The tool exports the card registers, by tool key. A stale build misses some. */
const TOOL_EXPORTS: Record<string, string> = {
  paragraph: 'Paragraph',
  header: 'Header',
  list: 'List',
  table: 'Table',
  toggle: 'Toggle',
  callout: 'Callout',
  database: 'Database',
  'database-row': 'DatabaseRow',
  'database-comment': 'DatabaseComment',
  divider: 'Divider',
  spacer: 'Spacer',
  table_of_contents: 'TableOfContents',
  quote: 'Quote',
  code: 'Code',
  image: 'Image',
  column_list: 'ColumnList',
  column: 'Column',
  tabs: 'TabsTool',
  tab: 'TabTool',
  embed: 'Embed',
  bookmark: 'Bookmark',
  file: 'File',
  audio: 'Audio',
  video: 'Video',
};

const kit: { promise: Promise<EditorKit> | null } = { promise: null };

/** The real editor with every block tool. Nothing of it is fetched before the first call. */
const loadKit = (): Promise<EditorKit> => {
  kit.promise ??= Promise.all([
    // @ts-expect-error - /dist/blok.mjs is served by Vite, not resolvable at compile time
    import('/dist/blok.mjs') as Promise<Record<string, unknown>>,
    // @ts-expect-error - /dist/tools.mjs is served by Vite, not resolvable at compile time
    import('/dist/tools.mjs') as Promise<Record<string, unknown>>,
    import('./samples'),
  ]).then(([core, toolModule, sampleModule]) => {
    const missing = Object.values(TOOL_EXPORTS).filter((name) => toolModule[name] === undefined);

    if (typeof core.Blok !== 'function' || missing.length > 0) {
      throw new Error(`The editor bundle is missing: ${['Blok', ...missing].join(', ')}`);
    }

    const tools: Record<string, unknown> = {};

    Object.entries(TOOL_EXPORTS).forEach(([key, name]) => {
      tools[key] = toolModule[name];
    });
    tools.paragraph = { class: toolModule.Paragraph, inlineToolbar: true };
    tools.database = { class: toolModule.Database, config: { people: { list: async () => sampleModule.SAMPLE_PEOPLE } } };

    return { Blok: core.Blok as EditorKit['Blok'], tools, samples: sampleModule.SAMPLES };
  });
  // A failed fetch may work on the next try.
  kit.promise.catch(() => {
    kit.promise = null;
  });

  return kit.promise;
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves when the block stopped changing height and its pictures and video are in. */
const settle = async (hold: HTMLElement): Promise<void> => {
  // Parked blocks are off screen, where lazy pictures and unloaded video would wait forever.
  hold.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((image) => {
    image.loading = 'eager';
  });
  hold.querySelectorAll('video').forEach((video) => {
    video.preload = 'auto';
    if (video.readyState === 0 && (video.currentSrc !== '' || video.src !== '' || video.querySelector('source') !== null)) video.load();
  });

  const started = performance.now();
  const seen = { height: -1, since: started };

  for (;;) {
    const now = performance.now();
    const height = hold.offsetHeight;

    if (height !== seen.height) {
      seen.height = height;
      seen.since = now;
    }

    const busy =
      [...hold.querySelectorAll('img')].some((image) => !image.complete) ||
      [...hold.querySelectorAll('video')].some(
        (video) => video.readyState < 2 && video.error === null && video.networkState !== 3 && (video.currentSrc !== '' || video.src !== ''),
      );

    if ((!busy && now - seen.since > 200) || now - started > 5000) return;
    await wait(50);
  }
};

/**
 * Keeps one live editor per block and theme in a hidden lot, so a block that
 * was built once opens at once.
 */
export const createEditorPool = (): EditorPool => {
  const entries = new Map<string, PoolEntry & { editor: BlokInstance | null }>();
  const state: { lot: HTMLDivElement | null; queue: PoolTheme | null; dead: boolean } = { lot: null, queue: null, dead: false };

  const lot = (): HTMLDivElement => {
    if (state.lot === null) {
      state.lot = document.createElement('div');
      state.lot.className = 'bx-lot';
      state.lot.setAttribute('aria-hidden', 'true');
      state.lot.inert = true;
      document.body.append(state.lot);
    }

    return state.lot;
  };

  const warm: EditorPool['warm'] = (tool, theme, width) => {
    const key = `${theme}:${tool}`;
    const known = entries.get(key);

    if (known !== undefined) return known;

    const hold = document.createElement('div');

    hold.className = 'bx-hold';
    if (width > 0) lot().style.width = `${width}px`;
    lot().append(hold);

    const entry: PoolEntry & { editor: BlokInstance | null } = { hold, theme, done: false, editor: null, ready: Promise.resolve() };

    entry.ready = loadKit().then(async ({ Blok, tools, samples }) => {
      if (state.dead) throw new Error('The card is gone');
      entry.editor = new Blok({ holder: hold, tools, minHeight: 0, theme, data: { blocks: samples[tool]() } });
      await entry.editor.isReady;
      await settle(hold);
      entry.done = true;
    });
    entry.ready.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
      entry.editor?.destroy();
      hold.remove();
    });
    entries.set(key, entry);

    return entry;
  };

  const drop = (key: string): void => {
    const entry = entries.get(key);

    if (entry === undefined) return;
    entries.delete(key);
    entry.ready.then(() => entry.editor?.destroy()).catch(() => {});
    entry.hold.remove();
  };

  return {
    load: () => {
      loadKit().catch(() => {});
    },
    warm,
    warmAll: (tools, theme, width) => {
      const wanted = theme();

      if (state.queue === wanted) return;
      state.queue = wanted;
      void (async () => {
        for (const tool of tools) {
          if (state.dead || theme() !== wanted) return;
          // A block that fails here says so when it is opened.
          await warm(tool, wanted, width).ready.catch(() => {});
          await wait(40);
        }
      })();
    },
    park: (hold) => {
      hold.classList.remove('rdy', 'open');
      hold.style.clipPath = '';
      lot().append(hold);
    },
    keepOnly: (theme) => {
      [...entries].forEach(([key, entry]) => {
        if (entry.theme !== theme) drop(key);
      });
    },
    destroy: () => {
      state.dead = true;
      [...entries.keys()].forEach(drop);
      state.lot?.remove();
      state.lot = null;
    },
  };
};
