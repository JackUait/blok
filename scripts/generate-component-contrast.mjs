#!/usr/bin/env node
// Writes src/styles/high-contrast/<chunk>.css: a high-contrast twin for every
// --blok-* color token that a component rule sets to a color literal.
// The palette tokens get theirs in colors.css, database.css and notion-colors.css.
//
// A twin keeps its original's selector and adds `:where(:root<condition> *)` to
// the subject, so its specificity is the original's. It wins by coming later:
// each chunk entry imports its twin sheet last. A twin with more specificity
// would also beat a later rule that overrides the token on purpose.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

import { createContrastRule } from './lib/contrast-rule.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Each chunk's twins load at the end of the same chunk, so they come after their originals.
 * @type {Array<{ name: string, entry: string, twinImport: string }>}
 */
export const CHUNKS = [
  { name: 'main', entry: 'src/styles/main.css', twinImport: './high-contrast/main.css' },
  { name: 'media', entry: 'src/styles/lazy/media.css', twinImport: '../high-contrast/media.css' },
  { name: 'askai', entry: 'src/styles/lazy/askai.css', twinImport: '../high-contrast/askai.css' },
  { name: 'presence', entry: 'src/styles/lazy/presence.css', twinImport: '../high-contrast/presence.css' },
  { name: 'block-preview', entry: 'src/styles/lazy/block-preview.css', twinImport: '../high-contrast/block-preview.css' },
  { name: 'database', entry: 'src/styles/lazy/database.css', twinImport: '../high-contrast/database.css' },
];

/** @param {{ name: string }} chunk */
export const sheetPath = (chunk) => `src/styles/high-contrast/${chunk.name}.css`;

/** The file stage's paper and its inks, by the Notion job each does. */
const PAPER_INKS = [
  [/-paper$/, 'light', '--blok-fill-page'],
  [/-paper-edge$/, 'light', '--blok-line'],
  [/-ink-1$/, 'light', '--blok-text'],
  [/-ink-(2|mid)$/, 'light', '--blok-text-soft'],
  [/-ink-3$/, 'light', '--blok-text-faint'],
  [/-metal$/, 'light', '--blok-icon-soft'],
];

/**
 * Where a rule with no theme of its own sits, which says how its colors shift:
 * - `light` / `dark`: a surface that looks the same in both page themes. One twin, made with that theme's shift.
 * - `page`: it follows the page. A light twin for the light theme and a dark twin for the dark one.
 * `tokens` names tokens in the rule that sit on another surface, and may name the Notion
 * token whose change they follow when blok-token-map.json maps them to an unrelated one.
 * An entry for a themed rule sets only the shift and the Notion token, never its theme guard.
 * @type {Array<{ file: string, selector: string | RegExp, surface: 'light' | 'dark' | 'page', tokens?: Array<[RegExp, 'light' | 'dark' | 'page', string?]>, why: string }>}
 */
