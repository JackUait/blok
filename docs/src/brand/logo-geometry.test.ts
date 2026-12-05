import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterRig } from './character/rig';
import { LETTERS } from './letters';
import { characterMarkup, LOGO, readmeLogoSvg } from './logo-geometry';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const parse = (markup: string): Element => {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  const first = holder.firstElementChild;
  if (first === null) throw new Error('no element');
  return first;
};

describe('the logo geometry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('makes Blok 80% as tall as the B', () => {
    expect(LOGO.bodyHeight / LETTERS.capHeight).toBeCloseTo(0.8, 5);
  });

  it('stands him on the baseline', () => {
    // The body rect spans 5.9..18.7 of his 20-unit box; half his line hangs outside it.
    const bottom = LOGO.characterTop + 18.7 * LOGO.unit + LOGO.line / 2;
    expect(bottom).toBeCloseTo(0, 5);
  });

  it('draws his line as thick as the letters', () => {
    expect(LOGO.line).toBe(LETTERS.stem);
    expect(LOGO.lineUnits * LOGO.unit).toBeCloseTo(LETTERS.stem, 5);
  });

  it('leaves the same gap on both sides of him', () => {
    const left = LOGO.characterLeft + 3.6 * LOGO.unit - LOGO.line / 2;
    const right = left + LOGO.bodyHeight;
    expect(left - LOGO.wordEnd).toBeCloseTo(LOGO.kStart - right, 5);
  });

  it('draws the same Blok at rest as his rig does', () => {
    const host = document.createElement('span');
    const rig = new CharacterRig(host, 25 / LOGO.lineUnits);
    const still = parse(characterMarkup());
    const pick = (root: Element, selector: string, names: string[]): Array<string | null>[] =>
      [...root.querySelectorAll(selector)].map((node) => names.map((name) => node.getAttribute(name)));

    const body = '[data-blok-character-part="body"] rect';
    expect(pick(still, body, ['x', 'y', 'width', 'height', 'rx'])).toEqual(pick(rig.svg, body, ['x', 'y', 'width', 'height', 'rx']));
    expect(Number(still.querySelector(body)?.getAttribute('stroke-width'))).toBeCloseTo(Number(rig.svg.querySelector(body)?.getAttribute('stroke-width')), 3);
    const eyes = 'mask rect[data-blok-character-cut="eye"]';
    expect(pick(still, eyes, ['x', 'y', 'width', 'height', 'rx']).map((row) => row.map(Number))).toEqual(
      pick(rig.svg, eyes, ['x', 'y', 'width', 'height', 'rx']).map((row) => row.map(Number)),
    );
    const doodle = '[data-blok-character-part="doodle"]';
    expect(still.querySelector(doodle)?.getAttribute('d')).toBe(rig.svg.querySelector(doodle)?.getAttribute('d'));
    expect(still.getAttribute('viewBox')).toBe(rig.svg.getAttribute('viewBox'));
  });

  it('fills his body and cuts his eyes out', () => {
    const still = parse(characterMarkup());
    const body = still.querySelector('[data-blok-character-part="body"] rect');
    expect(body?.getAttribute('fill')).toBe('currentColor');
    expect(body?.getAttribute('mask')).toMatch(/^url\(#.+\)$/);
    expect(still.querySelectorAll('mask rect[data-blok-character-cut="eye"]')).toHaveLength(2);
  });

  it('keeps his doodle pen thin enough for the loops to stay open', () => {
    const still = parse(characterMarkup());
    expect(Number(still.querySelector('[data-blok-character-part="doodle"]')?.getAttribute('stroke-width'))).toBeLessThanOrEqual(0.8);
  });
});

describe('the README logo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['light', '#1f2328'],
    ['dark', '#f0f6fc'],
  ] as const)('static/blok-logo-%s.svg is the generated drawing', (theme, ink) => {
    const svg = readmeLogoSvg(theme);
    expect(svg).toContain(`color="${ink}"`);
    expect(readFileSync(join(repoRoot, 'static', `blok-logo-${theme}.svg`), 'utf8')).toBe(svg);
  });

  it('needs no font: the letters are outlines', () => {
    const svg = readmeLogoSvg('light');
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('font-family');
    expect(svg.match(/data-letter=/g)).toHaveLength(3);
  });

  it('blinks and looks around, and stands still for reduced motion', () => {
    const svg = readmeLogoSvg('light');
    expect(svg).toContain('@keyframes blink');
    expect(svg).toContain('@keyframes look');
    expect(svg).toContain('prefers-reduced-motion: reduce');
  });

  it('is shown in the README in both themes', () => {
    const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
    expect(readme).toContain('<source media="(prefers-color-scheme: dark)" srcset="./static/blok-logo-dark.svg">');
    expect(readme).toContain('src="./static/blok-logo-light.svg"');
    expect(readme).not.toContain('./static/blok.png');
  });
});
