import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOLTIP_MUTED_INK } from '../../../src/components/modules/toolbar/tooltip';
import { applyOverrides, buildCss, buildManifest, buildOwnTokens, fillContrast, findMappedBlok } from '../../../scripts/generate-notion-colors.mjs';
import { readMainCss } from './helpers/read-main-css';

/**
 * Notion's full color system: every token with Notion's light, dark and
 * high-contrast values (measured in Notion's live app), under Blok's plain names.
 */

interface NotionColor {
  name: string;
  path: string;
  light: string | null;
  dark: string;
  hcLight: string | null;
  hcDark: string | null;
}

interface FilledColor extends NotionColor {
  hcSource: 'notion' | 'derived';
}

const root = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');
const RAW: NotionColor[] = JSON.parse(read('scripts/notion-colors.json'));
const COLORS: FilledColor[] = applyOverrides(fillContrast(RAW), JSON.parse(read('scripts/notion-color-overrides.json')));
const OWN: FilledColor[] = buildOwnTokens(JSON.parse(read('scripts/blok-own-color-tokens.json')), RAW);
// USER 2026-12-15: Blok ships the tokens it uses or may need; the rest are dropped.
const TIERS: Record<string, { tier: 'blok' | 'dropped'; why: string }> = JSON.parse(read('scripts/notion-token-tiers.json'));
const SHIPPED = COLORS.filter(color => TIERS[color.name]?.tier === 'blok');
const SHEET = read('src/styles/notion-colors.css');

