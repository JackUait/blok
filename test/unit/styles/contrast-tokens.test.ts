import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildContrastSheet, contrastData, contrastFor, isIconToken, readPalette } from '../../../scripts/generate-contrast-tokens.mjs';
import { parseColor } from '../../../scripts/lib/contrast-rule.mjs';

/**
 * Blok's own palette tokens (colors.css, database.css) get a high-contrast
 * value in light and dark from the contrast rule, in generated sheets that load
 * right after the palette they override.
 */

const root = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

const SHEETS = [
  { source: 'src/styles/colors.css', output: 'src/styles/colors-contrast.css' },
  { source: 'src/styles/database.css', output: 'src/styles/database-contrast.css' },
];

/** What a token's value is, for the law. */
const kindOf = (value: string): 'color' | 'follows' | 'none' => {
  if (/var\(/.test(value)) return 'follows';
  if (/#[0-9a-f]{3,8}\b|\brgba?\(|\b(?:black|white)\b/i.test(value)) return 'color';

  return 'none';
};

/**
 * Values that hold no color, so high contrast has nothing to change. Every
 * palette value that is not a color or a var() must match one of these.
 */
const NON_COLORS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /^-?[\d.]+(?:px|rem|em|%|ms|s)?$/, reason: 'a length, a number or a time' },
  { pattern: /^calc\(/, reason: 'a computed length' },
  { pattern: /^(?:transparent|currentColor|none|initial|inherit)$/, reason: 'a keyword with no color of its own' },
  { pattern: /^Highlight$/, reason: 'a system color the browser already adapts' },
  { pattern: /^cubic-bezier\(|^ease/, reason: 'an easing curve' },
];

describe.each(SHEETS)('$output', ({ source, output }) => {
  const palette = readPalette(read(source));
  const sheet = read(output);
  const declared = (prefix: string): Map<string, string> => {
    const values = new Map<string, string>();

    postcss.parse(sheet).walkRules((rule) => {
      if (!rule.selectors.every(selector => selector.startsWith(`:where(${prefix}`))) return;
      rule.each((node) => {
        if (node.type === 'decl') values.set(node.prop, node.value);
      });
    });

    return values;
  };
  const hcLight = declared(':root[data-blok-theme="light"][data-blok-contrast="high"]');
  const hcOsDark = declared(':root:not([data-blok-theme="light"])[data-blok-contrast="high"]');
  const hcAttrDark = declared(':root[data-blok-theme="dark"][data-blok-contrast="high"]');

  it('is the generator output', () => {
    expect(buildContrastSheet(read(source), source)).toBe(sheet);
  });

  it('gives every palette color a high-contrast value in light and dark', () => {
    const missing: string[] = [];
    const check = (values: Map<string, string>, contrast: Map<string, string>, label: string): void => {
      for (const [name, value] of values) {
        if (kindOf(value) === 'color' && !contrast.has(name)) missing.push(`${label} ${name}`);
      }
    };

    check(palette.light, hcLight, 'light');
    check(new Map([...palette.light, ...palette.osDark]), hcOsDark, 'os dark');
    check(new Map([...palette.light, ...palette.attrDark]), hcAttrDark, 'dark');

    expect(missing).toEqual([]);
  });

  it('exempts only values that hold no color', () => {
    const values = [...palette.light.values(), ...palette.osDark.values(), ...palette.attrDark.values()];
    const unexplained = values.filter(value => kindOf(value) === 'none' && !NON_COLORS.some(({ pattern }) => pattern.test(value)));

    expect(unexplained).toEqual([]);
  });

  it('keeps every high-contrast icon solid', () => {
    const translucent = [...hcLight, ...hcOsDark, ...hcAttrDark]
      .filter(([name]) => isIconToken(name))
      .filter(([, value]) => (parseColor(value)?.[3] ?? 1) < 1);

    expect(translucent).toEqual([]);
  });

  it('wraps every selector in :where(), so a host rule always wins', () => {
    postcss.parse(sheet).walkRules((rule) => {
      rule.selectors.forEach(selector => expect(selector).toMatch(/^:where\(.*\)$/));
    });
  });
});

describe('contrastFor', () => {
  it('writes a value in the syntax of its source', () => {
    expect(contrastFor('--blok-selection-inactive', 'rgba(55, 53, 47, 0.16)', 'light')).toMatch(/^rgba\(\d+, \d+, \d+, [\d.]+\)$/);
    expect(contrastFor('--blok-gray-text', '#6b6a65', 'light')).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastFor('--blok-image-handle-shadow', '0 0 0 1px rgba(0, 0, 0, 0.15)', 'light')).toMatch(/^0 0 0 1px rgba?\([\d, .]+\)$/);
  });
});

describe('icon tokens', () => {
  it('are the ink of an icon, not the plate or line around it', () => {
    expect(isIconToken('--blok-database-card-actions-icon')).toBe(true);
    expect(isIconToken('--blok-video-menu-icon')).toBe(true);
    expect(isIconToken('--blok-icon-active-bg')).toBe(false);
    expect(isIconToken('--blok-popover-border-icon')).toBe(false);
  });
});

describe('standing decisions hold in high contrast', () => {
  const sheet = read('src/styles/colors-contrast.css');
  const values = (token: string): number[][] => [...sheet.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))]
    .flatMap(([, value]) => {
      const rgba = parseColor(value.trim());

      // The native selection opt-out's Highlight is no color to judge.
      return rgba === null ? [] : [rgba.slice(0, 3).map(channel => Math.round(channel * 255))];
    });

  it('keeps the block controls a neutral gray', () => {
    const controls = values('--blok-block-control');

    expect(controls.length).toBeGreaterThan(0);
    controls.forEach(rgb => expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThanOrEqual(12));
  });

  it.each([['--blok-selection', 'rgba(35, 131, 226, 0.21)'], ['--blok-selection-inline', 'rgba(35, 131, 226, 0.42)']])('gives %s one see-through blue in both themes', (token, expected) => {
    // Selection is one color in both themes (CLAUDE.md); high contrast raises its alpha by 1.5.
    const declared = [...sheet.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map(([, value]) => value.trim()).filter((value) => value !== 'Highlight');

    expect(declared.length).toBeGreaterThan(0);
    expect(new Set(declared)).toEqual(new Set([expected]));
  });

  it.each(['--blok-selection', '--blok-selection-inline', '--blok-focus-ring'])('keeps %s blue', (token) => {
    const blues = values(token);

    expect(blues.length).toBeGreaterThan(0);
    blues.forEach(([r, g, b]) => {
      expect(b).toBeGreaterThan(r + 60);
      expect(b).toBeGreaterThan(g);
    });
  });
});