export const SURFACES = [
  {
    file: 'src/styles/page-title.css', selector: ':is([data-blok-page-cover], [data-blok-page-cover-picker])', surface: 'light',
    tokens: [[/-shadow$/, 'page'], [/-hint-/, 'dark']],
    why: 'Covers are pictures, the same pastels in both themes. The shadows sit on the page. The hint is a dark scrim chip.',
  },
  {
    file: 'src/styles/notifier-card.css', selector: "[data-blok-interface='notifier']:has(> [data-blok-toast='card'])", surface: 'dark',
    why: 'The cards peeking behind a toast are dark in every theme.',
  },
  {
    file: 'src/styles/notifier-card.css', selector: "[data-blok-interface='notifier'] > [data-blok-toast-clear]", surface: 'dark',
    why: 'The clear-all button is a dark toast part in every theme.',
  },
  {
    file: 'src/styles/notifier-card.css', selector: "[data-blok-interface='notifier'] [data-blok-toast='card']", surface: 'dark',
    tokens: [[/ink-on-light|spinner-track$|primary-hover/, 'light']],
    why: 'The toast card is dark in every theme. Its primary button is light, so the ink and spinner on it shift as light.',
  },
  {
    file: 'src/styles/notifier-card.css', selector: "[data-blok-interface='notifier'] [data-blok-toast='compact']", surface: 'dark',
    tokens: [[/-shadow$/, 'page']],
    why: 'Notion\'s compact toast is dark in both themes. Its shadow falls on the page.',
  },
  {
    file: 'src/tools/image/darkroom/darkroom.css', selector: '.blok-darkroom-veil, .blok-darkroom', surface: 'dark',
    tokens: [
      [/-done-bg$/, 'light', '--blok-fill-page'],
      [/-done-ink$/, 'light', '--blok-text'],
      // One Notion token for both, so hover stays lighter than rest.
      [/-scroll(-hover)?$/, 'dark', '--blok-text-soft'],
    ],
    why: 'The darkroom is dark in every host theme (its own comment says so). Done is a white button with black ink.',
  },
  {
    file: 'src/tools/image/darkroom/markup-panel.css', selector: '.blok-darkroom__markup', surface: 'dark',
    why: 'The markup panel lives in the always-dark darkroom.',
  },
  {
    file: 'src/tools/image/darkroom/markup-panel.css', selector: '.blok-darkroom__markup-shapes, .blok-darkroom__markup-shapes[data-blok-top-layer][popover]', surface: 'dark',
    why: 'The shapes menu is cut from the darkroom panel.',
  },
  {
    file: 'src/tools/image/darkroom/markup-editor.css', selector: '.blok-markup-layer', surface: 'dark',
    why: 'Selection boxes and handles draw over the photo on the darkroom stage, white on dark.',
  },
  {
    file: 'src/styles/image.css', selector: '.blok-image-inner [data-tone="paper"]', surface: 'light',
    why: 'The paper tone is a white toolbar in both themes.',
  },
  {
    file: 'src/styles/image.css', selector: '.blok-image-inner [data-tone="graphite"]', surface: 'dark',
    why: 'The graphite tone is a dark toolbar in both themes.',
  },
  {
    file: 'src/styles/audio.css', selector: '[data-blok-tool="audio"]', surface: 'page',
    why: 'Thumb and bead shadows fall on the page; the sheen sits on ink that follows the page text color.',
  },
  {
    file: 'src/styles/audio.css', selector: '.blok-audio-cover-picker[data-surface="ink-well"], .blok-audio-cover-picker[data-surface="ink-well"][data-blok-top-layer][popover]', surface: 'light',
    why: 'The ink well is warm paper in both themes.',
  },
  {
    file: 'src/styles/file.css', selector: '[data-blok-tool="file"] .blok-file-stage', surface: 'light',
    tokens: [[/^--blok-file-(frame|on-frame|glass|glare|badge-wash|chip|ed-)/, 'dark'], ...PAPER_INKS],
    why: 'The stage draws a paper sheet (light in both themes) and a device frame and code editor (dark in both).',
  },
  {
    file: 'src/styles/file.css', selector: '[data-blok-theme="dark"] [data-blok-tool="file"] .blok-file-stage', surface: 'light', tokens: PAPER_INKS,
    why: 'In the dark theme the sheet is warm off-white paper, still a light surface.',
  },
  {
    file: 'src/styles/file.css', selector: ':root:not([data-blok-theme="light"]) [data-blok-tool="file"] .blok-file-stage', surface: 'light', tokens: PAPER_INKS,
    why: 'In the dark theme the sheet is warm off-white paper, still a light surface.',
  },
  {
    file: 'src/styles/file.css', selector: /^\[data-blok-tool="file"\] \.blok-file-tab \[data-lang="[a-z]+"\]$/, surface: 'dark',
    why: 'Language badges sit on the tabs of the dark code editor.',
  },
  {
    file: 'src/styles/file.css', selector: /^\.blok-file-preview-(docx|pdf|pptx)$/, surface: 'light',
    why: 'Document previews are white paper in both themes.',
  },
  {
    file: 'src/styles/assistant.css', selector: '[data-blok-assistant], [data-blok-assistant][data-blok-top-layer][popover]', surface: 'page',
    why: 'The Ask AI hues paint on the bar, which follows the page theme.',
  },
  {
    file: 'src/styles/ask-ai-menu.css', selector: '[data-blok-ask-ai]', surface: 'page',
    why: 'The Ask AI menu hues paint on a popover, which follows the page theme.',
  },
  {
    file: 'src/styles/presence.css', selector: '[data-blok-interface]', surface: 'page',
    why: 'Collaborator carets and labels sit on the page.',
  },
  {
    file: 'src/styles/block-preview.css', selector: "[data-blok-interface='block-preview']", surface: 'dark',
    tokens: [[/paper-edge|lift-shadow/, 'page']],
    why: 'The toolbox preview is a dark card; the paper inside it takes the page color.',
  },
];

