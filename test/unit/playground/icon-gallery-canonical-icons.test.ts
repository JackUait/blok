import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Icons from '../../../src/components/icons';

const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf-8');

const section = (start: string, end: string): string => {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);

  if (from < 0 || to < 0) {
    throw new Error(`Missing playground section: ${start}`);
  }

  return html.slice(from, to);
};

const svgOf = (markup: string): SVGSVGElement => {
  const svg = new DOMParser().parseFromString(markup, 'text/html').querySelector('svg');

  if (svg === null) {
    throw new Error('Missing SVG');
  }

  return svg;
};

describe('playground canonical icons', () => {
  let page: Document;

  beforeEach(() => {
    vi.clearAllMocks();
    page = new DOMParser().parseFromString(html, 'text/html');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the canonical 16-unit close at 16 pixels', () => {
    runInNewContext(section("document.getElementById('pg-header-version')", 'const state ='), {
      document: page, Icons, pkg: { version: 'test' },
    });

    expect(page.querySelector('#settings-close svg')?.outerHTML).toBe(svgOf(Icons.IconCross16).outerHTML);
    expect(page.querySelector('#settings-close')?.getAttribute('aria-label')).toBe('Close settings panel');
    const css = section('#settings-close svg {', '}');

    expect(css).toMatch(/width:\s*16px/);
    expect(css).toMatch(/height:\s*16px/);
  });

  it.each([
    ['light', '--pg-select-caret', '#717171'],
    ['settings block', '--pg-select-caret-ink', '#1f2328'],
    ['dark', '--pg-select-caret-dark', '#a8a8a8'],
  ])('uses the 16-unit down chevron at 16 pixels for the %s select caret', (_theme, variable, color) => {
    runInNewContext(section("document.getElementById('pg-header-version')", 'const state ='), {
      document: page, Icons, pkg: { version: 'test' },
    });

    const image = page.documentElement.style.getPropertyValue(variable);

    expect(image).toMatch(/^url\("data:image\/svg\+xml,/);
    const markup = decodeURIComponent(image.slice('url("data:image/svg+xml,'.length, -2));

    expect(svgOf(markup).outerHTML).toBe(svgOf(Icons.IconChevronDown16.replaceAll('currentColor', color)).outerHTML);
    expect(section('.settings-select {', '}')).toMatch(/background-size:\s*16px 16px/);
    expect(section('.settings-select {', '}')).toContain('var(--pg-select-caret)');
    expect(section('.dark-mode .settings-select {', '}')).toContain('var(--pg-select-caret-dark)');
  });

  it('renders the selected locale with the 16-unit check at 16 pixels', () => {
    const localeList = page.createElement('ul');
    const localeEmpty = page.createElement('div');

    runInNewContext(`${section('const renderLocaleOptions =', 'const LOCALE_MENU_GAP')} renderLocaleOptions();`, {
      document: page,
      Icons,
      LOCALES: [{ code: 'en', name: 'English' }, { code: 'fr', name: 'French' }],
      state: { locale: 'en' },
      localeList,
      localeEmpty,
    });

    expect(localeList.querySelector('[aria-selected="true"] svg')?.outerHTML).toBe(svgOf(Icons.IconCheck16).outerHTML);
    expect(localeList.querySelector('[aria-selected="true"]')?.getAttribute('data-code')).toBe('en');
    const css = section('.lang-option__check svg {', '}');

    expect(css).toMatch(/width:\s*16px/);
    expect(css).toMatch(/height:\s*16px/);
  });

  it('renders the toggle tool using the canonical disclosure chevron', () => {
    runInNewContext(section('const TOOL_DEFS =', 'for (const tool of TOOL_DEFS)'), { document: page, Icons });

    const toggle = page.querySelector('#toggle-tool-toggle')?.closest('label');

    expect(toggle?.querySelector('svg')?.outerHTML).toBe(svgOf(Icons.IconChevronRight20).outerHTML);
    expect(toggle?.textContent).toContain('Toggle');
  });

  it('keeps reset as one clockwise refresh arc in the house grid, not a repeat glyph', () => {
    const svg = page.querySelector('#reset-content svg');
    const paths = Array.from(svg?.querySelectorAll('path') ?? []);

    expect(svg?.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(svg?.getAttribute('width')).toBe('16');
    expect(svg?.getAttribute('height')).toBe('16');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(paths).toHaveLength(2);
    expect(paths[0].getAttribute('d')).toMatch(/a5\.5 5\.5 0 1 1/);
    for (const path of paths) {
      expect(path.getAttribute('stroke')).toBe('currentColor');
      expect(path.getAttribute('stroke-width')).toBe('1.25');
      expect(path.getAttribute('stroke-linecap')).toBe('round');
      expect(path.getAttribute('stroke-linejoin')).toBe('round');
    }
  });
});