const declarations = (token: string, source: string): string[] =>
  [...source.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map(match => match[1].trim());

type Theme = 'light' | 'dark' | 'auto-os-light' | 'auto-os-dark';
type Contrast = 'high' | 'normal' | 'auto-more' | 'auto-none';

interface State { theme: Theme; contrast: Contrast }

const STATES: State[] = (['light', 'dark', 'auto-os-light', 'auto-os-dark'] as const).flatMap(theme =>
  (['high', 'normal', 'auto-more', 'auto-none'] as const).map(contrast => ({ theme, contrast })));

const isDark = ({ theme }: State): boolean => theme === 'dark' || theme === 'auto-os-dark';
const isHigh = ({ contrast }: State): boolean => contrast === 'high' || contrast === 'auto-more';

/** One media feature of the sheet, judged for a state. Unknown features fail the test. */
const mediaFeature = (feature: string, state: State): boolean => {
  const osDark = state.theme === 'auto-os-dark';
  const osMore = state.contrast === 'auto-more';

  switch (feature.trim()) {
    case '(prefers-color-scheme: dark)': return osDark;
    case '(prefers-color-scheme: light)': return !osDark;
    case '(prefers-contrast: more)': return osMore;
    default: throw new Error(`unknown media feature: ${feature}`);
  }
};

const mediaMatches = (node: postcss.Node, state: State): boolean => {
  const parent = node.parent;

  if (parent === undefined || parent.type === 'root') return true;
  if (parent.type !== 'atrule' || (parent as postcss.AtRule).name !== 'media') {
    throw new Error('unexpected wrapper');
  }

  return (parent as postcss.AtRule).params.split(' and ').every(feature => mediaFeature(feature, state))
    && mediaMatches(parent, state);
};

const SCOPES = [
  { name: 'editor', attribute: 'data-blok-interface' },
  { name: 'popover', attribute: 'data-blok-popover' },
  { name: 'top layer', attribute: 'data-blok-top-layer' },
];

/** What each token resolves to on a scope element, by the cascade (every rule is zero-specificity, so source order decides). */
const resolveAll = (css: string, state: State, attribute: string): Map<string, string> => {
  const html = document.documentElement;

  html.removeAttribute('data-blok-theme');
  html.removeAttribute('data-blok-contrast');
  if (state.theme === 'light' || state.theme === 'dark') html.setAttribute('data-blok-theme', state.theme);
  if (state.contrast === 'high' || state.contrast === 'normal') html.setAttribute('data-blok-contrast', state.contrast);

  const element = document.createElement('div');

  element.setAttribute(attribute, '');
  document.body.append(element);

  const values = new Map<string, string>();

  postcss.parse(css).walkRules((rule) => {
    if (!mediaMatches(rule, state)) return;
    if (!rule.selectors.some(selector => element.matches(selector))) return;
    rule.each((node) => {
      if (node.type === 'decl') values.set(node.prop, node.value);
    });
  });
  element.remove();

  return values;
};

const expected = (color: FilledColor, state: State): string | undefined => {
  if (isDark(state)) return isHigh(state) ? color.hcDark ?? color.dark : color.dark;

  return (isHigh(state) ? color.hcLight ?? color.light : color.light) ?? undefined;
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('which Notion tokens Blok ships', () => {
  it('gives every Notion token one tier', () => {
    expect(Object.keys(TIERS).sort()).toEqual(COLORS.map(color => color.name).sort());
    Object.values(TIERS).forEach(({ tier, why }) => {
      expect(['blok', 'dropped']).toContain(tier);
      expect(why.length).toBeGreaterThan(0);
    });
  });

  it('declares only the shipped tokens in CSS', () => {
    const declared = [...new Set([...SHEET.matchAll(/^\s*(--blok-[\w-]+):/gm)].map(([, name]) => name))].filter(name => !name.startsWith('--blok-hover-'));

    expect(declared.sort()).toEqual([...SHIPPED, ...OWN].map(color => color.name).sort());
    expect(SHIPPED).toHaveLength(423);
  });

  it('lists only the tokens Blok ships', () => {
    const manifest: Array<{ name: string; path: string; tier: string }> = JSON.parse(read('scripts/design-tokens.json'));
    const dropped = COLORS.filter(color => TIERS[color.name].tier === 'dropped');

    expect(dropped).toHaveLength(332);
    expect(manifest.every(token => token.tier === 'blok')).toBe(true);
    expect(manifest).toHaveLength(423);
  });

  it('ships every Notion token that Blok code reads', () => {
    const names = new Set(COLORS.map(color => color.name));
    const read_ = sourceFiles(resolve(root, 'src'))
      .filter(file => !file.endsWith('notion-colors.css'))
      .flatMap(file => [...readFileSync(file, 'utf8').matchAll(/var\((--blok-[\w-]+)/g)].map(([, name]) => name))
      .filter(name => names.has(name));
    const presets = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'].map(hue => `--blok-${hue}-line-overlay`);

    expect([...new Set([...read_, ...presets])].filter(name => TIERS[name].tier !== 'blok')).toEqual([]);
  });
});

describe('Notion color tokens', () => {
  it('lists every Notion token once', () => {
    const names = COLORS.map(color => color.name);

    expect(names.length).toBe(755);
    expect(new Set(names).size).toBe(names.length);
  });

  it('puts Notion app tokens in Other, with no group of their own', () => {
    // USER 2026-12-15: the "Notion app only" group is gone.
    const manifest: Array<{ group: string }> = JSON.parse(read('scripts/design-tokens.json'));

    expect(manifest.filter((token) => token.group === 'Notion app only')).toEqual([]);
    expect(manifest.filter((token) => token.group === 'Notion app only')).toHaveLength(0);
  });

  it('is loaded with the rest of the palette', () => {
    expect(read('src/styles/main.css')).toMatch(/@import '\.\/colors\.css';\s*@import '\.\/notion-colors\.css';/);
  });

  it('is the generator output', () => {
    expect(buildCss([...SHIPPED, ...OWN])).toBe(SHEET);
  });

  it('gives every token a high-contrast value: Notion\'s own, else derived by the contrast rule', () => {
    const missing = COLORS.filter(color => (color.light !== null && color.hcLight === null) || color.hcDark === null);

    expect(missing.map(color => color.name)).toEqual([]);
    expect(COLORS.filter(color => color.hcSource === 'notion')).toHaveLength(384);
    expect(COLORS.filter(color => color.hcSource === 'derived')).toHaveLength(371);
  });

  it('keeps Notion\'s own high-contrast values as they are', () => {
    const changed = COLORS.filter((color, index) => color.hcSource === 'notion'
      && (color.hcLight !== RAW[index].hcLight || color.hcDark !== RAW[index].hcDark));

    expect(changed).toEqual([]);
  });

  it('derives only from Notion\'s own pairs, so a derived value never feeds another', () => {
    expect(RAW.filter(color => color.hcLight === null && color.hcDark === null)).toHaveLength(371);
  });

  it('wraps every selector in :where(), so a host rule always wins', () => {
    postcss.parse(SHEET).walkRules((rule) => {
      rule.selectors.forEach(selector => expect(selector).toMatch(/^:where\(.*\)$/));
    });
  });

  it('declares its tokens in no other sheet, so its contrast blocks come last', () => {
    const others = readMainCss().replace(read('src/styles/notion-colors.css'), '');

    SHIPPED.forEach(color => expect(declarations(color.name, others), color.name).toEqual([]));
  }, 30_000); // reads every stylesheet, lazy chunks included

  it('emits a contrast value only where it differs from the normal one', () => {
    const hcLight = SHIPPED.filter(color => color.hcLight !== null && color.hcLight !== color.light).length;
    const hcDark = SHIPPED.filter(color => color.hcDark !== null && color.hcDark !== color.dark).length;

    // 3 theme blocks, 4 high contrast pairs, then the light and dark scopes: normal and 2 high contrast each.
    expect(declarations('--blok-text', SHEET)).toHaveLength(3 + 4 * 2 + 6);
    expect(hcLight).toBeGreaterThan(0);
    expect(hcDark).toBeGreaterThan(0);
  });

  describe.each(SCOPES)('in the $name scope', ({ attribute }) => {
    it.each(STATES)('resolves every token for theme $theme, contrast $contrast', (state) => {
      const values = resolveAll(SHEET, state, attribute);
      const wrong = SHIPPED
        .filter(color => values.get(color.name) !== expected(color, state))
        .map(color => `${color.name}: ${values.get(color.name)} != ${expected(color, state)}`);

      expect(wrong).toEqual([]);
    });
  });

  it.each(STATES)('sets the hover helpers for theme $theme, contrast $contrast', (state) => {
    const values = resolveAll(SHEET, state, 'data-blok-interface');

    expect(values.get('--blok-hover-dir')).toBe(isDark(state) ? '1' : '-1');
    expect(values.get('--blok-hover-mult')).toBe(isHigh(state) ? '3' : '1');
  });

  it('keeps a light-only contrast value out of dark', () => {
    const color = SHIPPED.find(entry => entry.hcLight !== null && entry.hcLight !== entry.light && (entry.hcDark === null || entry.hcDark === entry.dark));

    expect(color).toBeDefined();
    if (color === undefined) return;

    expect(resolveAll(SHEET, { theme: 'auto-os-dark', contrast: 'auto-more' }, 'data-blok-interface').get(color.name)).toBe(color.dark);
    expect(resolveAll(SHEET, { theme: 'dark', contrast: 'high' }, 'data-blok-interface').get(color.name)).toBe(color.dark);
  });

  it('keeps a top layer inside the editor on the editor scope only', () => {
    document.body.innerHTML = '<div data-blok-interface><div data-blok-top-layer></div></div>';
    const nested = document.querySelector('[data-blok-top-layer]');

    expect(nested?.matches(':where([data-blok-top-layer]:not([data-blok-interface] *))')).toBe(false);
    document.body.innerHTML = '';
  });

  it('names Notion gray.text.primary apart from the shipped --blok-gray-text', () => {
    expect(COLORS.find(color => color.path === 'gray.text.primary')?.name).toBe('--blok-gray-text-main');
    expect(declarations('--blok-gray-text', read('src/styles/colors.css'))[0]).toBe('#6b6a65');
  });
});

const sourceFiles = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);

  if (statSync(path).isDirectory()) return sourceFiles(path);

  return /\.(css|ts|tsx|mjs|js)$/.test(name) && !name.endsWith('notion-colors.css') ? [path] : [];
});

