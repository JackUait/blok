import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  contrastData,
  CHUNKS,
  CONTRAST_AUTO,
  CONTRAST_HIGH,
  SURFACES,
  THEME_DARK,
  THEME_LIGHT,
  buildSheet,
  chunkFiles,
  inventory,
  sheetPath,
} from '../../../scripts/generate-component-contrast.mjs';
import { parseColor } from '../../../scripts/lib/contrast-rule.mjs';

const ROOT = resolve(__dirname, '../../..');
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8');

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

/** The colors the engine moves. Any other color syntax would pass through it unchanged. */
const MOVED = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;
const UNMOVED = /\b(?:hsla?|hwb|lab|lch|oklab|oklch|color)\(/;
// The CSS named colors (CSS Color 4).
const COLOR_NAMES = 'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' ');
const NAMED = new RegExp(`(?<![\\w-])(?:${COLOR_NAMES.join('|')})(?![\\w-])`, 'i');
const COLORS = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)/g;

/** The value with every var(...) and url(...) taken out, so token names never read as color words. */
const bare = (value: string): string => {
  let out = value.replace(/url\([^)]*\)/g, '');

  while (/var\([^()]*\)/.test(out)) {
    out = out.replace(/var\([^()]*\)/g, '');
  }

  return out;
};

const ROOT_CONDITION = /:where\(:root[^ ]* \*\)/;
const baseSelector = (selector: string): string => selector.replace(/\s+/g, ' ').split(',').map((item) => item.trim().replace(ROOT_CONDITION, '')).join(', ');

interface Twin { selector: string; media: string[]; prop: string; value: string }

const twinsOf = (css: string): Twin[] => {
  const twins: Twin[] = [];

  postcss.parse(css).walkDecls((decl) => {
    const media: string[] = [];
    let node = decl.parent?.parent;

    while (node && node.type === 'atrule') {
      media.unshift((node as postcss.AtRule).params);
      node = node.parent;
    }
    twins.push({ selector: (decl.parent as postcss.Rule).selector, media, prop: decl.prop, value: decl.value });
  });

  return twins;
};

describe('component contrast generator', () => {
  it.each(CHUNKS.map((chunk) => [chunk.name, chunk]))('keeps the %s twin sheet fresh', (_name, chunk) => {
    const sheet = buildSheet(chunk);
    const path = resolve(ROOT, sheetPath(chunk));

    if (sheet === '') {
      expect(existsSync(path)).toBe(false);

      return;
    }
    expect(readFileSync(path, 'utf8')).toBe(sheet);
  });

  it.each(CHUNKS.map((chunk) => [chunk.name, chunk]))('imports the %s twin sheet after every other import of its chunk', (_name, chunk) => {
    if (buildSheet(chunk) === '') {
      return;
    }
    const entry = read(chunk.entry);
    const imports = [...entry.matchAll(/^@import\s+'([^']+)'/gm)].map(([, spec]) => spec);

    expect(imports.at(-1)).toBe(chunk.twinImport);
  });

  it('uses the same theme and contrast conditions as notion-colors.css', () => {
    const notion = read('src/styles/notion-colors.css');

    expect(notion).toContain(`:root${THEME_LIGHT}${CONTRAST_HIGH} `);
    expect(notion).toContain(`:root${THEME_DARK}${CONTRAST_AUTO} `);
    expect(notion).toContain(`:root:not(${THEME_DARK})${CONTRAST_HIGH} `);
    expect(notion).toContain(`:root:not(${THEME_LIGHT})${CONTRAST_AUTO} `);
  });

  it('classifies every rule that has no theme of its own', () => {
    const unclassified = CHUNKS.flatMap((chunk) => inventory(chunk))
      .filter((entry) => entry.kind === 'surface' && entry.surface === null)
      .map((entry) => `${entry.file} ${entry.selector} ${entry.prop}`);

    expect(unclassified).toEqual([]);
  });

  it('has no surface entry that matches nothing', () => {
    const used = new Set(CHUNKS.flatMap((chunk) => inventory(chunk)).map((entry) => entry.surfaceKey).filter(Boolean));
    const stale = SURFACES.map((surface) => `${surface.file} ${surface.selector}`).filter((key) => !used.has(key));

    expect(stale).toEqual([]);
  });
});

