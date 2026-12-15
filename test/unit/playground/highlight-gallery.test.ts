import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIGHLIGHT_SECTIONS,
  HIGHLIGHT_TOKENS,
  renderHighlightGallery,
  themeValues,
  type HighlightEditor,
  type MountHighlightEditor,
} from '../../../src/playground/highlight-gallery';

const TOKEN_SHEETS = ['colors.css', 'notion-colors.css']
  .map((name) => readFileSync(resolve(__dirname, '../../../src/styles', name), 'utf8'))
  .join('\n');

const sheetOf = (css: string): CSSStyleSheet => {
  const style = document.createElement('style');

  style.textContent = css;
  document.head.append(style);

  return style.sheet as CSSStyleSheet;
};

const editor: HighlightEditor = {
  blocks: { scrollToBlock: () => undefined },
  selection: { setFakeBackground: () => undefined, removeFakeBackground: () => undefined },
};

describe('Highlights page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('reads a token\'s light and dark values from the editor-root rules', () => {
    const sheet = sheetOf(`
      :where([data-blok-interface]) { --blok-selection: rgba(35, 131, 226, 0.14); }
      @media (prefers-color-scheme: dark) {
        :where(:root:not([data-blok-theme="light"]) [data-blok-interface]) { --blok-selection: rgba(1, 1, 1, 0.5); }
      }
      :where([data-blok-theme="dark"] [data-blok-interface]) { --blok-selection: rgba(35, 131, 226, 0.2); }
      :where([data-blok-native-selection]) { --blok-selection: Highlight; }
    `);

    expect(themeValues('--blok-selection', [sheet])).toEqual({ light: 'rgba(35, 131, 226, 0.14)', dark: 'rgba(35, 131, 226, 0.2)' });
  });

  it('leaves high contrast rules out of both columns', () => {
    const sheet = sheetOf(`
      :where([data-blok-interface]) { --blok-x: light; }
      :where([data-blok-theme="dark"] [data-blok-interface]) { --blok-x: dark; }
      @media (prefers-color-scheme: light) {
        :where(:root:not([data-blok-theme="dark"])[data-blok-contrast="high"] [data-blok-interface]) { --blok-x: hc-light; }
      }
      @media (prefers-color-scheme: dark) {
        :where(:root:not([data-blok-theme="light"])[data-blok-contrast="high"] [data-blok-interface]) { --blok-x: hc-dark; }
      }
    `);

    expect(themeValues('--blok-x', [sheet])).toEqual({ light: 'light', dark: 'dark' });
  });

  it('gives null for a theme that never sets the token', () => {
    const sheet = sheetOf(':where([data-blok-interface]) { --blok-x: 1px; }');

    expect(themeValues('--blok-x', [sheet])).toEqual({ light: '1px', dark: null });
  });

  it('lists only tokens the color sheets declare', () => {
    expect(HIGHLIGHT_TOKENS.filter((token) => !TOKEN_SHEETS.includes(`${token}:`))).toEqual([]);
  });

  it('shows a heading for every highlight kind, a selection specimen, and the Notion reference', () => {
    const container = document.createElement('div');
    const mount = vi.fn<MountHighlightEditor>(() => Promise.resolve(editor));

    document.body.append(container);
    renderHighlightGallery({ container, mount });

    const headings = [...container.querySelectorAll('h2')].map((node) => node.textContent);

    expect(headings).toEqual([...HIGHLIGHT_SECTIONS]);
    expect(container.querySelector('[data-blok-interface]')).not.toBeNull();
    expect([...container.querySelectorAll('button')].map((node) => node.textContent)).toEqual(expect.arrayContaining(['Select all', 'Select some', 'Jump and select']));
    expect(container.textContent).toContain('Notion reference');

    const plateBlocks = mount.mock.calls[0]?.[1] ?? [];
    const types = new Set(plateBlocks.map((block) => block.type));

    expect([...types]).toEqual(expect.arrayContaining(['paragraph', 'header', 'list', 'callout', 'code', 'image', 'table', 'toggle']));
  });
});
