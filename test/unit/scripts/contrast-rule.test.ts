import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createContrastRule, parseColor, toOklch } from '../../../scripts/lib/contrast-rule.mjs';

interface NotionColor { name: string; path: string; light: string | null; dark: string | null; hcLight: string | null; hcDark: string | null }

const tokens: NotionColor[] = JSON.parse(readFileSync(resolve(__dirname, '../../../scripts/notion-colors.json'), 'utf8'));
const rule = createContrastRule(tokens);

/** OKLab distance ×100, so 1 is about one visible step. */
const distance = (a: string, b: string): number => {
  const [la, ca, ha] = toOklch(parseColor(a));
  const [lb, cb, hb] = toOklch(parseColor(b));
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

  it('moves every color inside a shadow and keeps the rest of it', () => {
    const out = rule.value('0 1px 2px rgba(15, 15, 15, 0.1), inset 0 0 0 1px #e9e9e7', { theme: 'light', like: '--blok-shadow-outline-md' });

    expect(out).toMatch(/^0 1px 2px #[0-9a-f]{8}, inset 0 0 0 1px #[0-9a-f]{6,8}$/);
    expect(out).not.toBe('0 1px 2px rgba(15, 15, 15, 0.1), inset 0 0 0 1px #e9e9e7');
  });

  it('leaves values that are not colors alone', () => {
    for (const value of ['transparent', 'currentColor', 'none', 'var(--blok-text)', 'inherit']) {
      expect(rule.value(value, { theme: 'dark', like: '--blok-text' })).toBe(value);
    }
  });

  it('keeps the hue of a strong color', () => {
    const [, , hueBefore] = toOklch(parseColor('#2383e2'));
    const [, , hueAfter] = toOklch(parseColor(rule.color('#2383e2', { theme: 'light', like: '--blok-blue-text-accent' })));

    expect(Math.abs(hueAfter - hueBefore)).toBeLessThan(3);
  });

  it('makes secondary text stronger in both themes', () => {
    const [lightBefore] = toOklch(parseColor('#6b6a65'));
    const [lightAfter] = toOklch(parseColor(rule.color('#6b6a65', { theme: 'light', like: '--blok-text-soft' })));
    const [darkBefore] = toOklch(parseColor('#9b9a97'));
    const [darkAfter] = toOklch(parseColor(rule.color('#9b9a97', { theme: 'dark', like: '--blok-text-soft' })));

    expect(lightAfter).toBeLessThan(lightBefore);
    expect(darkAfter).toBeGreaterThan(darkBefore);
  });
});
