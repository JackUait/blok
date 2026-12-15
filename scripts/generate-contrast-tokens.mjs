#!/usr/bin/env node
// Writes src/styles/colors-contrast.css and src/styles/database-contrast.css:
// a high-contrast value, light and dark, for every color in the palette blocks
// of colors.css and database.css, from the contrast rule. Each sheet must load
// right after its source, or the source's normal values win (all zero-specificity).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import {
  CONTRAST_AUTO, CONTRAST_HIGH, OS_DARK, OS_LIGHT, OS_MORE, THEME_DARK, THEME_LIGHT, rule,
} from './generate-notion-colors.mjs';
import { createContrastRule, parseColor } from './lib/contrast-rule.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

const NOTION = readJson('scripts/notion-colors.json');
const contrast = createContrastRule(NOTION, readJson('scripts/blok-token-map.json'));

/** The Notion token whose high-contrast change a token follows, where scripts/blok-token-map.json maps none or the wrong one. */
const LIKE = {
  // Focus rings stay blue (USER). The map's picks turn them white or navy.
  '--blok-focus-ring': '--blok-blue-line-accent',
  '--blok-search-input-focus-border': '--blok-blue-line-accent',
  '--blok-database-list-row-ring': '--blok-blue-line-accent',
  // Colored text and rings keep their hue: the map's picks clip them to white, magenta or cyan.
  '--blok-color-orange-text-on-fill': '--blok-orange-text',
  '--blok-color-yellow-text-on-fill': '--blok-yellow-text',
  '--blok-color-pink-text-on-fill': '--blok-pink-text',
  '--blok-checklist-hover-ring': '--blok-blue-line-soft-overlay',
  '--blok-database-option-blue-ring': '--blok-blue-line-soft-overlay',
  '--blok-database-option-pink-ring': '--blok-pink-line-soft-overlay',
  '--blok-database-column-pink-ring': '--blok-pink-line-soft-overlay',
  '--blok-database-confirm-destructive-border': '--blok-red-line-soft-overlay',
  '--blok-mention-hover-bg': '--blok-fill-soft',
  '--blok-breadcrumb-separator': '--blok-gray-line',
  '--blok-dnd-drop-into-bg': '--blok-blue-fill-hover-overlay',
  '--blok-video-theater-scrim': '--blok-modal-underlay-fill',
  '--blok-video-scrim-strong': '--blok-modal-underlay-fill',
  '--blok-video-scrim-mid': '--blok-modal-underlay-fill',
  '--blok-video-island-bg': '--blok-modal-underlay-fill',
  '--blok-video-theater-shadow': '--blok-shadow-md-primary-outline',
  '--blok-video-shadow-hover': '--blok-shadow-md-primary-outline',
  '--blok-video-island-shadow': '--blok-shadow-md-primary-outline',
  '--blok-video-island-play-bg': '--blok-fill-page',
  '--blok-video-island-play-fg': '--blok-icon',
  '--blok-video-island-play-bg-hover': '--blok-fill-hover',
};

const SELECTION = new Set(['--blok-selection', '--blok-selection-inline']);

const PALETTE = {
  light: ':where([data-blok-interface])',
  osDark: ':where(:root:not([data-blok-theme="light"]) [data-blok-interface])',
  attrDark: ':where([data-blok-theme="dark"] [data-blok-interface])',
};

const NAMED = { black: '#000000', white: '#ffffff' };
const page = NOTION.find((token) => token.name === '--blok-fill-page');

/** An icon's ink. A plate or line around an icon (`-bg`, `border`) may stay see-through. */
export const isIconToken = (name) => /icon|glyph|chevron|arrow/.test(name) && !/-bg\b|border|ring|shadow/.test(name);

