import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { resolveColor } from './helpers/notion-color';

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];

const channels = (name: string): number[] =>
  (resolveColor(`var(--${name})`, 'light').match(/[\d.]+/g) ?? []).map(Number);

const solid = (name: string): Rgb => {
  const [r, g, b, a = 1] = channels(name);

  if (a !== 1) {
    throw new Error(`--${name} is see-through`);
  }

  return [r, g, b];
};

const tint = (name: string): { rgb: Rgb; alpha: number } => {
  const [r, g, b, a = 1] = channels(name);

  return { rgb: [r, g, b], alpha: a };
};

const over = (tint: { rgb: Rgb; alpha: number }, bg: Rgb): Rgb =>
  bg.map((channel, i) => channel * (1 - tint.alpha) + tint.rgb[i] * tint.alpha) as Rgb;

const luminance = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((channel) => {
    const v = channel / 255;

    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: Rgb, b: Rgb): number => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);

  return (light + 0.05) / (dark + 0.05);
};

describe('light theme grays match Notion', () => {
  it('paints a hovered menu row at Notion\'s rgb(244, 243, 243) over white', () => {
    const painted = over(tint('blok-fill-hover-overlay'), WHITE);

    painted.forEach((channel, i) => expect(Math.abs(channel - [244, 243, 243][i])).toBeLessThanOrEqual(1));
  });

  it('paints the keyboard cursor row the same as the hovered row', () => {
    const item = readFileSync(resolve(__dirname, '../../../src/components/utils/popover/components/popover-item/popover-item-default/popover-item-default.const.ts'), 'utf8');

    expect(item).toContain('can-hover:hover:bg-fill-row-hover-overlay');
    expect(item).toContain('data-[blok-focused="true"]:bg-fill-row-hover-overlay');
  });

  it.each(['blok-text-soft', 'blok-text-faint'])('keeps --%s a warm gray, not blue', (name) => {
    const [r, , b] = solid(name);

    expect(b).toBeLessThanOrEqual(r);
  });

  it('keeps secondary text at the warm #6b6a65 (USER 2026-12-01)', () => {
    expect(solid('blok-text-soft')).toEqual([107, 106, 101]);
  });

  it.each(['blok-text-soft', 'blok-text-faint'])('keeps --%s at 4.5:1 on white, the soft fill and the hover tint', (name) => {
    const text = solid(name);

    [WHITE, solid('blok-fill-soft'), over(tint('blok-fill-hover-overlay'), WHITE)].forEach((surface) => {
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
