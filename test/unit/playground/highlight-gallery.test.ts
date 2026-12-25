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

  it('gives every new highlight rule its own section, specimen and readout table', () => {
    const container = document.createElement('div');
    const mount = vi.fn<MountHighlightEditor>(() => Promise.resolve(editor));

    document.body.append(container);
    renderHighlightGallery({ container, mount });

    const sectionOf = (title: string): HTMLElement | null => container.querySelector<HTMLElement>(`section[aria-labelledby="${[...container.querySelectorAll('h2')].find((node) => node.textContent === title)?.id ?? ''}"]`);
    const typesIn = (title: string): string[] => {
      const stage = sectionOf(title)?.querySelector('.gg-stage') ?? null;
      const call = mount.mock.calls.find(([holder]) => holder === stage);

      return (call?.[1] ?? []).map((block) => block.type);
    };
    const tableIn = (title: string): string | null => sectionOf(title)?.querySelector('table')?.getAttribute('aria-label') ?? null;

    expect(typesIn('Plate corners')).toEqual(expect.arrayContaining(['callout', 'code', 'image', 'tabs', 'table', 'paragraph', 'bookmark', 'audio']));
    expect(tableIn('Plate corners')).toBe('Plate corners');
    expect(typesIn('Text column')).toEqual(['paragraph']);
    expect(tableIn('Text column')).toBe('Text column');
    expect(typesIn('Picture plates')).toEqual(['image', 'video']);
    expect(tableIn('Picture plates')).toBe('Picture plates');
    expect(typesIn('Plate parts')).toContain('database');
    expect(tableIn('Plate parts')).toBe('Plate parts');
    expect(typesIn('Page link plate')).toContain('page-link');
    expect(tableIn('Page link plate')).toBe('Page link plate');
    expect(typesIn('Drag and drop')).toContain('toggle');
    expect(tableIn('Drag and drop')).toBe('Drop paint');
    expect(typesIn('Database cell selection')).toContain('database');
    expect(tableIn('Database cell selection')).toBe('Cell selection');
    expect(typesIn('Only the innermost controls')).toContain('database');
    expect(sectionOf('Only the innermost controls')?.querySelector('[role="status"]')).not.toBeNull();
  });

  it('mounts the specimens a user must hover or press as editable editors', () => {
    const container = document.createElement('div');
    const mount = vi.fn<MountHighlightEditor>(() => Promise.resolve(editor));

    document.body.append(container);
    renderHighlightGallery({ container, mount });

    const editable = mount.mock.calls.filter(([, , options]) => options?.readOnly === false).map(([, blocks]) => blocks[0]?.id);

    // The text column (its handle shows on hover), the cell grid (read-only takes no range) and the innermost rows.
    expect(editable).toEqual(expect.arrayContaining(['tc1', 'cs', 'ic']));
  });

  it('reads the ⋮⋮ handle of the text column also when it shows late', () => {
    vi.useFakeTimers();
    const container = document.createElement('div');

    document.body.append(container);
    renderHighlightGallery({ container, mount: () => Promise.resolve(editor) });
    const table = container.querySelector<HTMLTableElement>('table[aria-label="Text column"]');
    const stage = table?.closest('section')?.querySelector<HTMLElement>('.gg-stage');
    const handleRow = (): string | undefined => [...table?.rows ?? []].find((row) => row.cells[0]?.textContent?.startsWith('⋮⋮') === true)?.cells[1]?.textContent ?? undefined;
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-id', 'tc1');
    stage?.append(holder);
    stage?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(handleRow()).toBe('—');

    const handle = document.createElement('span');

    handle.setAttribute('data-blok-testid', 'settings-toggler');
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 18, 24));
    stage?.append(handle);
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();

    expect(handleRow()).not.toBe('—');
  });

  it('no longer lists highlights Blok now draws in the Notion reference', () => {
    const container = document.createElement('div');

    document.body.append(container);
    renderHighlightGallery({ container, mount: () => Promise.resolve(editor) });

    const reference = [...container.querySelectorAll('section')].find((node) => node.querySelector('h2')?.textContent === 'Notion reference');

    expect(reference?.textContent).not.toContain('Database cell range');
    expect(reference?.textContent).not.toContain('Drop into a block');
    expect(reference?.textContent).not.toContain('Fake selection');
  });
});