describe('design token manifest', () => {
  const manifest: Array<Record<string, unknown>> = JSON.parse(read('scripts/design-tokens.json'));

  it('lists every token with the contract fields', () => {
    expect(manifest).toHaveLength(423);
    manifest.forEach(entry => expect(Object.keys(entry).filter(key => key !== 'override')).toEqual(['name', 'path', 'notion', 'group', 'class', 'tier', 'light', 'dark', 'hcLight', 'hcDark', 'hcSource', 'mappedBlok', 'use']));
  });

  it('is the generator output, with the Blok tokens that follow each one', () => {
    const usesPath = resolve(root, 'scripts/design-token-uses.json');
    const uses: Record<string, string> = existsSync(usesPath) ? JSON.parse(read('scripts/design-token-uses.json')) : {};

    expect(manifest).toEqual(buildManifest(COLORS.filter(color => TIERS[color.name].tier !== 'dropped'), findMappedBlok(sourceFiles(resolve(root, 'src'))), uses, TIERS));
  });
});

describe('Blok parts that paint the same element as Notion', () => {
  const colors = read('src/styles/colors.css');

  it.each([
    ['--blok-table-heading-bg', '--blok-table-header-row-column-fill'],
    ['--blok-tooltip-font', '--blok-text-on-accent'],
  ])('%s follows %s in every theme', (token, notion) => {
    expect(declarations(token, colors)).toEqual([`var(${notion})`]);
  });

  it('keeps destructive text and white button text at AA contrast, darker than Notion', () => {
    // Notion's red accent (#e56458) is 3.3:1 on white and its inverse ink #f0efed is 3.4:1 on blue.
    expect(declarations('--blok-item-destructive-text', colors)).toEqual(['#c93636', '#fb5d5d', '#fb5d5d']);
    expect(declarations('--blok-image-embed-submit-fg', colors)).toEqual(['#fff']);
    expect(declarations('--blok-find-primary-text', colors)).toEqual(['#ffffff']);
  });

  it('paints the tooltip hint with the inverse secondary text', () => {
    expect(TOOLTIP_MUTED_INK).toBe('var(--blok-text-on-accent-soft)');
  });

  it('defaults the empty-block placeholder to the translucent disabled text', () => {
    expect(colors).toContain('--color-block-placeholder: var(--blok-placeholder-color, var(--blok-text-off-overlay));');
  });

  it('defaults the page title placeholder to its Notion color', () => {
    expect(read('src/styles/page-title.css')).toContain('color: var(--blok-placeholder-color, var(--blok-page-title-placeholder-text-color));');
  });

  it.each(['brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'])('the %s tag text follows Notion', (hue) => {
    expect(new Set(declarations(`--blok-database-option-${hue}-text`, read('src/styles/database.css')))).toEqual(new Set([`var(--blok-${hue}-text)`]));
  });

  it.each(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'red'])('the %s tag fill follows Notion', (hue) => {
    expect(new Set(declarations(`--blok-database-option-${hue}-bg`, read('src/styles/database.css')))).toEqual(new Set([`var(--blok-${hue}-fill-strong-overlay)`]));
  });
});