describe('loading order', () => {
  it('loads the eager contrast sheet right after the palette', () => {
    expect(read('src/styles/main.css')).toMatch(/@import '\.\/colors\.css';\s*@import '\.\/notion-colors\.css';\s*@import '\.\/colors-contrast\.css';/);
  });

  it('loads the database contrast sheet right after the database sheet, in its lazy chunk', () => {
    expect(read('src/styles/lazy/database.css')).toMatch(/@import '\.\.\/database\.css';\s*@import '\.\.\/database-contrast\.css';/);
  });
});

/** One page state: the theme and contrast attributes on <html>, and what the OS asks for. */
interface State {
  theme: 'light' | 'dark' | null;
  contrast: 'high' | 'normal' | null;
  osDark: boolean;
  osMore: boolean;
}

const STATES: State[] = (['light', 'dark', null] as const).flatMap(theme =>
  (['high', 'normal', null] as const).flatMap(contrast =>
    [false, true].flatMap(osDark => [false, true].map(osMore => ({ theme, contrast, osDark, osMore })))));

const isDark = (state: State): boolean => state.theme === 'dark' || (state.theme === null && state.osDark);
const isHigh = (state: State): boolean => state.contrast === 'high' || (state.contrast === null && state.osMore);
const label = (state: State): string => `theme ${state.theme ?? 'auto'}, contrast ${state.contrast ?? 'auto'}, OS ${state.osDark ? 'dark' : 'light'}${state.osMore ? ' + more' : ''}`;

const mediaMatches = (node: postcss.Node, state: State): boolean | null => {
  const parent = node.parent;

  if (parent === undefined || parent.type === 'root') return true;
  if (parent.type !== 'atrule' || (parent as postcss.AtRule).name !== 'media') return null;

  const verdicts = (parent as postcss.AtRule).params.split(' and ').map((feature) => {
    switch (feature.trim()) {
      case '(prefers-color-scheme: dark)': return state.osDark;
      case '(prefers-color-scheme: light)': return !state.osDark;
      case '(prefers-contrast: more)': return state.osMore;
      default: return null;
    }
  });

  if (verdicts.includes(null)) return null;

  return verdicts.every(Boolean) && mediaMatches(parent, state) === true;
};