// Copied from scripts/generate-notion-colors.mjs; the test checks they still match.
export const THEME_LIGHT = '[data-blok-theme="light"]';
export const THEME_DARK = '[data-blok-theme="dark"]';
export const CONTRAST_HIGH = '[data-blok-contrast="high"]';
export const CONTRAST_AUTO = ':not([data-blok-contrast="normal"])';
const OS_DARK = '(prefers-color-scheme: dark)';
const OS_LIGHT = '(prefers-color-scheme: light)';
const OS_MORE = '(prefers-contrast: more)';

/** Root condition and media for each case, in the order notion-colors.css uses. */
const CONDITIONS = {
  any: [
    { root: CONTRAST_HIGH, media: null },
    { root: CONTRAST_AUTO, media: OS_MORE },
  ],
  light: [
    { root: `${THEME_LIGHT}${CONTRAST_HIGH}`, media: null },
    { root: `${THEME_LIGHT}${CONTRAST_AUTO}`, media: OS_MORE },
    { root: `:not(${THEME_DARK})${CONTRAST_HIGH}`, media: OS_LIGHT },
    { root: `:not(${THEME_DARK})${CONTRAST_AUTO}`, media: `${OS_LIGHT} and ${OS_MORE}` },
  ],
  dark: [
    { root: `${THEME_DARK}${CONTRAST_HIGH}`, media: null },
    { root: `${THEME_DARK}${CONTRAST_AUTO}`, media: OS_MORE },
    { root: `:not(${THEME_LIGHT})${CONTRAST_HIGH}`, media: OS_DARK },
    { root: `:not(${THEME_LIGHT})${CONTRAST_AUTO}`, media: `${OS_DARK} and ${OS_MORE}` },
  ],
};

/** The colors the contrast engine moves. */
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;

/** Files whose palette rules lane P's sheets own. Their component rules are still twinned here. */
const PALETTE_FILES = new Set(['src/styles/colors.css', 'src/styles/notion-colors.css', 'src/styles/database.css']);
// The generated high-contrast sheets are outputs, never inputs.
const SKIPPED_FILES = new Set(['src/styles/colors.css', 'src/styles/notion-colors.css', 'src/styles/colors-contrast.css', 'src/styles/database-contrast.css']);

const norm = (text) => text.replace(/\s+/g, ' ').trim();
const rel = (file) => relative(root, file);

/** Every rule of a chunk in cascade order, with the file it came from. */
const chunkRules = (chunk) => {
  const rules = [];
  const files = [];

  const visit = (file) => {
    const name = rel(file);

    if (files.includes(name) || name.startsWith('src/styles/high-contrast/')) return;
    files.push(name);
    const tree = postcss.parse(readFileSync(file, 'utf8'));

    tree.each((node) => {
      if (node.type === 'atrule' && node.name === 'import') {
        const spec = /^['"](\.[^'"]+)['"]/.exec(node.params)?.[1];

        if (spec) visit(resolve(dirname(file), spec));

        return;
      }
      node.type === 'rule' ? rules.push({ file: name, rule: node }) : node.walkRules?.((rule) => rules.push({ file: name, rule }));
    });
  };

  visit(resolve(root, chunk.entry));

  return { rules, files };
};

/**
 * @param {{ entry: string }} chunk
 * @returns {string[]} the chunk's source files, entry first
 */
export const chunkFiles = (chunk) => chunkRules(chunk).files;

const mediaOf = (rule) => {
  const chain = [];

  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type !== 'atrule' || node.name !== 'media') {
      throw new Error(`${rule.selector}: twins support only @media parents, found @${node.name}`);
    }
    chain.unshift(norm(node.params));
  }

  return chain;
};

const inKeyframes = (rule) => {
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type === 'atrule' && /keyframes$/.test(node.name)) return true;
  }

  return false;
};

/** The theme a rule names itself, through its selector or a media query. */
const contextOf = (selector, media) => {
  const positive = selector.replace(/:not\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '');
  const dark = positive.includes(THEME_DARK) || media.some((m) => m.includes(OS_DARK));
  const light = positive.includes(THEME_LIGHT) || media.some((m) => m.includes(OS_LIGHT));

  if (dark && light) throw new Error(`${selector}: names both themes`);

  return dark ? 'dark' : light ? 'light' : null;
};

const THEME_PREFIX = /:root:not\(\[data-blok-theme="light"\]\)\s+|:root\[data-blok-theme="dark"\]\s+|\[data-blok-theme="dark"\]\s+/g;
const coreItems = (selector) => norm(selector.replace(THEME_PREFIX, '')).split(/\s*,\s*/);

