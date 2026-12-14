/**
 * Resolves `var(--blok-...)` color tokens through src/styles/notion-colors.css,
 * so style tests can keep asserting the measured color, not the reference.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type NotionTheme = 'light' | 'system-dark' | 'dark';

/** Order of the theme blocks in database.css and notion-colors.css. */
export const THEMES: readonly NotionTheme[] = ['light', 'system-dark', 'dark'];

const source = readFileSync(resolve(__dirname, '../../../../src/styles/notion-colors.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const declarationsOf = (css: string): Map<string, string> =>
  new Map([...css.matchAll(/(--blok-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const darkMedia = source.indexOf('@media (prefers-color-scheme: dark)');
const forcedDark = source.indexOf(':where([data-blok-theme="dark"]');
const contrast = source.indexOf(':where(:root[data-blok-theme="light"][data-blok-contrast="high"]');

if (darkMedia < 0 || forcedDark < darkMedia || contrast < forcedDark) {
  throw new Error('notion-colors.css: theme blocks not found in the expected order');
}

const tokens: Record<NotionTheme, Map<string, string>> = {
  light: declarationsOf(source.slice(0, darkMedia)),
  'system-dark': declarationsOf(source.slice(darkMedia, forcedDark)),
  dark: declarationsOf(source.slice(forcedDark, contrast)),
};

const format = (r: number, g: number, b: number, a: number): string => {
  const alpha = Number(a.toFixed(3));

  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** A color as `rgb(r, g, b)` or `rgba(r, g, b, a)` with alpha rounded to 3 decimals. */
export const normalizeColor = (value: string): string => {
  const hex = value.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);

  if (hex !== null) {
    const digits = hex[1].length <= 4 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    const [r, g, b, a = 255] = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16));

    return format(r, g, b, a / 255);
  }

  const rgb = value.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/);

  if (rgb !== null) {
    return format(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4]));
  }

  throw new Error(`Not a color: ${value}`);
};

/** A color value, with a `var(--blok-...)` looked up in the theme's notion-colors.css block. */
export const resolveColor = (value: string, theme: NotionTheme): string => {
  const reference = value.match(/^var\((--blok-[\w-]+)\)$/);

  if (reference === null) return normalizeColor(value);

  const resolved = tokens[theme].get(reference[1]);

  if (resolved === undefined) {
    throw new Error(`${reference[1]} is not in the ${theme} block of notion-colors.css`);
  }

  return normalizeColor(resolved);
};

/** A token's light, system dark and forced dark values, each resolved in its own theme. */
export const resolveThemed = (values: string[]): string[] => {
  if (values.length !== THEMES.length) {
    throw new Error(`Expected ${THEMES.length} values (light, system dark, dark), got ${values.length}`);
  }

  return values.map((value, index) => resolveColor(value, THEMES[index]));
};