describe('Blok tokens kept off Notion tokens by user decisions', () => {
  const blok = `${read('src/styles/colors.css')}\n${read('src/styles/database.css')}`;
  const NAMES = new Set(COLORS.map(color => color.name));
  const followsNotion = (token: string): boolean =>
    declarations(token, blok).some(value => NAMES.has(value.match(/^var\((--blok-[\w-]+)\)$/)?.[1] ?? ''));

  it.each([
    '--blok-toggle-on-bg',
    '--blok-focus-ring',
    '--blok-find-icon',
    '--blok-toolbar-icon',
    '--blok-toolbar-hover-bg',
    '--blok-gray-text',
    '--blok-text-secondary',
    '--blok-item-hover-bg',
    '--blok-icon-active-bg',
    '--blok-popover-icon-active-bg',
    ...['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'].flatMap(hue => [`--blok-color-${hue}-text`, `--blok-color-${hue}-bg`, `--blok-color-${hue}-text-on-fill`, `--blok-callout-${hue}-bg`]),
  ])('%s keeps its own value', (token) => {
    expect(declarations(token, blok).length, token).toBeGreaterThan(0);
    expect(followsNotion(token)).toBe(false);
  });

  it('never points an icon token at a see-through Notion color', () => {
    const translucent = (value: string | null): boolean => value !== null && /^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(value) && !/f{1,2}$/i.test(value.slice(value.length === 5 ? 4 : 7));
    const byName = new Map(COLORS.map(color => [color.name, color]));
    const wrong = [...blok.matchAll(/(--blok-[\w-]*(?:icon|glyph|chevron|arrow)[\w-]*):\s*var\((--blok-[\w-]+)\);/g)]
      .filter(([, , target]) => {
        const color = byName.get(target);

        return color !== undefined && [color.light, color.dark, color.hcLight, color.hcDark].some(translucent);
      })
      .map(([, token, target]) => `${token} -> ${target}`);

    expect(wrong).toEqual([]);
  });
});