const declsOf = (file: string): postcss.Declaration[] => {
  const decls: postcss.Declaration[] = [];

  postcss.parse(read(file)).walkDecls(/^--blok-/, (decl) => {
    decls.push(decl);
  });

  return decls;
};

type Node = postcss.Declaration | postcss.Container | postcss.Document;
const ancestors = (node: Node): Node[] => (node.parent ? [node.parent, ...ancestors(node.parent)] : []);
const insideKeyframes = (decl: postcss.Declaration): boolean => ancestors(decl)
  .some((node) => node.type === 'atrule' && /keyframes$/.test((node as postcss.AtRule).name));

describe('component contrast law', () => {
  const lanePFiles = new Set(['src/styles/colors.css', 'src/styles/notion-colors.css', 'src/styles/colors-contrast.css', 'src/styles/database-contrast.css']);
  const files = [...new Set(CHUNKS.flatMap((chunk) => chunkFiles(chunk)))].filter((file) => !lanePFiles.has(file));

  it('finds the component color tokens', () => {
    const count = CHUNKS.flatMap((chunk) => inventory(chunk)).length;

    // Measured 2026-12-15: 220 declarations in 14 sheets.
    expect(count).toBeGreaterThan(200);
  });

  it('writes every component color token in a color the engine can move', () => {
    const misses = files.flatMap((file) => declsOf(file)
      .filter((decl) => {
        const value = bare(decl.value);

        return UNMOVED.test(value) || NAMED.test(value.replace(/\b(?:transparent|currentcolor|inherit|initial|unset|none)\b/gi, ''));
      })
      .map((decl) => `${file} ${decl.prop}: ${decl.value}`));

    expect(misses).toEqual([]);
  });

  it('never sets a color token inside keyframes', () => {
    const misses = files.flatMap((file) => declsOf(file)
      .filter((decl) => MOVED.test(bare(decl.value)) && insideKeyframes(decl))
      .map((decl) => `${file} ${decl.prop}`));

    expect(misses).toEqual([]);
  });

  it('gives every component color token a twin in each theme it shows in', () => {
    const misses = CHUNKS.flatMap((chunk) => {
      const twins = twinsOf(buildSheet(chunk));

      return inventory(chunk).flatMap((entry) => {
        const own = twins.filter((twin) => twin.prop === entry.prop && baseSelector(twin.selector) === baseSelector(entry.selector));
        const high = own.filter((twin) => twin.selector.includes('[data-blok-contrast="high"]')).length;
        const auto = own.filter((twin) => twin.media.some((media) => media.includes('prefers-contrast: more'))).length;
        const lightGuard = own.some((twin) => twin.selector.includes('data-blok-theme="light"]') || twin.selector.includes(':not([data-blok-theme="dark"])'));
        const where = `${entry.file} ${entry.selector} ${entry.prop}`;

        return [
          ...(high === 0 || auto === 0 ? [`${where}: high ${high}, auto ${auto}`] : []),
          ...(entry.kind === 'guarded' && !lightGuard ? [`${where}: no light guard`] : []),
        ];
      });
    });

    expect(misses).toEqual([]);
  });

  it('keeps every solid color solid, icons included', () => {
    const pairs = CHUNKS.flatMap((chunk) => {
      const entries = inventory(chunk);

      return twinsOf(buildSheet(chunk)).flatMap((twin) => {
        const entry = entries.find((e) => e.prop === twin.prop && baseSelector(e.selector) === baseSelector(twin.selector));
        const before = entry?.value.match(COLORS) ?? [];

        return (twin.value.match(COLORS) ?? []).map((color, i) => ({ twin, before: before[i] ?? '', color }));
      });
    });
    const misses = pairs
      .filter(({ before, color }) => (parseColor(before)?.[3] ?? 0) === 1 && (parseColor(color)?.[3] ?? 1) < 1)
      .map(({ twin, color }) => `${twin.prop}: ${color}`);

    expect(pairs.length).toBeGreaterThan(200);
    expect(misses).toEqual([]);
  });
});

interface Env { theme?: 'light' | 'dark'; contrast?: 'high' | 'normal'; scheme: 'light' | 'dark'; more: boolean }