/** What every custom property resolves to on an element: all rules are zero-specificity palette rules, so source order decides. */
const resolveAll = (css: string, state: State, attributes: string[]): Map<string, string> => {
  const html = document.documentElement;

  html.removeAttribute('data-blok-theme');
  html.removeAttribute('data-blok-contrast');
  if (state.theme !== null) html.setAttribute('data-blok-theme', state.theme);
  if (state.contrast !== null) html.setAttribute('data-blok-contrast', state.contrast);

  const element = document.createElement('div');

  attributes.forEach(attribute => element.setAttribute(attribute, ''));
  document.body.append(element);

  const values = new Map<string, string>();

  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.every(selector => selector.startsWith(':where('))) return;
    if (mediaMatches(rule, state) !== true) return;
    if (!rule.selectors.some(selector => element.matches(selector))) return;
    rule.each((node) => {
      if (node.type === 'decl' && node.prop.startsWith('--')) values.set(node.prop, node.value);
    });
  });
  element.remove();

  return values;
};

const palettePart = (path: string): string => {
  const kept = postcss.root();

  postcss.parse(read(path)).each((node) => {
    if (node.type === 'rule' || (node.type === 'atrule' && node.name === 'media')) kept.append(node.clone());
  });

  return kept.toString();
};

const COLORS = palettePart('src/styles/colors.css');
const NOTION = read('src/styles/notion-colors.css');
const COLORS_HC = read('src/styles/colors-contrast.css');
const DATABASE = palettePart('src/styles/database.css');
const DATABASE_HC = read('src/styles/database-contrast.css');

const SCOPES = [['data-blok-interface'], ['data-blok-popover'], ['data-blok-top-layer']];

describe.each([
  { name: 'before the database sheet loads', normal: [COLORS, NOTION].join('\n'), contrast: [COLORS, NOTION, COLORS_HC].join('\n'), tokens: readPalette(read('src/styles/colors.css')) },
  { name: 'with the database sheet', normal: [COLORS, NOTION, DATABASE].join('\n'), contrast: [COLORS, NOTION, COLORS_HC, DATABASE, DATABASE_HC].join('\n'), tokens: readPalette(`${read('src/styles/colors.css')}\n${read('src/styles/database.css')}`) },
])('the cascade $name', ({ normal, contrast, tokens }) => {
  const names = [...new Set([...tokens.light.keys(), ...tokens.osDark.keys(), ...tokens.attrDark.keys()])];

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  describe.each(SCOPES)('on [%s]', (attribute) => {
    it.each(STATES.map(state => [label(state), state] as const))('resolves %s', (_label, state) => {
      const before = resolveAll(normal, state, [attribute]);
      const after = resolveAll(contrast, state, [attribute]);
      const theme = isDark(state) ? 'dark' : 'light';
      const wrong = names.filter((name) => {
        const value = before.get(name);
        const want = value !== undefined && isHigh(state) && kindOf(value) === 'color' ? contrastFor(name, value, theme) : value;

        return after.get(name) !== want;
      }).map(name => `${name}: ${after.get(name)} (normal ${before.get(name)})`);

      expect(wrong).toEqual([]);
    });
  });

  it('keeps the light high-contrast value out of dark', () => {
    // Selection is one color in both themes on purpose, so it cannot show a leak.
    const name = names.find(token => kindOf(tokens.light.get(token) ?? '') === 'color' && tokens.attrDark.has(token) && !token.startsWith('--blok-selection'));

    expect(name).toBeDefined();
    if (name === undefined) return;

    const darkHigh = resolveAll(contrast, { theme: 'dark', contrast: 'high', osDark: false, osMore: false }, ['data-blok-interface']).get(name);
    const lightHigh = resolveAll(contrast, { theme: 'light', contrast: 'high', osDark: true, osMore: false }, ['data-blok-interface']).get(name);

    expect(darkHigh).not.toBe(lightHigh);
  });
});

describe('the native selection opt-out', () => {
  it('still shows the system highlight in high contrast', () => {
    const css = [COLORS, NOTION, COLORS_HC].join('\n');
    const values = resolveAll(css, { theme: 'light', contrast: 'high', osDark: false, osMore: false }, ['data-blok-interface', 'data-blok-native-selection']);

    expect(values.get('--blok-selection-inline')).toBe('Highlight');
  });
});

describe('the palette contrast data for the playground', () => {
  const data: Array<{ name: string; path: string; light: string | null; dark: string | null; hcLight: string | null; hcDark: string | null }> = JSON.parse(read('scripts/contrast-palette.json'));

  it('is the generator output', () => {
    expect(data).toEqual(contrastData());
  });

  it('lists every palette color token once per sheet, with both high-contrast values', () => {
    const colors = data.filter((entry) => entry.path === 'colors.css');

    expect(colors.length).toBeGreaterThan(200);
    expect(new Set(colors.map((entry) => entry.name)).size).toBe(colors.length);
    expect(data.find((entry) => entry.name === '--blok-selection')).toMatchObject({ hcLight: 'rgba(35, 131, 226, 0.21)', hcDark: 'rgba(35, 131, 226, 0.21)' });
  });
});