const findSurface = (file, selector) => SURFACES.find((surface) => surface.file === file
  && (surface.selector instanceof RegExp ? surface.selector.test(norm(selector)) : norm(surface.selector) === norm(selector)));

/**
 * Every component color token declaration of a chunk.
 * @typedef {{ file: string, rule: import('postcss').Rule, selector: string, media: string[], prop: string, value: string, important: boolean, context: 'light' | 'dark' | null, kind: 'context' | 'guarded' | 'surface', surface: 'light' | 'dark' | 'page' | null, like: string, surfaceKey: string | null }} Entry
 * @param {{ entry: string }} chunk
 * @returns {Entry[]}
 */
export const inventory = (chunk) => {
  const found = [];

  for (const { file, rule } of chunkRules(chunk).rules) {
    if (SKIPPED_FILES.has(file) || file.startsWith('src/styles/high-contrast/') || inKeyframes(rule)) continue;
    if (PALETTE_FILES.has(file) && rule.selectors.every((item) => item.startsWith(':where('))) continue;

    rule.each((decl) => {
      if (decl.type !== 'decl' || !decl.prop.startsWith('--blok-') || !COLOR.test(decl.value)) return;
      const media = mediaOf(rule);

      found.push({ file, rule, selector: norm(rule.selector), media, prop: decl.prop, value: decl.value, important: decl.important === true, context: contextOf(rule.selector, media) });
    });
  }

  const darkCores = found.filter((entry) => entry.context === 'dark').map((entry) => ({ prop: entry.prop, items: coreItems(entry.selector) }));

  return found.map((entry) => {
    const surface = findSurface(entry.file, entry.selector);
    const token = surface?.tokens?.find(([pattern]) => pattern.test(entry.prop));
    const listed = {
      surface: token?.[1] ?? surface?.surface ?? null,
      like: token?.[2] ?? entry.prop,
      surfaceKey: surface ? `${surface.file} ${surface.selector}` : null,
    };

    if (entry.context !== null) return { ...entry, kind: 'context', ...listed };

    const items = coreItems(entry.selector);
    const overridden = darkCores.some((dark) => dark.prop === entry.prop && dark.items.some((item) => items.includes(item)));

    return { ...entry, kind: overridden ? 'guarded' : 'surface', ...listed };
  });
};

/** [conditions, engine theme] pairs an entry's twins need. */
const plansOf = (entry) => {
  // A listed surface sets the shift of a themed rule too: light paper stays light paper in the dark theme.
  const fixed = entry.surface === 'light' || entry.surface === 'dark' ? entry.surface : null;

  if (entry.kind === 'context') return [['any', fixed ?? entry.context]];
  if (entry.kind === 'guarded') return [['light', fixed ?? 'light']];
  if (entry.surface === 'page') return [['light', 'light'], ['dark', 'dark']];
  if (entry.surface === null) throw new Error(`${entry.file} ${entry.selector}: add it to SURFACES`);

  return [['any', entry.surface]];
};

/** Adds a condition to the subject of every selector in the list, before any pseudo-element. */
const withCondition = (selector, rootCondition) => selectorParser((selectors) => {
  selectors.each((item) => {
    const nodes = item.nodes;
    let at = nodes.length;

    while (at > 0 && nodes[at - 1].type === 'pseudo' && nodes[at - 1].value.startsWith('::')) at -= 1;
    const condition = selectorParser().astSync(`:where(:root${rootCondition} *)`).nodes[0].nodes[0];

    if (at === nodes.length) item.append(condition);
    else item.insertBefore(nodes[at], condition);
  });
}).processSync(norm(selector));

const loadEngine = () => createContrastRule(
  JSON.parse(readFileSync(resolve(root, 'scripts/notion-colors.json'), 'utf8')),
  JSON.parse(readFileSync(resolve(root, 'scripts/blok-token-map.json'), 'utf8')),
);

let engine = null;

const shift = (entry, theme) => {
  const value = engine.value(entry.value, { theme, like: entry.like });

  return NEUTRAL.has(entry.prop) ? neutral(value) : value;
};

/**
 * Selected-state fills stay gray in every mode (CLAUDE.md "No blue selected states";
 * test/unit/styles/selected-state-neutral.test.ts). Notion's own high-contrast hover
 * fill is warm, so these drop their tint and keep their lightness.
 */