/** jsdom ignores prefers-* queries, so they are settled here first. */
const settleMedia = (css: string, env: Env): string => {
  const root = postcss.parse(css);
  const matches = (params: string): boolean => params.split(/\s+and\s+/).every((part) => {
    const [feature, value] = part.replace(/[()]/g, '').split(':').map((s) => s.trim());

    if (feature === 'prefers-color-scheme') return value === env.scheme;
    if (feature === 'prefers-contrast') return value === 'more' ? env.more : !env.more;
    if (feature === 'prefers-reduced-motion') return value !== 'reduce';
    throw new Error(`unknown media ${part}`);
  });
  let again = true;

  while (again) {
    again = false;
    root.walkAtRules('media', (media) => {
      if (!media.params.includes('prefers-')) return;
      again = true;
      if (matches(media.params)) {
        media.replaceWith(media.nodes ?? []);
      } else {
        media.remove();
      }

      return false;
    });
  }

  return root.toString();
};

const computed = (css: string, env: Env, body: string, query: string, prop: string): string => {
  const attrs = [env.theme ? `data-blok-theme="${env.theme}"` : '', env.contrast ? `data-blok-contrast="${env.contrast}"` : ''].join(' ');
  const { window } = new JSDOM(`<html ${attrs}><head><style>${settleMedia(css, env)}</style></head><body>${body}</body></html>`);
  const el = window.document.querySelector(query);

  if (el === null) throw new Error(`no ${query}`);

  return window.getComputedStyle(el).getPropertyValue(prop).trim();
};

const chunkNamed = (name: string): (typeof CHUNKS)[number] => {
  const found = CHUNKS.find((chunk) => chunk.name === name);

  if (found === undefined) throw new Error(name);

  return found;
};

const twinValue = (chunk: string, selectorPart: string, prop: string, guard: string): string => {
  const twin = twinsOf(buildSheet(chunkNamed(chunk))).find((t) => t.prop === prop && t.selector.includes(selectorPart) && t.selector.includes(guard));

  if (twin === undefined) throw new Error(`${chunk} ${selectorPart} ${prop} ${guard}`);

  return twin.value;
};

