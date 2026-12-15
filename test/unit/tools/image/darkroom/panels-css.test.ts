import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const read = (path: string): string => readFileSync(resolve(__dirname, '../../../../../', path), 'utf8');
const full = readFileSync(resolve(__dirname, '../../../../../src/tools/image/darkroom/darkroom.css'), 'utf8');
const MARKER = '/* Panels: sliders, light, looks */';
const section = full.includes(MARKER) ? full.slice(full.indexOf(MARKER)) : '';

/** selector → joined declarations of every rule naming exactly that selector. */
const body = (css: string, selector: string): string => {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bodies: string[] = [];

  for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, ' '));

    if (selectors.includes(selector)) bodies.push(m[2]);
  }

  return bodies.join(';');
};

const BLUE = /#(?:3b82f6|2563eb|1d4ed8|0a84ff|007aff|4a90e2)|\bblue\b|--blok-(?:link|focus)/i;
const SELECTED = [
  '.blok-darkroom__tab[data-active="true"]',
  '.blok-darkroom__filter[data-active="true"]',
];
const HEX = /^#[0-9a-f]{6}$/i;
const token = (name: string): string => new RegExp(`${name}:\\s*([^;]+);`).exec(full)?.[1].trim() ?? '';
const notionColors = read('src/styles/notion-colors.css');
/** A token's value in the dark theme scope the darkroom wears. */
const darkValue = (name: string): string => {
  const start = notionColors.indexOf(':where([data-blok-theme-scope="dark"]) {');
  const block = notionColors.slice(start, notionColors.indexOf('}', start));

  return new RegExp(`${name}:\\s*([^;]+);`).exec(block)?.[1].trim() ?? '';
};
/** The token a rule's background reads. */
const backgroundToken = (rule: string): string => /background:\s*var\((--blok-[a-z0-9-]+)\)/.exec(rule)?.[1] ?? '';

describe('darkroom.css panels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lives in its own section at the end of the file', () => {
    expect(section).not.toBe('');
  });

  it.each(SELECTED)('%s is neutral: a lighter row and full ink, never blue', (selector) => {
    const rule = body(section, selector);

    expect(rule).toMatch(/background:\s*var\(--blok-line-overlay\)/);
    expect(rule).toMatch(/color:\s*var\(--blok-text\)/);
    expect(rule).not.toMatch(BLUE);
  });

  it('the panel takes its ink and scroll thumb colours from the dark theme scope, not its own copies', () => {
    expect(read('src/tools/image/darkroom/index.ts')).toMatch(/backdrop\.setAttribute\(DATA_ATTR\.themeScope, 'dark'\)/);
    expect(body(full, '.blok-darkroom__studio')).not.toMatch(/--blok-[a-z-]+:/);
    // Light ink on the dark paper.
    expect(darkValue('--blok-text')).toBe('#f0efed');
  });

  it('nothing but the focus ring is blue', () => {
    expect(section.replace(/outline:\s*2px solid var\(--blok-blue-line-focus\);/g, '')).not.toMatch(BLUE);
  });

  it('the slider track owns touch so a drag never scrolls the page', () => {
    expect(body(section, '.blok-darkroom__dial-track')).toMatch(/touch-action:\s*none/);
  });

  it('the rail and the notch are solid colours, so the notch never shows the rail through it', () => {
    const rail = backgroundToken(body(section, '.blok-darkroom__dial-track::before'));
    const notch = backgroundToken(body(section, '.blok-darkroom__dial-zero'));

    expect(darkValue(rail)).toMatch(HEX);
    expect(darkValue(notch)).toMatch(HEX);
  });

  it('beside the notch the fill ends flat, so the two meet edge to edge', () => {
    expect(body(section, '.blok-darkroom__dial-zero ~ .blok-darkroom__dial-fill')).toMatch(/border-radius:\s*0(?:;|\s*$)/);
  });

  it('the track is inset by half the thumb, the same 7px dial.ts starts a fill before the track', () => {
    expect(token('--blok-darkroom-thumb-half')).toBe('var(--blok-space-1-75)');
    expect(body(section, '.blok-darkroom__dial-track')).toMatch(/margin-inline:\s*var\(--blok-darkroom-thumb-half\)/);
    expect(body(section, '.blok-darkroom__dial-track::before')).toMatch(/inset:\s*var\(--blok-space-1-75\) calc\(-1 \* var\(--blok-darkroom-thumb-half\)\)/);
    expect(read('src/styles/colors.css')).toMatch(/--blok-space-1-75:\s*7px;/);
    expect(read('src/tools/image/darkroom/dial.ts')).toMatch(/const RAIL_OVERHANG = 7;/);
  });

  it('the thumb swells while it is held', () => {
    expect(body(section, '.blok-darkroom__dial[data-held] .blok-darkroom__dial-thumb')).toMatch(/scale:\s*1\.22(?:;|\s*$)/);
    expect(body(section, '.blok-darkroom__dial-thumb')).toMatch(/transition:\s*scale /);
  });

  it('the looks sit three across', () => {
    const looks = body(section, '.blok-darkroom__filters');

    expect(looks).toMatch(/display:\s*grid/);
    expect(looks).toMatch(/grid-template-columns:\s*repeat\(3, 1fr\)/);
  });

  it('the family words sit above the looks, and a hidden strength slider takes no room', () => {
    expect(body(section, '.blok-darkroom__filter-panel')).toMatch(/flex-direction:\s*column/);
    expect(body(section, '.blok-darkroom__dial-box--inline[hidden]')).toMatch(/display:\s*none/);
  });

  it('every look is one column wide, and a long name is cut short instead of widening it', () => {
    const chip = body(section, '.blok-darkroom__filter');
    const name = body(section, '.blok-darkroom__filter-name');

    // A grid item is at least as wide as its content unless min-width is 0.
    expect(chip).toMatch(/min-width:\s*0/);
    expect(name).toMatch(/overflow:\s*hidden/);
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
    expect(name).toMatch(/white-space:\s*nowrap/);
    expect(name).toMatch(/text-align:\s*center/);
  });

  it('the family tabs wrap to a second row instead of clipping', () => {
    const rule = body(section, '.blok-darkroom__tabs--families');

    expect(rule).toMatch(/display:\s*flex/);
    expect(rule).toMatch(/flex-wrap:\s*wrap/);
    expect(rule).not.toMatch(/overflow(?:-x)?:\s*hidden/);
  });

  it('a hidden chip takes no room', () => {
    expect(body(section, '.blok-darkroom__filter[hidden]')).toMatch(/display:\s*none/);
  });

  it('keyboard focus is visible on every new control', () => {
    ['.blok-darkroom__tab:focus-visible', '.blok-darkroom__filter:focus-visible', '.blok-darkroom__dial:focus-visible .blok-darkroom__dial-thumb']
      .forEach((selector) => expect(body(section, selector)).toMatch(/outline:\s*2px solid var\(--blok-blue-line-focus\)/));
    // The ring is drawn on the thumb, so the slider itself has none.
    expect(body(section, '.blok-darkroom__dial')).toMatch(/outline:\s*none/);
  });

  it('turns the thumb transition off for reduced motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(full)?.[1] ?? '';

    expect(body(reduced, '.blok-darkroom__dial-thumb')).toMatch(/transition:\s*none/);
  });
});