const NEUTRAL = new Set(['--blok-icon-active-bg', '--blok-popover-icon-active-bg', '--blok-item-focus-bg', '--blok-item-focus-shadow', '--blok-selection-inactive']);

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

const neutral = (css) => longHex(css).replace(/#([0-9a-f]{6})([0-9a-f]{2})?\b/gi, (_match, rgb, alpha = '') => {
  const [r, g, b] = [0, 2, 4].map((i) => toLinear(parseInt(rgb.slice(i, i + 2), 16) / 255));
  const gray = Math.round(fromLinear(0.2126 * r + 0.7152 * g + 0.0722 * b) * 255).toString(16).padStart(2, '0');

  return `#${gray}${gray}${gray}${alpha}`;
});

/** #abc and #abcd as #aabbcc and #aabbccdd. */
const longHex = (css) => css.replace(/#([0-9a-f]{3,4})\b/gi, (_match, short) => `#${[...short].map((c) => c + c).join('')}`);

/** The engine writes hex; style tests and the originals read rgb()/rgba(). */
const asRgb = (css) => longHex(css).replace(/#([0-9a-f]{6})([0-9a-f]{2})?\b/gi, (_match, rgb, alpha) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(rgb.slice(i, i + 2), 16));

  return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Number((parseInt(alpha, 16) / 255).toFixed(3))})`;
});

/**
 * The twin sheet of a chunk, or '' when it has no component color tokens.
 * @param {{ name: string, entry: string }} chunk
 * @returns {string}
 */
export const buildSheet = (chunk) => {
  const entries = inventory(chunk);

  if (entries.length === 0) return '';
  engine ??= loadEngine();

  const byRule = new Map();

  for (const entry of entries) {
    byRule.set(entry.rule, [...(byRule.get(entry.rule) ?? []), entry]);
  }

  const blocks = [];

  for (const [rule, list] of byRule) {
    const media = list[0].media;

    for (const set of ['any', 'light', 'dark']) {
      for (const condition of CONDITIONS[set]) {
        const lines = list.flatMap((entry) => plansOf(entry)
          .filter(([conditions]) => conditions === set)
          .map(([, theme]) => `${entry.prop}: ${norm(asRgb(shift(entry, theme)))}${entry.important ? ' !important' : ''};`));

        if (lines.length === 0) continue;
        const queries = [...media, ...(condition.media ? [condition.media] : [])];

        if (queries.some((query) => query.includes(','))) throw new Error(`${rule.selector}: cannot join media list ${queries.join(' / ')}`);
        const body = `${withCondition(rule.selector, condition.root)} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}`;

        blocks.push(queries.length === 0 ? body : `@media ${queries.join(' and ')} {\n${body.replace(/^/gm, '  ')}\n}`);
      }
    }
  }

  return `/* Generated by scripts/generate-component-contrast.mjs. Do not edit. High-contrast twins of the component color tokens in ${chunk.entry}. */\n${blocks.join('\n')}\n`;
};

/**
 * Every component color token with its normal and high-contrast values, for the
 * playground's Colors page (scripts/contrast-components.json). One row per token and rule.
 * @returns {Array<{ name: string, path: string, light: string | null, dark: string | null, hcLight: string | null, hcDark: string | null }>}
 */
export const contrastData = () => {
  engine ??= loadEngine();
  const rows = new Map();

  for (const chunk of CHUNKS) {
    for (const entry of inventory(chunk)) {
      const path = `${entry.file.replace(/^src\//, '')} · ${entry.selector}`;
      const key = `${entry.prop} ${path}`;
      const row = rows.get(key) ?? { name: entry.prop, path, light: null, dark: null, hcLight: null, hcDark: null };

      for (const [, theme] of plansOf(entry)) {
        const hc = norm(asRgb(shift(entry, theme)));

        if (theme === 'light') {
          row.light = norm(entry.value);
          row.hcLight = hc;
        } else {
          row.dark = norm(entry.value);
          row.hcDark = hc;
        }
      }
      rows.set(key, row);
    }
  }

  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(resolve(root, 'scripts/contrast-components.json'), `${JSON.stringify(contrastData(), null, 1)}\n`);
  for (const chunk of CHUNKS) {
    const sheet = buildSheet(chunk);
    const path = resolve(root, sheetPath(chunk));

    if (sheet === '') {
      if (existsSync(path)) rmSync(path);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, sheet);
    console.log(`${sheetPath(chunk)}: ${inventory(chunk).length} tokens`);
  }
}
