#!/usr/bin/env node
// Writes src/styles/notion-colors.css and scripts/design-tokens.json from
// scripts/notion-colors.json (Notion's light, dark and high-contrast values).
// A token Notion gives no high-contrast value gets one from the contrast rule.
// Every block is zero-specificity like colors.css, so a host's
// [data-blok-interface] { --blok-*: … } still overrides any of them.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContrastRule } from './lib/contrast-rule.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const SCOPES = ['[data-blok-interface]', '[data-blok-popover]', '[data-blok-top-layer]:not([data-blok-interface] *)'];

export const THEME_LIGHT = '[data-blok-theme="light"]';
export const THEME_DARK = '[data-blok-theme="dark"]';
export const CONTRAST_HIGH = '[data-blok-contrast="high"]';
export const CONTRAST_AUTO = ':not([data-blok-contrast="normal"])';
export const OS_DARK = '(prefers-color-scheme: dark)';
export const OS_LIGHT = '(prefers-color-scheme: light)';
export const OS_MORE = '(prefers-contrast: more)';
export const DARK_SCOPE = '[data-blok-theme-scope="dark"]';
export const LIGHT_SCOPE = '[data-blok-theme-scope="light"]';

/** One rule: every scope under an ancestor condition, optionally inside a media query. */
export const rule = (prefix, media, declarations) => {
  if (declarations.length === 0) return '';
  const selectors = SCOPES.map((scope) => `:where(${prefix}${scope})`);

  if (media === null) {
    return `${selectors.join(',\n')} {\n${declarations.map((line) => `  ${line}`).join('\n')}\n}\n`;
  }

  return `@media ${media} {\n  ${selectors.join(',\n  ')} {\n${declarations.map((line) => `    ${line}`).join('\n')}\n  }\n}\n`;
};

/**
 * Fills each missing high-contrast value from the contrast rule and records
 * where it came from. The rule learns only from the raw file, so a derived
 * value never shapes another.
 */
export const fillContrast = (colors) => {
  const contrast = createContrastRule(colors);
  const derive = (normal, theme, name) => (normal === null ? null : contrast.value(normal, { theme, like: name }));

  return colors.map((color) => (color.hcLight === null && color.hcDark === null
    ? { ...color, hcLight: derive(color.light, 'light', color.name), hcDark: derive(color.dark, 'dark', color.name), hcSource: 'derived' }
    : { ...color, hcSource: 'notion' }));
};

/** One rule on a single selector, for the dark theme scope. */
const scoped = (selector, media, declarations) => {
  if (declarations.length === 0) return '';
  if (media === null) return `${selector} {\n${declarations.map((line) => `  ${line}`).join('\n')}\n}\n`;

  return `@media ${media} {\n  ${selector} {\n${declarations.map((line) => `    ${line}`).join('\n')}\n  }\n}\n`;
};

/**
 * Blok's standing decisions that change a Notion role token's value for its
 * whole job (scripts/notion-color-overrides.json). Notion's value stays in the
 * manifest so the difference is never hidden.
 */
export const applyOverrides = (colors, overrides) => {
  const known = new Set(colors.map((color) => color.name));
  const unknown = Object.keys(overrides).filter((name) => !known.has(name));

  if (unknown.length > 0) throw new Error(`override for a token Notion does not have: ${unknown.join(', ')}`);

  return colors.map((color) => {
    const override = overrides[color.name];

    if (override === undefined) return color;

    return {
      ...color,
      light: override.light ?? color.light,
      dark: override.dark ?? color.dark,
      hcLight: override.hcLight ?? color.hcLight,
      hcDark: override.hcDark ?? color.hcDark,
      override: { reason: override.reason, notion: { light: color.light, dark: color.dark } },
    };
  });
};

/**
 * Blok-own tokens (scripts/blok-own-color-tokens.json): jobs Notion has no token
 * for. A missing high-contrast value comes from the contrast rule, which learns
 * only from Notion's own pairs.
 */
export const buildOwnTokens = (own, notionColors) => {
  const contrast = createContrastRule(notionColors);
  const derive = (normal, theme, name) => contrast.value(normal, { theme, like: name });

  return own.map((token) => {
    const given = token.hcLight !== undefined && token.hcDark !== undefined;

    return {
      name: token.name,
      light: token.light,
      dark: token.dark,
      hcLight: token.hcLight ?? derive(token.light, 'light', token.name),
      hcDark: token.hcDark ?? derive(token.dark, 'dark', token.name),
      hcSource: given ? 'blok' : 'derived',
    };
  });
};

const differs = (contrast, normal) => contrast !== null && contrast !== normal;

/**
 * Light, then dark, then high contrast. Each contrast rule names its theme too,
 * so a light contrast value never reaches dark. They come last so they beat the
 * normal values; no other sheet may declare these tokens.
 */
