import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, it, expect } from 'vitest';
import { readMainCss } from './helpers/read-main-css';

/**
 * Regression: the image alt-text popover must follow the page theme.
 *
 * Root cause of the bug it guards: alt-popover.css painted its surface with
 * `--blok-surface-strong` / `--blok-surface-muted` / `--blok-alt-popover-shadow`,
 * tokens that were declared ONCE — inside the light-theme palette block — but
 * with hardcoded DARK values (#1e1e1e). No theme ever re-declared them, so the
 * popover rendered dark in light theme.
 *
 * These tests prove the popover's surface tokens are (a) theme-aware
 * (different value in light vs dark palette) and (b) actually light in light
 * theme.
 */

const css = readMainCss();

function findMatchingBrace(source: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') depth--;
    if (depth === 0 && source[i] === '}') return i;
  }
  return -1;
}

/** Map of `--token` → value for every custom property declared in `body`. */
function tokenMap(body: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /(--[a-z][\w-]*)\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) map.set(m[1], m[2].trim());
  return map;
}

/** Var name referenced by the FIRST `var(--x)` inside `declaration`. */
function varName(declaration: string): string {
  const m = /var\(\s*(--[a-z][\w-]*)/.exec(declaration);
  if (!m) throw new Error(`no var() in: ${declaration}`);
  return m[1];
}

/** Declarations of the `.blok-image-alt-popover` surface rule. */
function altSurfaceRule(): string {
  // Rule selector groups the bare class and the popover-attr variant.
  const idx = css.indexOf('.blok-image-alt-popover,');
  if (idx === -1) throw new Error('alt popover surface rule missing');
  const open = css.indexOf('{', idx);
  return css.slice(open + 1, findMatchingBrace(css, open));
}

/** The alt text field takes its look from the shared `[data-blok-field]` rule. */
function altInputRule(): string {
  // Line start, so a compound selector ending in [data-blok-field] does not match.
  const idx = css.search(/^\[data-blok-field\] \{/m);
  if (idx === -1) throw new Error('shared field rule missing');
  const open = css.indexOf('{', idx);
  return css.slice(open + 1, findMatchingBrace(css, open));
}

const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const notionLight = tokenMap(notion.slice(0, notion.indexOf('@media (prefers-color-scheme: dark)')));
const notionDark = tokenMap(notion.slice(
  notion.indexOf('@media (prefers-color-scheme: dark)'),
  notion.indexOf(':where([data-blok-theme="dark"]'),
));

// Every color token lives in notion-colors.css: the first block is light, the next the system dark one.
const light = notionLight;
const dark = notionDark;

function declLine(body: string, prop: string): string {
  const m = new RegExp(`\\b${prop}\\s*:[^;]+;`).exec(body);
  if (!m) throw new Error(`no ${prop} in rule`);
  return m[0];
}

/** Rough luminance of a hex color (#rgb/#rrggbb). */
function hexLuminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

describe('image alt popover theming', () => {
  it('paints its surface with a theme-aware token (light ≠ dark)', () => {
    const bgVar = varName(declLine(altSurfaceRule(), 'background'));
    const lightVal = light.get(bgVar);
    const darkVal = dark.get(bgVar) ?? lightVal; // missing in dark → inherits light
    expect(lightVal).toBeDefined();
    expect(lightVal).not.toBe(darkVal);
  });

  it('uses a light surface color in light theme', () => {
    const bgVar = varName(declLine(altSurfaceRule(), 'background'));
    const lightVal = light.get(bgVar);
    if (!lightVal || !lightVal.startsWith('#')) throw new Error(`expected hex, got ${lightVal}`);
    expect(hexLuminance(lightVal)).toBeGreaterThan(0.5);
  });

  it('paints its input field with a theme-aware token (light ≠ dark)', () => {
    const bgVar = varName(declLine(altInputRule(), 'background-color'));
    const lightVal = light.get(bgVar);
    const darkVal = dark.get(bgVar) ?? lightVal;
    expect(lightVal).toBeDefined();
    expect(lightVal).not.toBe(darkVal);
  });

  it('uses a theme-aware drop shadow (light ≠ dark)', () => {
    const shadowVar = varName(declLine(altSurfaceRule(), 'box-shadow'));
    const lightVal = light.get(shadowVar);
    const darkVal = dark.get(shadowVar) ?? lightVal;
    expect(lightVal).toBeDefined();
    expect(lightVal).not.toBe(darkVal);
  });
});

/** Declarations of the base `[data-blok-tool="image"] .blok-image-toolbar` rule: the bar is the card. */
function imageToolbarRule(): string {
  const idx = css.indexOf('[data-blok-tool="image"] .blok-image-toolbar {');
  if (idx === -1) throw new Error('image toolbar rule missing');
  const open = css.indexOf('{', idx);
  return css.slice(open + 1, findMatchingBrace(css, open));
}

describe('image overlay toolbar theming', () => {
  it('paints its surface with a theme-aware token (light ≠ dark)', () => {
    const bgVar = varName(declLine(imageToolbarRule(), 'background'));
    const lightVal = light.get(bgVar);
    const darkVal = dark.get(bgVar) ?? lightVal;
    expect(lightVal).toBeDefined();
    expect(lightVal).not.toBe(darkVal);
  });

  it('uses a light surface color in light theme', () => {
    const bgVar = varName(declLine(imageToolbarRule(), 'background'));
    const lightVal = light.get(bgVar);
    if (!lightVal || !lightVal.startsWith('#')) throw new Error(`expected hex, got ${lightVal}`);
    expect(hexLuminance(lightVal)).toBeGreaterThan(0.5);
  });
});

describe('image overlay toolbar shadow', () => {
  const layers = (shadow: string | undefined): Array<{ blur: number; alpha: number }> =>
    (shadow ?? '').split(/,(?![^(]*\))/).map((layer) => {
      const blur = Number(/^\s*-?\d+(?:px)?\s+-?\d+(?:px)?\s+(\d+)px/.exec(layer)?.[1] ?? Number.NaN);
      const hex = /#[0-9a-f]{6}([0-9a-f]{2})\b/i.exec(layer)?.[1];
      const alpha = hex === undefined ? Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(layer)?.[1] ?? Number.NaN) : parseInt(hex, 16) / 255;

      return { blur, alpha };
    });

  it.each([
    ['light', light, 0.12],
    ['dark', dark, 0.4],
  ])('stays soft in %s theme, so it does not spill onto the next island', (_name, tokens, maxAlpha) => {
    const shadow = layers(tokens.get(varName(declLine(imageToolbarRule(), 'box-shadow').replace(/var\(--blok-line-soft-overlay\)/, ''))));

    expect(shadow.length).toBeGreaterThan(0);
    shadow.forEach(({ blur, alpha }) => {
      expect(blur).toBeLessThanOrEqual(16);
      expect(alpha).toBeLessThanOrEqual(maxAlpha);
    });
  });
});
