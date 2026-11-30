import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const COLORS_CSS = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BG_SECONDARY: Rgb = [247, 248, 250];

/** Light values come first in colors.css, so the first declaration is the light one. */
const lightToken = (name: string): string => {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(COLORS_CSS)?.[1];

  if (value === undefined) {
    throw new Error(`colors.css no longer declares --${name}`);
  }

  return value.trim();
};

const hex = (value: string): Rgb => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);

  if (match === null) {
    throw new Error(`not a 6-digit hex: ${value}`);
  }

  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
};

const rgba = (value: string): { rgb: Rgb; alpha: number } => {
  const match = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);

  if (match === null) {
    throw new Error(`not an rgba(): ${value}`);
  }

  return { rgb: [Number(match[1]), Number(match[2]), Number(match[3])], alpha: Number(match[4]) };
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
    const painted = over(rgba(lightToken('blok-item-hover-bg')), WHITE);

    painted.forEach((channel, i) => expect(Math.abs(channel - [244, 243, 243][i])).toBeLessThanOrEqual(1));
  });

  it('paints the keyboard cursor row the same as the hovered row', () => {
    expect(lightToken('blok-item-focus-bg')).toBe(lightToken('blok-item-hover-bg'));
  });

  it.each(['blok-gray-text', 'blok-text-secondary', 'blok-database-add-text'])('keeps --%s a warm gray, not blue', (name) => {
    const [r, , b] = hex(lightToken(name));

    expect(b).toBeLessThanOrEqual(r);
  });

  it.each(['blok-gray-text', 'blok-text-secondary'])('keeps --%s at 4.5:1 on white, the secondary surface and the hover tint', (name) => {
    const text = hex(lightToken(name));
    const tint = rgba(lightToken('blok-item-hover-bg'));

    [WHITE, BG_SECONDARY, over(tint, WHITE)].forEach((surface) => {
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