const isColor = (value) => !/var\(/.test(value) && /#[0-9a-f]{3,8}\b|\brgba?\(|\b(?:black|white)\b/i.test(value);

/** A translucent color laid over a solid one. */
const over = ([r, g, b, a], [r2, g2, b2]) => {
  const byte = (top, under) => Math.round((top * a + under * (1 - a)) * 255).toString(16).padStart(2, '0');

  return `#${byte(r, r2)}${byte(g, g2)}${byte(b, b2)}`;
};

/** A hex color as rgb() or rgba(), for a source written that way. */
const asRgb = (hex) => {
  const [r, g, b, a] = parseColor(hex);
  const rgb = [r, g, b].map((channel) => Math.round(channel * 255)).join(', ');

  return a < 1 ? `rgba(${rgb}, ${Math.round(a * 1000) / 1000})` : `rgb(${rgb})`;
};

/**
 * A palette value's high-contrast value. Icons stay solid: a see-through one is laid over the page.
 * @param {string} name
 * @param {string} value
 * @param {'light' | 'dark'} theme
 * @returns {string}
 */
export const contrastFor = (name, value, theme) => {
  // Selection is one blue in both themes (CLAUDE.md); high contrast raises its alpha by 1.5.
  const selection = SELECTION.has(name) && parseColor(value);

  if (selection) {
    return `rgba(${selection.slice(0, 3).map((channel) => Math.round(channel * 255)).join(', ')}, ${Math.round(selection[3] * 1.5 * 1000) / 1000})`;
  }

  const named = value.replace(/\b(black|white)\b/gi, (word) => NAMED[word.toLowerCase()]);
  const hc = contrast.value(named, { theme, like: LIKE[name] ?? name });
  const rgba = parseColor(hc);
  const solid = isIconToken(name) && rgba && rgba[3] < 1 ? over(rgba, parseColor(page[theme])) : hc;
  const same = (a, b) => a !== null && b !== null && a.every((channel, i) => Math.round(channel * 255) === Math.round(b[i] * 255));

  // Unchanged by the rule: keep the source's own spelling.
  if (same(parseColor(solid), parseColor(named))) {
    return value;
  }

  return /\brgba?\(/.test(value) ? solid.replace(/#[0-9a-f]{6,8}\b/gi, asRgb) : solid;
};

/**
 * The three palette blocks of a sheet, and the zero-specificity rules after them that set a palette token.
 * @param {string} css
 * @returns {{ light: Map<string, string>, osDark: Map<string, string>, attrDark: Map<string, string>, trailing: import('postcss').Rule[] }}
 */
export const readPalette = (css) => {
  /** @type {Record<'light' | 'osDark' | 'attrDark', Map<string, string>>} */
  const blocks = { light: new Map(), osDark: new Map(), attrDark: new Map() };
  /** @type {import('postcss').Rule[]} */
  const trailing = [];

  postcss.parse(css).walkRules((node) => {
    const first = node.selectors[0];
    const block = Object.keys(PALETTE).find((key) => first === PALETTE[key]);

    if (block === undefined) {
      if (node.parent?.type === 'root' && node.selectors.every((selector) => selector.startsWith(':where('))) {
        trailing.push(node);
      }

      return;
    }
    // Only rules after the last palette block beat it.
    trailing.length = 0;
    node.each((decl) => {
      if (decl.type === 'decl' && decl.prop.startsWith('--')) blocks[block].set(decl.prop, decl.value);
    });
  });

  const names = new Set([...blocks.light.keys(), ...blocks.osDark.keys(), ...blocks.attrDark.keys()]);

  return {
    ...blocks,
    trailing: trailing.filter((node) => node.nodes.some((decl) => decl.type === 'decl' && names.has(decl.prop))),
  };
};

/** The generated sheet for one palette source. */
export const buildContrastSheet = (css, source) => {
  const { light, osDark, attrDark, trailing } = readPalette(css);
  const names = [...new Set([...light.keys(), ...osDark.keys(), ...attrDark.keys()])];
  const lines = (values, theme) => names
    .filter((name) => values.has(name) && isColor(values.get(name)))
    .map((name) => `${name}: ${contrastFor(name, values.get(name), theme)};`);
  const dark = (block) => new Map(names.flatMap((name) => {
    const value = block.get(name) ?? light.get(name);

    return value === undefined ? [] : [[name, value]];
  }));
  const hcLight = lines(light, 'light');
  const hcOsDark = lines(dark(osDark), 'dark');
  const hcAttrDark = lines(dark(attrDark), 'dark');

  return [
    `/* Generated by scripts/generate-contrast-tokens.mjs from ${source}. Do not edit. */\n`,
    '/* High contrast: data-blok-contrast="high", or no attribute and the OS asks for more contrast. */\n',
    rule(`:root${THEME_LIGHT}${CONTRAST_HIGH} `, null, hcLight),
    rule(`:root${THEME_LIGHT}${CONTRAST_AUTO} `, OS_MORE, hcLight),
    rule(`:root:not(${THEME_DARK})${CONTRAST_HIGH} `, OS_LIGHT, hcLight),
    rule(`:root:not(${THEME_DARK})${CONTRAST_AUTO} `, `${OS_LIGHT} and ${OS_MORE}`, hcLight),
    // OS dark before explicit dark: the OS-dark rules also match an explicit dark
    // theme, and there the explicit dark values must win, as they do in the source.
    rule(`:root:not(${THEME_LIGHT})${CONTRAST_HIGH} `, OS_DARK, hcOsDark),
    rule(`:root:not(${THEME_LIGHT})${CONTRAST_AUTO} `, `${OS_DARK} and ${OS_MORE}`, hcOsDark),
    rule(`:root${THEME_DARK}${CONTRAST_HIGH} `, null, hcAttrDark),
    rule(`:root${THEME_DARK}${CONTRAST_AUTO} `, OS_MORE, hcAttrDark),
    ...(trailing.length > 0 ? [`/* Repeated from ${source} so they still win over the values above. */\n`] : []),
    ...trailing.map((node) => `${node.toString()}\n`),
  ].filter((part) => part !== '').join('\n');
};

const SOURCES = [
  ['src/styles/colors.css', 'src/styles/colors-contrast.css'],
  ['src/styles/database.css', 'src/styles/database-contrast.css'],
];

/**
 * Every palette color token with its normal and high-contrast values, for the
 * playground's Colors page (scripts/contrast-palette.json). Dark is the explicit dark theme.
 * @returns {Array<{ name: string, path: string, light: string | null, dark: string | null, hcLight: string | null, hcDark: string | null }>}
 */
export const contrastData = () => SOURCES.flatMap(([source]) => {
  const { light, attrDark } = readPalette(readFileSync(resolve(root, source), 'utf8'));
  const names = [...new Set([...light.keys(), ...attrDark.keys()])].sort();
  const sheet = source.replace('src/styles/', '');

  return names.flatMap((name) => {
    const normalLight = light.get(name) ?? null;
    const normalDark = attrDark.get(name) ?? normalLight;
    const lightColor = normalLight !== null && isColor(normalLight) ? normalLight : null;
    const darkColor = normalDark !== null && isColor(normalDark) ? normalDark : null;

    if (lightColor === null && darkColor === null) {
      return [];
    }

    return [{
      name, path: sheet, light: lightColor, dark: darkColor,
      hcLight: lightColor === null ? null : contrastFor(name, lightColor, 'light'),
      hcDark: darkColor === null ? null : contrastFor(name, darkColor, 'dark'),
    }];
  });
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(resolve(root, 'scripts/contrast-palette.json'), `${JSON.stringify(contrastData(), null, 1)}\n`);
  for (const [source, output] of [
    ['src/styles/colors.css', 'src/styles/colors-contrast.css'],
    ['src/styles/database.css', 'src/styles/database-contrast.css'],
  ]) {
    writeFileSync(resolve(root, output), buildContrastSheet(readFileSync(resolve(root, source), 'utf8'), source));
    console.log(`wrote ${output}`);
  }
}