describe('component contrast cascade', () => {
  const media = chunkNamed('media');
  const fileCss = `${read('src/styles/file.css')}\n${buildSheet(media)}`;
  const stage = '<div data-blok-tool="file"><div class="blok-file-stage"></div></div>';
  const at = (env: Env, prop: string): string => computed(fileCss, env, stage, '.blok-file-stage', prop);
  const edge = '--blok-file-paper-edge';
  const lightHc = twinValue('media', '.blok-file-stage', edge, 'data-blok-theme="light"][data-blok-contrast="high"]');
  const darkHc = twinValue('media', '[data-blok-theme="dark"] [data-blok-tool="file"] .blok-file-stage', edge, '[data-blok-contrast="high"]');

  it('keeps the normal values without high contrast', () => {
    expect(at({ theme: 'light', scheme: 'light', more: false }, edge)).toBe('rgba(15, 15, 14, 0.14)');
    expect(at({ theme: 'dark', scheme: 'dark', more: false }, edge)).toBe('rgba(0, 0, 0, 0.5)');
    expect(at({ theme: 'light', contrast: 'normal', scheme: 'light', more: true }, edge)).toBe('rgba(15, 15, 14, 0.14)');
  });

  it('takes the light twin only in light high contrast', () => {
    expect(lightHc).not.toBe('rgba(15, 15, 14, 0.14)');
    expect(at({ theme: 'light', contrast: 'high', scheme: 'dark', more: false }, edge)).toBe(lightHc);
    expect(at({ scheme: 'light', more: true }, edge)).toBe(lightHc);
  });

  it('takes the dark twin in dark high contrast, never the light one', () => {
    expect(darkHc).not.toBe(lightHc);
    expect(at({ theme: 'dark', contrast: 'high', scheme: 'light', more: false }, edge)).toBe(darkHc);
    expect(at({ scheme: 'dark', more: true }, edge)).toBe(darkHc);
  });

  it('gives a token with no dark value its twin in both themes', () => {
    const value = twinValue('media', '.blok-file-stage', '--blok-file-ink-1', '[data-blok-contrast="high"]');

    expect(value).not.toBe('#2a2c33');
    expect(at({ theme: 'light', contrast: 'high', scheme: 'light', more: false }, '--blok-file-ink-1')).toBe(value);
    expect(at({ theme: 'dark', contrast: 'high', scheme: 'dark', more: false }, '--blok-file-ink-1')).toBe(value);
    expect(at({ theme: 'dark', scheme: 'dark', more: false }, '--blok-file-ink-1')).toBe('#2a2c33');
  });

  it('gives the always-dark darkroom its dark twin in a light page', () => {
    const css = `${read('src/tools/image/darkroom/darkroom.css')}\n${buildSheet(media)}`;
    const value = twinValue('media', '.blok-darkroom', '--blok-darkroom-ink-muted', '[data-blok-contrast="high"]');
    const html = '<div class="blok-darkroom"></div>';

    expect(value).not.toBe('rgba(255, 255, 255, 0.72)');
    expect(computed(css, { theme: 'light', contrast: 'high', scheme: 'light', more: false }, html, '.blok-darkroom', '--blok-darkroom-ink-muted')).toBe(value);
    expect(computed(css, { theme: 'light', scheme: 'light', more: false }, html, '.blok-darkroom', '--blok-darkroom-ink-muted')).toBe('rgba(255, 255, 255, 0.72)');
  });

  it('gives a page-following token a twin for each page theme', () => {
    const css = `${read('src/styles/assistant.css')}\n${buildSheet(chunkNamed('askai'))}`;
    const html = '<div data-blok-assistant></div>';
    const prop = '--blok-ai-hue-1';
    const light = computed(css, { theme: 'light', contrast: 'high', scheme: 'light', more: false }, html, '[data-blok-assistant]', prop);
    const dark = computed(css, { theme: 'dark', contrast: 'high', scheme: 'dark', more: false }, html, '[data-blok-assistant]', prop);
    const normal = computed(css, { theme: 'dark', scheme: 'dark', more: false }, html, '[data-blok-assistant]', prop);

    expect(new Set([light, dark, normal]).size).toBe(3);
  });

  it('keeps the dark menu label twin out of the light theme', () => {
    const main = chunkNamed('main');
    const css = `${read('src/styles/popover-animation.css')}\n${buildSheet(main)}`;
    const html = '<div data-blok-popover></div>';
    const prop = '--blok-popover-item-label-text';

    expect(computed(css, { theme: 'light', contrast: 'high', scheme: 'dark', more: true }, html, '[data-blok-popover]', prop)).toBe('');
    expect(computed(css, { theme: 'dark', scheme: 'dark', more: false }, html, '[data-blok-popover]', prop)).toBe('rgb(240, 239, 237)');
    expect(computed(css, { theme: 'dark', contrast: 'high', scheme: 'dark', more: false }, html, '[data-blok-popover]', prop)).not.toBe('rgb(240, 239, 237)');
  });
});