export const buildCss = (colors) => {
  const lines = (pick) => colors.filter((color) => pick(color) !== null).map((color) => `${color.name}: ${pick(color)};`);
  // Hover helpers, as Notion's --btn-adj-dir / --btn-adj-mult: a solid fill's hover
  // moves lightness by dir * mult * 5, a translucent one scales alpha by 1 + 0.5 * mult.
  const light = ['--blok-hover-dir: -1;', '--blok-hover-mult: 1;', ...lines((color) => color.light)];
  const dark = ['--blok-hover-dir: 1;', ...lines((color) => color.dark)];
  const hcLight = ['--blok-hover-mult: 3;', ...lines((color) => (differs(color.hcLight, color.light) ? color.hcLight : null))];
  const hcDark = ['--blok-hover-mult: 3;', ...lines((color) => (differs(color.hcDark, color.dark) ? color.hcDark : null))];

  return [
    '/* Generated by scripts/generate-notion-colors.mjs from scripts/notion-colors.json. Do not edit. */\n',
    rule('', null, light),
    rule(':root:not([data-blok-theme="light"]) ', OS_DARK, dark),
    rule(`${THEME_DARK} `, null, dark),
    '/* High contrast: data-blok-contrast="high", or no attribute and the OS asks for more contrast. */\n',
    rule(`:root${THEME_LIGHT}${CONTRAST_HIGH} `, null, hcLight),
    rule(`:root${THEME_LIGHT}${CONTRAST_AUTO} `, OS_MORE, hcLight),
    rule(`:root:not(${THEME_DARK})${CONTRAST_HIGH} `, OS_LIGHT, hcLight),
    rule(`:root:not(${THEME_DARK})${CONTRAST_AUTO} `, `${OS_LIGHT} and ${OS_MORE}`, hcLight),
    rule(`:root${THEME_DARK}${CONTRAST_HIGH} `, null, hcDark),
    rule(`:root${THEME_DARK}${CONTRAST_AUTO} `, OS_MORE, hcDark),
    rule(`:root:not(${THEME_LIGHT})${CONTRAST_HIGH} `, OS_DARK, hcDark),
    rule(`:root:not(${THEME_LIGHT})${CONTRAST_AUTO} `, `${OS_DARK} and ${OS_MORE}`, hcDark),
    '/* A subtree marked data-blok-theme-scope="dark" or "light" keeps that theme on any page. Last, so it wins on its own element. */\n',
    scoped(`:where(${LIGHT_SCOPE})`, null, light.filter((line) => !line.startsWith('--blok-hover-mult'))),
    scoped(`:where(:root${CONTRAST_HIGH} ${LIGHT_SCOPE})`, null, hcLight),
    scoped(`:where(:root${CONTRAST_AUTO} ${LIGHT_SCOPE})`, OS_MORE, hcLight),
    scoped(`:where(${DARK_SCOPE})`, null, dark),
    scoped(`:where(:root${CONTRAST_HIGH} ${DARK_SCOPE})`, null, hcDark),
    scoped(`:where(:root${CONTRAST_AUTO} ${DARK_SCOPE})`, OS_MORE, hcDark),
  ].filter((part) => part !== '').join('\n');
};

const sourceFiles = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);

  if (statSync(path).isDirectory()) return sourceFiles(path);

  return /\.(css|ts|tsx|mjs|js)$/.test(name) ? [path] : [];
});

/** Blok tokens in src/ declared as exactly `var(<name>)`, by the Notion token they follow. */
export const findMappedBlok = (files) => {
  const mapped = new Map();

  for (const file of files) {
    for (const match of readFileSync(file, 'utf8').matchAll(/(--blok-[\w-]+)\s*:\s*var\((--blok-[\w-]+)\)\s*;/g)) {
      const [, blok, target] = match;
      const list = mapped.get(target) ?? new Set();

      list.add(blok);
      mapped.set(target, list);
    }
  }

  return mapped;
};

/**
 * The manifest other tools read: every token with its values, the Blok tokens wired to it and its use text.
 * `tier` is always `blok`: dropped tokens are left out (scripts/notion-token-tiers.json).
 */
export const buildManifest = (colors, mapped, uses, tiers) => colors.map((color) => ({
  name: color.name,
  path: color.path,
  notion: color.notion,
  group: color.group,
  class: color.class,
  tier: tiers[color.name].tier,
  light: color.light,
  dark: color.dark,
  hcLight: color.hcLight,
  hcDark: color.hcDark,
  hcSource: color.hcSource,
  ...(color.override ? { override: color.override } : {}),
  mappedBlok: [...(mapped.get(color.name) ?? [])].filter((name) => name !== color.name).sort(),
  use: uses[color.name] ?? null,
}));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raw = JSON.parse(readFileSync(resolve(root, 'scripts/notion-colors.json'), 'utf8'));
  const overrides = JSON.parse(readFileSync(resolve(root, 'scripts/notion-color-overrides.json'), 'utf8'));
  const colors = applyOverrides(fillContrast(raw), overrides);
  const own = buildOwnTokens(JSON.parse(readFileSync(resolve(root, 'scripts/blok-own-color-tokens.json'), 'utf8')), raw);
  const usesPath = resolve(root, 'scripts/design-token-uses.json');
  const uses = existsSync(usesPath) ? JSON.parse(readFileSync(usesPath, 'utf8')) : {};
  const mapped = findMappedBlok(sourceFiles(resolve(root, 'src')).filter((file) => !file.endsWith('notion-colors.css')));
  // USER 2026-12-15: Blok carries only what it uses or may need; the rest is dropped.
  const tiers = JSON.parse(readFileSync(resolve(root, 'scripts/notion-token-tiers.json'), 'utf8'));
  const shipped = colors.filter((color) => tiers[color.name].tier === 'blok');
  const shown = colors.filter((color) => tiers[color.name].tier !== 'dropped');

  writeFileSync(resolve(root, 'src/styles/notion-colors.css'), buildCss([...shipped, ...own]));
  writeFileSync(resolve(root, 'scripts/design-tokens.json'), `${JSON.stringify(buildManifest(shown, mapped, uses, tiers), null, 1)}\n`);
  console.log(`wrote ${shipped.length} Notion + ${own.length} Blok-own tokens to CSS, ${shown.length} to the manifest`);
}
