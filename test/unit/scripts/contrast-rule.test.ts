import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createContrastRule, parseColor, toOklch } from '../../../scripts/lib/contrast-rule.mjs';

interface NotionColor { name: string; path: string; light: string | null; dark: string | null; hcLight: string | null; hcDark: string | null }

const tokens: NotionColor[] = JSON.parse(readFileSync(resolve(__dirname, '../../../scripts/notion-colors.json'), 'utf8'));
const map: Record<string, string> = JSON.parse(readFileSync(resolve(__dirname, '../../../scripts/blok-token-map.json'), 'utf8'));
const rule = createContrastRule(tokens);
const blokRule = createContrastRule(tokens, map);

/** A color the test writes by hand, so it always parses. */
const rgba = (value: string): [number, number, number, number] => {
  const parsed = parseColor(value);

  if (parsed === null) {
    throw new Error(`Not a color: ${value}`);
  }

  return parsed;
};

/** OKLab distance ×100, so 1 is about one visible step. */
const distance = (a: string, b: string): number => {
  const [la, ca, ha] = toOklch(rgba(a));
  const [lb, cb, hb] = toOklch(rgba(b));
  const ab = (l: number, c: number, h: number): number[] => [l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)];

  return 100 * Math.hypot(...ab(la, ca, ha).map((v, i) => v - ab(lb, cb, hb)[i]));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('contrast rule', () => {
  it('gives a Notion token its own high-contrast value', () => {
    const misses = tokens
      .flatMap((token) => (['light', 'dark'] as const).map((theme) => ({ token, theme, hc: theme === 'light' ? token.hcLight : token.hcDark })))
      .filter(({ token, theme, hc }) => hc !== null && parseColor(hc) !== null && token[theme] !== null && parseColor(token[theme] ?? '') !== null)
      .filter(({ token, theme, hc }) => distance(rule.color(token[theme] ?? '', { theme, like: token.name }), hc ?? '') > 0.5);

    expect(misses.map(({ token, theme }) => `${token.name} ${theme}`)).toEqual([]);
  });

  it('gives a Notion shadow its own high-contrast value', () => {
    const shadows = tokens.filter((token) => token.hcLight !== null && parseColor(token.hcLight) === null && token.light !== null);

    expect(shadows.length).toBeGreaterThan(0);
    for (const token of shadows) {
      expect(rule.value(token.light ?? '', { theme: 'light', like: token.name })).toBe(token.hcLight);
    }
  });

  it('predicts a Notion high-contrast value from the other tokens of its role', () => {
    const errors = tokens
      .flatMap((token) => (['light', 'dark'] as const).map((theme) => ({ token, theme, hc: theme === 'light' ? token.hcLight : token.hcDark })))
      .filter(({ token, theme, hc }) => hc !== null && token[theme]?.startsWith('#'))
      .map(({ token, theme, hc }) => distance(rule.color(token[theme] ?? '', { theme, like: token.name, leaveOut: true }), hc ?? ''))
      .sort((a, b) => a - b);

    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(2);
    expect(errors[Math.floor(errors.length * 0.9)]).toBeLessThan(8);
  });

  it('strengthens the outline ring of a shadow and keeps its soft layers, as Notion does', () => {
    const out = rule.value('0 1px 2px rgba(15, 15, 15, 0.1), inset 0 0 0 1px #e9e9e7', { theme: 'light', like: '--blok-image-shadow-popover' });
    const [soft, ring] = out.split(', inset ');

    expect(soft).toBe('0 1px 2px rgba(15, 15, 15, 0.1)');
    expect(ring).toMatch(/^0 0 0 1px #[0-9a-f]{6,8}$/);
    expect(distance(ring.replace('0 0 0 1px ', ''), '#e9e9e7')).toBeGreaterThan(10);
  });

  it('leaves values that are not colors alone', () => {
    for (const value of ['transparent', 'currentColor', 'none', 'var(--blok-text)', 'inherit']) {
      expect(rule.value(value, { theme: 'dark', like: '--blok-text' })).toBe(value);
    }
  });

  it('keeps the hue of a strong color', () => {
    const [, , hueBefore] = toOklch(rgba('#2383e2'));
    const [, , hueAfter] = toOklch(rgba(rule.color('#2383e2', { theme: 'light', like: '--blok-blue-text-accent' })));

    expect(Math.abs(hueAfter - hueBefore)).toBeLessThan(3);
  });

  it('makes secondary text stronger in both themes', () => {
    const [lightBefore] = toOklch(rgba('#6b6a65'));
    const [lightAfter] = toOklch(rgba(rule.color('#6b6a65', { theme: 'light', like: '--blok-text-soft' })));
    const [darkBefore] = toOklch(rgba('#9b9a97'));
    const [darkAfter] = toOklch(rgba(rule.color('#9b9a97', { theme: 'dark', like: '--blok-text-soft' })));

    expect(lightAfter).toBeLessThan(lightBefore);
    expect(darkAfter).toBeGreaterThan(darkBefore);
  });

  it('keeps the hue of a color at the edge of the color range', () => {
    // Text keeps its color in Notion's own high contrast; borders lose it on purpose.
    const cases = [['#ffb110', 'dark', '--blok-orange-text-accent'], ['#ff6b00', 'light', '--blok-orange-text-accent'], ['#e56458', 'light', '--blok-red-text-accent']] as const;

    for (const [value, theme, like] of cases) {
      const [, chroma, hue] = toOklch(rgba(value) ?? [0, 0, 0, 1]);
      const [, chromaAfter, hueAfter] = toOklch(rgba(rule.color(value, { theme, like })) ?? [0, 0, 0, 1]);

      expect(chroma).toBeGreaterThan(0.04);
      expect(chromaAfter, value).toBeGreaterThan(0.02);
      expect(Math.abs(((hueAfter - hue + 540) % 360) - 180), value).toBeLessThan(6);
    }
  });

  it('makes text, icons, lines and shadows stronger, never the same', () => {
    const inks: Array<[string, string]> = [
      ['--blok-darkroom-ink-muted', 'rgba(255, 255, 255, 0.72)'],
      ['--blok-toast-text', '#37352f'],
      ['--blok-border-subtle', '#ededec'],
      ['--blok-file-frame-border', 'rgba(55, 53, 47, 0.16)'],
    ];

    for (const [name, value] of inks) {
      for (const theme of ['light', 'dark'] as const) {
        const after = blokRule.color(value, { theme, like: name });
        const alphaMove = 50 * Math.abs((parseColor(after)?.[3] ?? 1) - (parseColor(value)?.[3] ?? 1));

        expect(distance(after, value) + alphaMove, `${name} ${theme}`).toBeGreaterThan(2);
      }
    }
  });

  it('follows a mapped Notion token only when it does the same kind of job', () => {
    // A Blok text token mapped to a Notion background must still change like text.
    const fake = createContrastRule(tokens, { '--blok-test-ink': '--blok-fill-page' });
    const [before] = toOklch(rgba('#787774') ?? [0, 0, 0, 1]);
    const [after] = toOklch(rgba(fake.color('#787774', { theme: 'light', like: '--blok-test-ink' })) ?? [0, 0, 0, 1]);

    expect(after).toBeLessThan(before - 0.02);
  });

  it('moves ink and lines toward contrast: lighter in dark, darker in light, never more see-through', () => {
    const cases = [['rgba(255, 255, 255, 0.72)', 'dark', '--blok-darkroom-ink-muted'], ['rgba(255, 255, 255, 0.5)', 'dark', '--blok-overlay-fg'], ['rgba(55, 53, 47, 0.45)', 'light', '--blok-placeholder-text']] as const;

    for (const [value, theme, like] of cases) {
      const before = parseColor(value) ?? [0, 0, 0, 1];
      const after = parseColor(blokRule.color(value, { theme, like })) ?? [0, 0, 0, 1];
      const [lightnessBefore] = toOklch(before);
      const [lightnessAfter] = toOklch(after);

      expect(after[3], `${like} alpha`).toBeGreaterThanOrEqual(before[3]);
      // 0.002 covers rounding to 8-bit channels.
      if (theme === 'dark') {
        expect(lightnessAfter, like).toBeGreaterThanOrEqual(lightnessBefore - 0.002);
      } else {
        expect(lightnessAfter, like).toBeLessThanOrEqual(lightnessBefore + 0.002);
      }
    }
  });

  it('takes the job from the mapped Notion token when the name does not say it', () => {
    // --blok-darkroom-soft maps to gray accent text: text on a dark surface gets lighter.
    const [before] = toOklch(rgba('#a39e98') ?? [0, 0, 0, 1]);
    const [after] = toOklch(rgba(blokRule.color('#a39e98', { theme: 'dark', like: '--blok-darkroom-soft' })) ?? [0, 0, 0, 1]);

    expect(after).toBeGreaterThan(before);
  });
});