const luminance = (color: string): number => {
  const [r, g, b] = (parseColor(color) ?? [0, 0, 0, 1]).slice(0, 3).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** A see-through ink laid over its solid surface. */
const over = (ink: string, surface: string): string => {
  const [r, g, b, a] = parseColor(ink) ?? [0, 0, 0, 1];
  const [sr, sg, sb] = parseColor(surface) ?? [0, 0, 0, 1];
  const mix = (top: number, under: number): number => Math.round((top * a + under * (1 - a)) * 255);

  return `rgb(${mix(r, sr)}, ${mix(g, sg)}, ${mix(b, sb)})`;
};

const ratio = (ink: string, surface: string): number => {
  const [x, y] = [luminance(over(ink, surface)), luminance(surface)].sort((p, q) => q - p);

  return (x + 0.05) / (y + 0.05);
};

describe('component contrast pairs', () => {
  const media = buildSheet(chunkNamed('media'));
  const main = buildSheet(chunkNamed('main'));
  const sources: Record<string, string> = {
    darkroom: `${read('src/tools/image/darkroom/darkroom.css')}\n${media}`,
    file: `${read('src/styles/file.css')}\n${media}`,
    image: `${read('src/styles/image.css')}\n${media}`,
    audio: `${read('src/styles/audio.css')}\n${media}`,
    toast: `${read('src/styles/notifier-card.css')}\n${main}`,
  };
  const html = [
    '<div class="blok-darkroom" id="darkroom"></div>',
    '<div data-blok-tool="file"><div class="blok-file-stage" id="file"></div></div><div class="blok-file-preview-docx" id="docx"></div>',
    '<div class="blok-image-inner"><div data-tone="paper" id="paper"></div><div data-tone="graphite" id="graphite"></div></div>',
    '<div class="blok-audio-cover-picker" data-surface="ink-well" id="well"></div>',
    '<div data-blok-interface="notifier"><div data-blok-toast-clear id="clear"></div><div data-blok-toast="card" id="card"></div><div data-blok-toast="compact" id="compact"></div></div>',
  ].join('');
  const pairs: Array<[string, string, string, string]> = [
    ['darkroom', '#darkroom', '--blok-darkroom-done-ink', '--blok-darkroom-done-bg'],
    ['darkroom', '#darkroom', '--blok-darkroom-ink', '--blok-darkroom-paper'],
    ['darkroom', '#darkroom', '--blok-darkroom-ink-muted', '--blok-darkroom-paper'],
    ['darkroom', '#darkroom', '--blok-darkroom-soft', '--blok-darkroom-paper'],
    ['darkroom', '#darkroom', '--blok-darkroom-ink', '--blok-darkroom-bg-center'],
    ['file', '#file', '--blok-file-ed-ink', '--blok-file-ed-bg'],
    ['file', '#file', '--blok-file-ink-1', '--blok-file-paper'],
    ['file', '#file', '--blok-file-ink-mid', '--blok-file-paper'],
    ['file', '#docx', '--blok-docx-ink', '--blok-docx-paper'],
    ['image', '#paper', '--blok-overlay-fg-strong', '--blok-overlay-surface'],
    ['image', '#paper', '--blok-overlay-fg', '--blok-overlay-surface'],
    ['image', '#graphite', '--blok-overlay-fg-strong', '--blok-overlay-surface'],
    ['image', '#graphite', '--blok-overlay-fg', '--blok-overlay-surface'],
    ['audio', '#well', '--blok-audio-well-ink', '--blok-audio-well-paper'],
    ['toast', '#clear', '--blok-toast-clear-ink', '--blok-toast-clear-bg'],
    ['toast', '#clear', '--blok-toast-clear-ink-muted', '--blok-toast-clear-bg'],
    ['toast', '#card', '--blok-toast-ink-on-light', '--blok-toast-ink'],
    ['toast', '#compact', '--blok-toast-compact-ink', '--blok-toast-compact-bg'],
  ];
  const themes: Array<'light' | 'dark'> = ['light', 'dark'];

  it.each(pairs)('%s %s: %s on %s reads at least as well in high contrast', (source, query, ink, surface) => {
    const worse = themes.filter((theme) => {
      const at = (contrast: 'high' | 'normal', prop: string): string => computed(sources[source], { theme, contrast, scheme: theme, more: false }, html, query, prop);

      return ratio(at('high', ink), at('high', surface)) < ratio(at('normal', ink), at('normal', surface)) - 0.01;
    });

    expect(worse).toEqual([]);
  });

  it.each([
    ['darkroom', '#darkroom', '--blok-darkroom-scroll', '--blok-darkroom-scroll-hover', '--blok-darkroom-paper'],
    ['darkroom', '#darkroom', '--blok-darkroom-row', '--blok-darkroom-row-on', '--blok-darkroom-paper'],
  ])('%s %s: %s to %s moves the same way in high contrast', (source, query, rest, hover, surface) => {
    const step = (contrast: 'high' | 'normal'): number => {
      const at = (prop: string): string => computed(sources[source], { theme: 'light', contrast, scheme: 'light', more: false }, html, query, prop);

      return Math.sign(luminance(over(at(hover), at(surface))) - luminance(over(at(rest), at(surface))));
    };

    expect(step('high')).toBe(step('normal'));
  });
});

describe('the component contrast data for the playground', () => {
  const data: Array<{ name: string; path: string; light: string | null; dark: string | null; hcLight: string | null; hcDark: string | null }> = JSON.parse(readFileSync(resolve(ROOT, 'scripts/contrast-components.json'), 'utf8'));

  it('is the generator output', () => {
    expect(data).toEqual(contrastData());
  });

  it('gives every row a high-contrast value in each theme it shows in', () => {
    expect(data.length).toBeGreaterThan(100);
    data.forEach((entry) => {
      expect(entry.light !== null || entry.dark !== null, entry.name).toBe(true);
      if (entry.light !== null) expect(entry.hcLight, `${entry.name} light`).not.toBeNull();
      if (entry.dark !== null) expect(entry.hcDark, `${entry.name} dark`).not.toBeNull();
    });
  });
});
