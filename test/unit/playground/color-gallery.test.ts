import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import tokens from '../../../scripts/design-tokens.json';
import ramps from '../../../src/playground/color-ramps.json';
import { alphaOf, isShadow, renderColorGallery, type DesignToken } from '../../../src/playground/color-gallery';

const manifest: DesignToken[] = tokens;

const rows = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-token]')];
const visible = (root: HTMLElement): HTMLElement[] => rows(root).filter((row) => !row.hidden);

const setInput = (field: HTMLInputElement | HTMLSelectElement, value: string): void => {
  Object.assign(field, { value });
  field.dispatchEvent(new Event(field instanceof HTMLInputElement ? 'input' : 'change'));
};

const control = <T extends HTMLElement>(root: HTMLElement, label: string, kind: new () => T): T => {
  const found = root.querySelector(`[aria-label="${label}"]`);

  if (!(found instanceof kind)) {
    throw new Error(`no ${label}`);
  }

  return found;
};

describe('Colors page', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders one row per manifest token, in its group', () => {
    renderColorGallery({ container, tokens: manifest, ramps });

    expect(rows(container).map((row) => row.dataset.token)).toEqual(expect.arrayContaining(manifest.map((token) => token.name)));
    expect(rows(container)).toHaveLength(manifest.length);
    for (const row of rows(container)) {
      const token = manifest.find((candidate) => candidate.name === row.dataset.token);

      expect(row.closest('[data-group]')?.getAttribute('data-group')).toBe(token?.group);
    }
  }, 30_000); // builds all 755 rows on first render

  it('keeps the theme names over the columns while the filters stay pinned', () => {
    renderColorGallery({ container, tokens: manifest, ramps });

    const search = control(container, 'Find a token', HTMLInputElement);
    const pinned = search.closest('[data-color-controls]');

    expect(pinned?.querySelector('[data-color-columns]')?.textContent).toContain('HC dark');
  });

  it('shows the name, the Notion path and CSS name, and the four theme values', () => {
    renderColorGallery({ container, tokens: manifest, ramps });
    const row = container.querySelector<HTMLElement>('[data-token="--blok-blue-text"]');

    expect(row?.textContent).toContain('--blok-blue-text');
    expect(row?.textContent).toContain('blue.text.primary');
    expect(row?.textContent).toContain('--c-bluTexPri');
    const swatches = [...(row?.querySelectorAll<HTMLElement>('[data-theme-swatch]') ?? [])];

    expect(swatches.map((swatch) => swatch.dataset.themeSwatch)).toEqual(['light', 'dark', 'hcLight', 'hcDark']);
    expect(swatches.map((swatch) => swatch.textContent)).toEqual(['#264a72', '#e5f2fc', '#14375f', '#e2f2ff']);
    expect(swatches.map((swatch) => swatch.querySelector<HTMLElement>('[data-swatch-paint]')?.style.backgroundColor))
      .toEqual(['rgb(38, 74, 114)', 'rgb(229, 242, 252)', 'rgb(20, 55, 95)', 'rgb(226, 242, 255)']);
  });

  it('draws every swatch over the page color of its theme', () => {
    renderColorGallery({ container, tokens: manifest, ramps });
    const swatches = [...container.querySelectorAll<HTMLElement>('[data-token="--blok-blue-text"] [data-theme-swatch]')];

    expect(swatches.map((swatch) => swatch.style.backgroundColor)).toEqual(['rgb(255, 255, 255)', 'rgb(25, 25, 25)', 'rgb(255, 255, 255)', 'rgb(25, 25, 25)']);
  });

  it('marks a translucent value and draws a shadow as a card', () => {
    renderColorGallery({ container, tokens: manifest, ramps });
    const translucent = container.querySelector<HTMLElement>('[data-token="--blok-fill-hover-overlay"] [data-theme-swatch="light"]');
    const shadow = container.querySelector<HTMLElement>('[data-token="--blok-shadow-outline-md"] [data-theme-swatch="dark"] [data-swatch-paint]');

    expect(translucent?.hasAttribute('data-translucent')).toBe(true);
    expect(shadow?.style.boxShadow).toContain('rgb(56, 56, 54) 0px 0px 0px 1px');
  });

  it('shows Blok-own tokens with their high-contrast values in a Blok group', () => {
    const own: DesignToken[] = [{ name: '--blok-test-ink', path: 'colors.css', notion: '', group: 'Other', class: 'blok', tier: 'blok', light: '#787774', dark: '#9b9a97', hcLight: '#5d5c58', hcDark: '#b9b8b4', mappedBlok: [], use: null }];

    renderColorGallery({ container, tokens: manifest, ramps, own });

    const group = container.querySelector<HTMLElement>('[data-group="Blok"]');

    expect(group?.querySelector('[data-token="--blok-test-ink"] [data-theme-swatch="hcLight"]')?.textContent).toContain('#5d5c58');
    expect(group?.querySelector('h2')?.textContent).toContain('Blok');
    expect(container.querySelector('[data-group="Other"] [data-token="--blok-test-ink"]')).toBeNull();
  });

  it('reads the alpha of rgba() values, and writes no Notion name when there is none', () => {
    expect(alphaOf('rgba(15, 15, 14, 0.06)')).toBeCloseTo(0.06);
    expect(alphaOf('rgb(15, 15, 14)')).toBe(1);
    expect(isShadow('rgba(15, 15, 14, 0.06)')).toBe(false);
    expect(isShadow('0 1px 2px rgba(15, 15, 14, 0.06)')).toBe(true);

    const own: DesignToken[] = [{ name: '--blok-test-fill', path: 'colors.css', notion: '', group: 'Blok', class: 'blok', tier: 'blok', light: 'rgba(15, 15, 14, 0.06)', dark: null, hcLight: null, hcDark: null, mappedBlok: [], use: null }];

    renderColorGallery({ container, tokens: manifest, ramps, own });
    const row = container.querySelector('[data-token="--blok-test-fill"]');

    expect(row?.textContent).toContain('colors.css');
    expect(row?.textContent).not.toContain('colors.css ·');
  });

  it('labels a high-contrast value that equals the normal one "same as normal"', () => {
    const missing = manifest.find((token) => token.hcLight === token.light && token.hcDark === token.dark && token.light !== null && token.dark !== null && !isShadow(token.light));

    expect(missing).toBeDefined();

    renderColorGallery({ container, tokens: manifest, ramps });
    const hcLight = container.querySelector<HTMLElement>(`[data-token="${missing?.name}"] [data-theme-swatch="hcLight"]`);
    const hcDark = container.querySelector<HTMLElement>(`[data-token="${missing?.name}"] [data-theme-swatch="hcDark"]`);

    expect(hcLight?.textContent).toBe(`${missing?.light}same as normal`);
    expect(hcDark?.textContent).toBe(`${missing?.dark}same as normal`);
    expect(hcLight?.querySelector('[data-swatch-paint]')).not.toBeNull();
    expect(hcLight?.hasAttribute('data-same-as-normal')).toBe(true);
    expect(container.querySelector('[data-token="--blok-blue-text"] [data-theme-swatch="hcLight"]')?.hasAttribute('data-same-as-normal')).toBe(false);
  });

  it('filters by name, by group and by use in Blok', () => {
    renderColorGallery({ container, tokens: manifest, ramps });

    setInput(control(container, 'Find a token', HTMLInputElement), 'blue-text');
    expect(visible(container).length).toBeGreaterThan(0);
    expect(visible(container).every((row) => row.textContent?.includes('blue-text'))).toBe(true);

    setInput(control(container, 'Find a token', HTMLInputElement), '');
    setInput(control(container, 'Group', HTMLSelectElement), 'Shadows');
    expect(visible(container)).toHaveLength(manifest.filter((token) => token.group === 'Shadows').length);

    setInput(control(container, 'Group', HTMLSelectElement), '');
    setInput(control(container, 'Use', HTMLSelectElement), 'used');
    expect(visible(container)).toHaveLength(manifest.filter((token) => token.mappedBlok.length > 0).length);

    setInput(control(container, 'Use', HTMLSelectElement), 'unused');
    expect(visible(container)).toHaveLength(manifest.filter((token) => token.mappedBlok.length === 0).length);
  });

  it('hides a group with no matching token', () => {
    renderColorGallery({ container, tokens: manifest, ramps });
    setInput(control(container, 'Group', HTMLSelectElement), 'Shadows');

    const shown = [...container.querySelectorAll<HTMLElement>('[data-group]')].filter((group) => !group.hidden);

    expect(shown.map((group) => group.dataset.group)).toEqual(['Shadows']);
  });

  it('shows the use text when a token has one', () => {
    const withUse = manifest.map((token, index) => (index === 0 ? { ...token, use: 'Links in body text.' } : token));

    renderColorGallery({ container, tokens: withUse, ramps });

    expect(container.querySelector(`[data-token="${withUse[0].name}"]`)?.textContent).toContain('Links in body text.');
  });

  it('draws the 10 color ramps, 17 steps each', () => {
    renderColorGallery({ container, tokens: manifest, ramps });
    const strips = [...container.querySelectorAll('[data-ramp]')];

    expect(strips).toHaveLength(10);
    expect(strips.every((strip) => strip.querySelectorAll('[data-ramp-step]').length === 17)).toBe(true);
  });
});

describe('color value helpers', () => {
  it('reads alpha from 8 and 4 digit hex only', () => {
    expect(alphaOf('#2383e209')).toBeCloseTo(9 / 255);
    expect(alphaOf('#0009')).toBeCloseTo(0x99 / 255);
    expect(alphaOf('#fff')).toBe(1);
    expect(alphaOf('#264a72')).toBe(1);
  });

  it('tells a shadow from a color', () => {
    expect(isShadow('0 2px 4px #0f0f0f1a')).toBe(true);
    expect(isShadow('#2383e2')).toBe(false);
  });

  it('draws its dropdowns like the playground settings select, with the shared caret', () => {
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
    const rule = html.slice(html.indexOf('select.cg-field {'), html.indexOf('}', html.indexOf('select.cg-field {')));

    expect(rule).toContain('appearance: none');
    expect(rule).toContain('var(--pg-select-caret)');
    expect(rule).toMatch(/padding: 0 \d+px 0 \d+px/);
    expect(html).toContain('.dark-mode select.cg-field');
  });
});
