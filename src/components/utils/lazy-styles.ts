/**
 * Stylesheets that leave the main bundle and load on first use.
 *
 * main.css marks where each lazy sheet's `@import` was with a rule no element
 * matches: `[data-blok-sheet='<name>'] { --blok-sheet: <name>; }`. The CSS is cut
 * at these rules into `<style>` elements that stand side by side in <head>:
 * `#blok-styles` first, then `style[data-blok-styles]`. A marker has an element of
 * its own, and the sheet replaces it there when it loads. So its rules keep their
 * place in the cascade, and the browser parses only the sheet that came.
 * A comment would not do as a marker: lightningcss hoists `/*!` comments to
 * the top.
 *
 * A sheet whose files sit in several places in main.css is cut into parts: its
 * entry holds a `<name>-2`, `<name>-3`… marker before each later part, and
 * main.css holds the same marker where that part goes.
 */
import { DATA_ATTR } from '../constants/data-attributes';

import { eachToolClass } from './tool-classes';

/** Each entry imports a file from src/styles/lazy, which Tailwind compiles like main.css. */
const LOADERS = {
  fonts: () => import('../../styles/lazy/fonts.css?inline'),
  database: () => import('../../styles/lazy/database.css?inline'),
  'block-preview': () => import('../../styles/lazy/block-preview.css?inline'),
  'preview-motion': () => import('../../styles/lazy/preview-motion.css?inline'),
  editing: () => import('../../styles/lazy/editing.css?inline'),
  'phone-sheet': () => import('../../styles/lazy/phone-sheet.css?inline'),
  presence: () => import('../../styles/lazy/presence.css?inline'),
  media: () => import('../../styles/lazy/media.css?inline'),
  askai: () => import('../../styles/lazy/askai.css?inline'),
};

export type LazySheet = keyof typeof LOADERS;

/**
 * A tool class lists the sheets its blocks need under this key, as a static
 * getter. Subclasses inherit it. Core loads them before the first render.
 * Not versioned: a tool class built against one Blok copy must still be read
 * by another (tools.mjs and blok.mjs, or the CJS and ESM builds).
 * Tools spell the key as a literal, `static get 'blok.toolSheets'()`: esbuild
 * keeps a class whose computed key is an imported binding, and with it every tool.
 */
export const TOOL_SHEETS = 'blok.toolSheets';

/**
 * How long boot waits for its sheets before it renders anyway. A stalled chunk
 * must not hold the editor forever; 3s matches the browser's own font-display
 * block period, after which text paints in a fallback face regardless.
 */
export const BOOT_SHEET_WAIT_MS = 3000;

const EAGER_ID = 'blok-styles';

/**
 * Sheets that every page loads after its blocks. An element of its own is not
 * enough for them: Firefox restyles every block for a selector of attributes
 * only, WebKit for an `@supports` or a `@keyframes`, and Chromium for an
 * `@property`. So such a sheet hangs its rules on a class, and its animations
 * are a sheet for {@link sheetsForEditing}. Their markers are main.css's last rules.
 */
const AFTER_BLOCKS: ReadonlySet<string> = new Set(['block-preview', 'preview-motion']);

/** On every element after the first. Holds the sheet's name, or nothing for a piece of main.css. */
const PART_ATTRIBUTE = 'data-blok-styles';

interface Registry {
  css: Map<string, string>;
  /** Downloaded ahead by {@link downloadSheets}, not in use yet. */
  downloaded: Map<string, string>;
  loads: Map<string, Promise<void>>;
  startedAt: Map<string, number>;
  /** Sheets already written beside a given #blok-styles. */
  written: WeakMap<Element, Set<string>>;
}

declare const VERSION: string | undefined;

/**
 * Page-wide, so the ESM and CJS copies of one Blok version share it. Keyed by
 * version: two Blok versions on one page must not swap sheets.
 */
export const REGISTRY = Symbol.for(`blok.lazySheets@${typeof VERSION === 'undefined' ? 'dev' : VERSION}`);

