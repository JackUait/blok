import { DEMO_BASE, PEOPLE, demoBlocks, type DemoName } from './demos';
import { TOOL_EXPORTS, demoTools, tryTools } from './tool-sets';

export interface LiveEditor {
  isReady: Promise<unknown>;
  destroy: () => void;
  theme: { set: (mode: 'light' | 'dark') => void };
}

interface Library {
  Blok: new (config: Record<string, unknown>) => LiveEditor;
  tools: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
  const state: { value?: Promise<T> } = {};

  return () => {
    state.value ??= load().catch((error: unknown) => {
      // A failed load may be tried again by the next box.
      state.value = undefined;
      throw error;
    });

    return state.value;
  };
};

/** The two bundles the site build packs in; /dist/full.mjs is left out of the build and would not load. */
const library = once(async (): Promise<Library> => {
  const [core, tools]: [unknown, unknown] = await Promise.all([
    // @ts-expect-error - /dist/blok.mjs is served by Vite, not resolvable at compile time
    import('/dist/blok.mjs'),
    // @ts-expect-error - /dist/tools.mjs is served by Vite, not resolvable at compile time
    import('/dist/tools.mjs'),
  ]);

  if (!isRecord(core) || typeof core.Blok !== 'function' || !isRecord(tools) || TOOL_EXPORTS.some((name) => typeof tools[name] !== 'function')) {
    throw new Error('The editor bundle is stale.');
  }

  return { Blok: core.Blok as Library['Blok'], tools };
});

const land = once(async (): Promise<unknown> => (await fetch(`${DEMO_BASE}land.json`)).json() as Promise<unknown>);

/** A plain outline of the land, so the map asks no outside server for tiles. */
const mapStyle = (data: unknown, dark: boolean): unknown => ({
  version: 8,
  sources: { land: { type: 'geojson', data } },
  layers: [
    { id: 'sea', type: 'background', paint: { 'background-color': dark ? '#16232e' : '#cfe5f5' } },
    { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': dark ? '#2b2f33' : '#f7f4ec' } },
    { id: 'line', type: 'line', source: 'land', paint: { 'line-color': dark ? '#4a5157' : '#cdc6b6', 'line-width': 1 } },
  ],
});

const readOnlyFor = (demo: DemoName): unknown => {
  if (demo === 'try') return false;

  // A read-only form is a bare fill-in sheet. The box is inert, so the editable look is safe to show.
  return demo === 'db-form' ? false : { hideControls: true };
};

const start = async (holder: HTMLElement, demo: DemoName, theme: 'light' | 'dark'): Promise<LiveEditor> => {
  const { Blok, tools } = await library();
  const database: Record<string, unknown> = { people: { list: () => Promise.resolve(PEOPLE) } };

  if (demo === 'db-map') database.map = { styleUrl: mapStyle(await land(), holder.closest('.dark') !== null) };

  const editor = new Blok({
    holder,
    theme,
    minHeight: 0,
    readOnly: readOnlyFor(demo),
    style: { contentAlign: 'center' },
    tools: demo === 'try' ? tryTools(tools) : demoTools(tools, database),
    data: { blocks: demoBlocks(demo) },
    user: { id: PEOPLE[0].id, name: PEOPLE[0].name },
    ...(demo === 'rtl' ? { i18n: { direction: 'rtl' } } : {}),
  });

  await editor.isReady;
  // Read-only toggles open closed. The arrow opens the first one.
  if (demo === 'toggle' || demo === 'heads') holder.querySelector<HTMLElement>('[data-blok-toggle-arrow]')?.click();

  return editor;
};

const idle = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 200 });
    else window.setTimeout(resolve, 0);
  });

let line: Promise<unknown> = Promise.resolve();

/** One editor starts at a time, with a pause between, so the page keeps scrolling smoothly. */
export const startInLine = (holder: HTMLElement, demo: DemoName, theme: () => 'light' | 'dark', wanted: () => boolean): Promise<LiveEditor | null> => {
  const turn = line.then(async () => {
    if (!wanted()) return null;

    const editor = await start(holder, demo, theme());

    await idle();

    return editor;
  });

  line = turn.catch(() => undefined);

  return turn;
};
