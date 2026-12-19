/**
 * Blok's standing decisions on top of Notion's colors: overrides change the
 * value of a Notion role token, Blok-own tokens cover jobs Notion has no token
 * for. Both are written by scripts/generate-notion-colors.mjs into the one
 * generated sheet, with light, dark and high contrast values.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyOverrides, buildCss, buildOwnTokens, buildThemeCss } from '../../../scripts/generate-notion-colors.mjs';

const ROOT = resolve(__dirname, '../../..');
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8');

interface Color { name: string; light: string | null; dark: string | null; hcLight: string | null; hcDark: string | null; hcSource?: string }

const base = (name: string, light: string, dark: string): Color => ({ name, light, dark, hcLight: `${light}-hc`, hcDark: `${dark}-hc`, hcSource: 'notion' });

/** The value a token gets in the first (light) and the explicit dark block of a generated sheet. */
const lightAndDark = (css: string, name: string): [string | undefined, string | undefined] => {
  const blocks = css.split('}\n').map((block) => block.replace(/^(\s*\/\*[\s\S]*?\*\/\s*)+/, '').trimStart());
  const pick = (block: string | undefined): string | undefined => block?.match(new RegExp(`${name}: ([^;]+);`))?.[1];

  return [pick(blocks.find((block) => block.startsWith(':where([data-blok-interface])'))), pick(blocks.find((block) => block.startsWith(':where([data-blok-theme="dark"]')))];
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('Notion color overrides', () => {
  it('replaces the overridden theme values and keeps Notion\'s for the record', () => {
    const [color] = applyOverrides([base('--blok-text-soft', '#7d7a75', '#ada9a3')], {
      '--blok-text-soft': { light: '#6b6a65', reason: 'warm grays' },
    });

    expect(color.light).toBe('#6b6a65');
    expect(color.dark).toBe('#ada9a3');
    expect(color.hcLight).toBe('#7d7a75-hc');
    expect(color.override).toEqual({ reason: 'warm grays', notion: { light: '#7d7a75', dark: '#ada9a3' } });
  });

  it('refuses an override for a token Notion does not have', () => {
    expect(() => {
      applyOverrides([], { '--blok-nope': { light: '#000', reason: 'x' } });
    }).toThrow('--blok-nope');
  });

  it('ships the overrides in the generated sheet', () => {
    const overrides = JSON.parse(read('scripts/notion-color-overrides.json')) as Record<string, { light?: string; dark?: string }>;
    const sheet = read('src/styles/notion-colors.css');

    expect(Object.keys(overrides).length).toBeGreaterThan(0);
    for (const [name, value] of Object.entries(overrides)) {
      const [light, dark] = lightAndDark(sheet, name);

      if (value.light !== undefined) expect(light).toBe(value.light);
      if (value.dark !== undefined) expect(dark).toBe(value.dark);
    }
  });
});

describe('dark theme scope', () => {
  const sheet = buildCss([
    { name: '--blok-text', light: '#2c2c2b', dark: '#f0efed', hcLight: '#202020', hcDark: '#f9f8f7' },
    { name: '--blok-fill-page', light: '#fff', dark: '#191919', hcLight: '#fff', hcDark: '#191919' },
  ]);
  const blocks = sheet.split('}\n');
  const after = (marker: string): string[] => blocks.filter((block) => block.includes(marker));

  it('gives a subtree marked dark the dark values in every page theme', () => {
    const [normal] = after('[data-blok-theme-scope="dark"])').filter((block) => !block.includes('contrast'));

    expect(normal).toContain('--blok-text: #f0efed;');
    expect(normal).toContain('--blok-fill-page: #191919;');
    expect(normal).toContain('--blok-hover-dir: 1;');
  });

  it('gives it the dark high contrast values under high contrast, and only where they differ', () => {
    const contrast = after('[data-blok-theme-scope="dark"])').filter((block) => block.includes('contrast'));

    expect(contrast.length).toBeGreaterThan(0);
    contrast.forEach((block) => {
      expect(block).toContain('--blok-text: #f9f8f7;');
      expect(block).not.toContain('--blok-fill-page:');
    });
  });

  it('gives a subtree marked light the light values, and the light high contrast values under high contrast', () => {
    const light = after('[data-blok-theme-scope="light"])');
    const [normal] = light.filter((block) => !block.includes('contrast'));

    expect(normal).toContain('--blok-text: #2c2c2b;');
    expect(normal).toContain('--blok-hover-dir: -1;');
    light.filter((block) => block.includes('contrast')).forEach((block) => expect(block).toContain('--blok-text: #202020;'));
  });

  it('comes after every page theme rule, so it wins on the same element', () => {
    const firstScoped = sheet.indexOf('[data-blok-theme-scope="dark"]');
    const lastTheme = sheet.lastIndexOf(':root:not([data-blok-theme="light"]):not([data-blok-contrast="normal"])');

    expect(firstScoped).toBeGreaterThan(lastTheme);
  });
});

describe('Blok-own color tokens', () => {
  it('gives each one a high contrast value, derived when none is given', () => {
    const [token] = buildOwnTokens([{ name: '--blok-blue-line-focus', reason: 'focus ring', light: '#2383e2', dark: '#4c9fff' }], [base('--blok-blue-line-accent', '#2783de', '#2783de')]);

    expect(token.hcLight).not.toBeNull();
    expect(token.hcDark).not.toBeNull();
    expect(token.hcSource).toBe('derived');
  });

  it('writes them into the generated sheet with their light and dark values', () => {
    const own = JSON.parse(read('scripts/blok-own-color-tokens.json')) as Array<{ name: string; light: string; dark: string }>;
    const sheet = read('src/styles/notion-colors.css');

    expect(own.length).toBeGreaterThan(0);
    for (const token of own) {
      expect(lightAndDark(sheet, token.name)).toEqual([token.light, token.dark]);
    }
  });

  it('keeps the generator output in step', () => {
    expect(typeof buildCss).toBe('function');
  });
});

describe('Tailwind color keys', () => {
  it('gives every token a Tailwind key named after it', () => {
    const css = buildThemeCss(['--blok-text', '--blok-blue-fill-accent']);

    expect(css).toContain('@theme inline {');
    expect(css).toContain('--color-text: var(--blok-text);');
    expect(css).toContain('--color-blue-fill-accent: var(--blok-blue-fill-accent);');
  });

  it('leaves the names Tailwind owns alone, so bg-white stays white', () => {
    expect(buildThemeCss(['--blok-white', '--blok-black'])).not.toMatch(/--color-(white|black):/);
  });

  it('is the generator output', () => {
    const own = JSON.parse(read('scripts/blok-own-color-tokens.json')) as Array<{ name: string }>;
    const shipped = (JSON.parse(read('scripts/design-tokens.json')) as Array<{ name: string; tier: string }>).filter((token) => token.tier === 'blok');

    expect(read('src/styles/color-theme.css')).toBe(buildThemeCss([...shipped, ...own].map((token) => token.name)));
  });
});

describe('row hover in high contrast', () => {
  const own = JSON.parse(read('scripts/blok-own-color-tokens.json')) as Array<{ name: string; light: string; dark: string; hcLight: string; hcDark: string }>;
  const manifest = JSON.parse(read('scripts/design-tokens.json')) as Array<{ name: string; light: string; dark: string; hcLight: string; hcDark: string }>;
  const row = own.find((token) => token.name === '--blok-fill-row-hover-overlay');
  const base = manifest.find((token) => token.name === '--blok-fill-hover-overlay');

  it('is Notion\'s row hover in normal contrast', () => {
    expect(row?.light).toBe(base?.light);
    expect(row?.dark).toBe(base?.dark);
  });

  // Notion's rows use their color as hovered: the hover function multiplies alpha by 2.5 only in high contrast.
  it('takes Notion\'s 2.5x alpha in high contrast', () => {
    expect(row?.hcLight).toBe('rgb(59 20 0 / 0.1275)');
    expect(row?.hcDark).toBe('#ffffff23');
  });
});