const registry = (): Registry => {
  const scope = globalThis as unknown as Record<symbol, Registry | undefined>;
  const existing = scope[REGISTRY];

  if (existing !== undefined) {
    return existing;
  }

  const created: Registry = { css: new Map(), downloaded: new Map(), loads: new Map(), startedAt: new Map(), written: new WeakMap() };

  scope[REGISTRY] = created;

  return created;
};

/** Matches the marker rule both minified and as authored. */
const markerOf = (name: string): RegExp =>
  new RegExp(`\\[data-blok-sheet=["']?${name}["']?\\]\\s*\\{\\s*--blok-sheet:\\s*${name}\\s*;?\\s*\\}`);

/** Every marker rule, with its name. */
const ANY_MARKER = /\[data-blok-sheet=["']?([a-z0-9-]+)["']?\]\s*\{\s*--blok-sheet:\s*[a-z0-9-]+\s*;?\s*\}/g;

/** The sheet cut at its own part markers, each piece with the marker it replaces. */
const partsOf = (name: string, sheet: string, index = 1): Array<[string, string]> => {
  const marker = index === 1 ? name : `${name}-${index}`;
  const found = markerOf(`${name}-${index + 1}`).exec(sheet);

  return found === null
    ? [[marker, sheet]]
    : [[marker, sheet.slice(0, found.index)], ...partsOf(name, sheet.slice(found.index + found[0].length), index + 1)];
};

const SUPPORTS = /@supports ([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g;

/** The compiler wraps newer colors in `@supports`. Answered here, so the browser meets none. */
const withoutSupports = (css: string): string => typeof CSS === 'undefined' || typeof CSS.supports !== 'function'
  ? css
  : css.replace(SUPPORTS, (_whole, condition: string, rules: string) => CSS.supports(condition.trim()) ? rules : '');

/** main.css cut at its markers. A marker is a piece too, with its sheet's name. */
const piecesOf = (css: string): Array<{ name: string; css: string }> => {
  const markers = [...css.matchAll(ANY_MARKER)];
  const ends = markers.map((marker) => marker.index + marker[0].length);
  const between = (index: number): string => css.slice(ends[index - 1] ?? 0, markers[index]?.index);

  return [
    { name: '', css: between(0) },
    ...markers.flatMap((marker, index) => [
      { name: marker[1], css: marker[0] },
      { name: '', css: between(index + 1) },
    ]).filter((piece) => piece.css.trim() !== ''),
  ];
};

const createPart = (name: string, css: string, nonce: string | null | undefined): HTMLStyleElement => {
  const tag = document.createElement('style');

  tag.setAttribute(PART_ATTRIBUTE, name);
  if (nonce !== undefined && nonce !== null && nonce !== '') {
    tag.setAttribute('nonce', nonce);
  }
  tag.textContent = css;

  return tag;
};

const laterParts = (): HTMLStyleElement[] => [...document.querySelectorAll<HTMLStyleElement>(`style[${PART_ATTRIBUTE}]`)];

/**
 * Writes every loaded sheet that is not on the page yet, each into the element
 * that holds its marker. The other elements stay untouched: a write makes the
 * browser parse the whole element again.
 */
export const writeLoadedSheets = (): void => {
  const { css, written } = registry();
  const first = typeof document === 'undefined' ? null : document.getElementById(EAGER_ID);

  if (first === null) {
    return;
  }

  const done = written.get(first) ?? new Set<string>();
  const missing = [...css].filter(([name]) => !done.has(name));

  if (missing.length === 0) {
    return;
  }

  const tags = [first, ...laterParts()];
  const before = tags.map((tag) => tag.textContent ?? '');
  const after = [...before];
  const homeless: HTMLStyleElement[] = [];

  missing.flatMap(([name, sheet]) => partsOf(name, AFTER_BLOCKS.has(name) ? withoutSupports(sheet) : sheet)).forEach(([marker, part]) => {
    const pattern = markerOf(marker);
    const home = after.findIndex((text) => pattern.test(text));

    if (home === -1) {
      // A browser hides the attribute of a nonce and keeps the property.
      homeless.push(createPart(marker, part, first.nonce || first.getAttribute('nonce')));
    } else {
      after[home] = after[home].replace(pattern, () => part);
    }
  });
  for (const [index, tag] of tags.entries()) {
    if (after[index] !== before[index]) {
      tag.textContent = after[index];
    }
  }
  tags[tags.length - 1].after(...homeless);
  missing.forEach(([name]) => done.add(name));
  written.set(first, done);
};

/**
 * Puts Blok's CSS first in <head>, once per page, with every lazy sheet that
 * has already loaded. `#blok-styles` is the first of its elements.
 */
export const mountStyles = (css: string, nonce: string | undefined): void => {
  if (document.getElementById(EAGER_ID) === null) {
    // The page took #blok-styles away and left the rest.
    laterParts().forEach((tag) => tag.remove());

    const tags = piecesOf(css).map((piece) => createPart(piece.name, piece.css, nonce));

    tags[0].removeAttribute(PART_ATTRIBUTE);
    tags[0].id = EAGER_ID;
    document.head.prepend(...tags);
  }

  writeLoadedSheets();
};

/**
 * Fetches sheets a page may need later without using them: a write restyles the
 * whole page, a dropped frame in a long document. {@link loadSheets} then writes them at once.
 */
export const downloadSheets = (names: readonly LazySheet[]): void => {
  const { downloaded, loads } = registry();

  names.filter((name) => !loads.has(name) && !downloaded.has(name)).forEach((name) => {
    LOADERS[name]()
      .then((module) => downloaded.set(name, module.default))
      .catch(() => undefined);
  });
};

/**
 * Loads lazy sheets, each once per page, and writes the new ones together when
 * the last has arrived: in the caller's task when all were downloaded ahead. Never rejects: a failed load leaves the marker in
 * place. It is not retried, because browsers keep a failed import's result.
 */
export const loadSheets = async (names: readonly LazySheet[]): Promise<void> => {
  const { css, downloaded, loads, startedAt } = registry();
  const fresh = [...new Set(names)].filter((name) => !loads.has(name));
  const ahead = fresh.flatMap((name): Array<[LazySheet, string]> => {
    const sheet = downloaded.get(name);

    return sheet === undefined ? [] : [[name, sheet]];
  });

  if (ahead.length > 0 && ahead.length === fresh.length) {
    ahead.forEach(([name, sheet]) => css.set(name, sheet));
    writeLoadedSheets();
    fresh.forEach((name) => loads.set(name, Promise.resolve()));
  }

  const missing = fresh.filter((name) => !loads.has(name));
  const arrived = Promise.all(missing.map((name) => LOADERS[name]()
    .then((module) => {
      css.set(name, module.default);
    })
    .catch(() => undefined))).then(writeLoadedSheets);

  missing.forEach((name) => {
    loads.set(name, arrived);
    startedAt.set(name, performance.now());
  });

  await Promise.all(names.map((name) => loads.get(name)));
};

/** {@link loadSheets} for one sheet. */
export const loadSheet = (name: LazySheet): Promise<void> => {
  const known = registry().loads.get(name);

  if (known !== undefined) {
    return known;
  }
  void loadSheets([ name ]);

  return registry().loads.get(name) ?? Promise.resolve();
};

export const isSheetLoaded = (name: LazySheet): boolean => registry().css.has(name);

const isSheet = (name: unknown): name is LazySheet => typeof name === 'string' && name in LOADERS;

/** The sheets a tool class declares under {@link TOOL_SHEETS}. */
export const toolSheets = (toolClass: unknown): LazySheet[] => {
  if (typeof toolClass !== 'function') {
    return [];
  }

  const declared: unknown = Reflect.get(toolClass, TOOL_SHEETS);

  return Array.isArray(declared) ? declared.filter(isSheet) : [];
};

/**
 * Every sheet the tools in a `tools` config declare, including tools they
 * bring along through `provides` or `companionTools`.
 */
export const sheetsOfTools = (tools: unknown): LazySheet[] => {
  const found = new Set<LazySheet>();

  eachToolClass(tools, (toolClass) => toolSheets(toolClass).forEach((name) => found.add(name)));

  return [...found];
};

/**
 * What a page loads before it can be edited: every tool's sheets, the pickers and grips only editing
 * shows, and the animations of the toolbox preview card. WebKit restyles every block when those come in later.
 */
export const sheetsForEditing = (tools: unknown): LazySheet[] => ['editing', 'preview-motion', ...sheetsOfTools(tools)];

/** Above this, looking for the tools a document uses would slow its first screen. */
const MAX_BLOCKS_READ = 10_000;

/**
 * The sheets a document needs to be read: those of the tools its blocks name.
 * Every tool's when the blocks cannot tell: a host changes them while they
 * render, a type is not in the `tools` config, or a database can open rows
 * whose content is not here yet.
 */
const sheetsOfDocument = (
  config: { tools?: unknown; onBeforeRender?: unknown; migrations?: unknown },
  blocks: unknown
): LazySheet[] => {
  const all = sheetsOfTools(config.tools);

  if (all.length === 0 || config.onBeforeRender !== undefined || config.migrations !== undefined || !Array.isArray(blocks) || blocks.length > MAX_BLOCKS_READ) {
    return all;
  }

  const tools = new Map<unknown, unknown>(Object.entries(config.tools ?? {}));
  const types = [...new Set(blocks.map((block: { type?: unknown } | null) => block?.type))];

  const named = sheetsOfTools(types.map((type) => tools.get(type)));

  return named.includes('database') || !types.every((type) => type === 'paragraph' || tools.has(type)) ? all : named;
};

/**
 * What a page that is only read loads.
 * The switch to editing writes the missing sheets in one go. When every tool's sheet is in already, the editing
 * one would cost a restyle of the whole page there, so it comes along here.
 * @param blocks - what the page shows; leave it out when that is not known
 */
export const sheetsForReading = (config: Parameters<typeof sheetsOfDocument>[0], blocks?: unknown): LazySheet[] => {
  const names = blocks === undefined ? sheetsOfTools(config.tools) : sheetsOfDocument(config, blocks);
  const { loads } = registry();

  return sheetsOfTools(config.tools).every((name) => names.includes(name) || loads.has(name)) ? [...names, 'editing'] : names;
};

/** How much longer a sheet is worth waiting for. Counted from its first request, so waits do not add up. */
const waitLeft = (name: LazySheet): number => {
  const now = performance.now();

  return isSheetLoaded(name) ? 0 : Math.max(0, BOOT_SHEET_WAIT_MS - (now - (registry().startedAt.get(name) ?? now)));
};

/** Loads the sheets and waits for the missing ones, at most as long as boot does. */
export const readySheets = async (names: readonly LazySheet[]): Promise<void> => {
  const loaded = loadSheets(names);
  const wait = Math.max(0, ...names.map(waitLeft));

  if (wait > 0) {
    await waitAtMost(loaded, wait);
  }
};

/**
 * Loads the sheets and shows the element only once they are in, so it is never seen unstyled.
 * A sheet that fails or stalls shows it anyway.
 */
export const showWithSheets = (element: HTMLElement, names: readonly LazySheet[]): void => {
  if (names.every(isSheetLoaded)) {
    return;
  }

  const ready = readySheets(names);

  if (names.some((name) => waitLeft(name) > 0)) {
    element.setAttribute(DATA_ATTR.awaitsStyles, '');
    void ready.then(() => element.removeAttribute(DATA_ATTR.awaitsStyles));
  }
};

/** Resolves when `promise` does, or after `ms`, whichever comes first. */
export const waitAtMost = async (promise: Promise<unknown>, ms: number): Promise<void> => {
  const timer: { id?: ReturnType<typeof setTimeout> } = {};

  await Promise.race([promise, new Promise((resolve) => {
    timer.id = setTimeout(resolve, ms);
  })]);
  clearTimeout(timer.id);
};
