import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SELECTION_KEYS,
  SELECTION_SECTIONS,
  renderSelectionGallery,
  type MountSelectionEditor,
  type SelectionEditor,
} from '../../../src/playground/selection-gallery';

const ACTION_TABLE = readFileSync(resolve(__dirname, '../../../src/components/modules/blockEvents/composers/blockSelectionKeys.ts'), 'utf8');

const editor: SelectionEditor = { blocks: { scrollToBlock: () => undefined } };

const render = (): { container: HTMLElement; mount: ReturnType<typeof vi.fn<MountSelectionEditor>> } => {
  const container = document.createElement('div');
  const mount = vi.fn<MountSelectionEditor>(() => Promise.resolve(editor));

  document.body.append(container);
  renderSelectionGallery({ container, mount });

  return { container, mount };
};

const sectionOf = (container: HTMLElement, title: string): HTMLElement | null => {
  const heading = [...container.querySelectorAll('h2')].find((node) => node.textContent === title);

  return heading === undefined ? null : container.querySelector<HTMLElement>(`section[aria-labelledby="${heading.id}"]`);
};

describe('Selection page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('shows a heading for every section', () => {
    const { container } = render();

    expect([...container.querySelectorAll('h1')].map((node) => node.textContent)).toEqual(['Selection']);
    expect([...container.querySelectorAll('h2')].map((node) => node.textContent)).toEqual([...SELECTION_SECTIONS]);
  });

  it('mounts one editable editor of real blocks to select', () => {
    const { mount } = render();

    expect(mount).toHaveBeenCalledTimes(1);
    const [, blocks, options] = mount.mock.calls[0] ?? [];

    expect(options).toEqual({ readOnly: false });
    expect([...new Set((blocks ?? []).map((block) => block.type))]).toEqual(expect.arrayContaining(['paragraph', 'header', 'list', 'toggle', 'code', 'divider', 'callout', 'image']));
  });

  it('names every key the rules cover in the key table', () => {
    const { container } = render();
    const table = sectionOf(container, 'Keys on a selection')?.querySelector('table');
    const keys = [...(table?.querySelectorAll('tr td:first-child') ?? [])].map((cell) => cell.textContent);

    expect(table?.getAttribute('aria-label')).toBe('Keys on a selection');
    expect(keys).toEqual(SELECTION_KEYS.map((row) => row.key));
    expect(keys).toEqual(expect.arrayContaining([
      'A letter, "/"', 'Enter', 'Shift+Enter', 'Cmd+Enter', 'Space', 'Backspace, Delete', 'Up, Down', 'Alt+Up, Alt+Down',
      'Cmd+Up, Cmd+Down', 'Shift+Up, Shift+Down', 'Cmd+Shift+Up, Cmd+Shift+Down', 'Tab, Shift+Tab', 'Escape', 'Cmd+A',
      'Cmd+D', 'Cmd+C, Cmd+X, Cmd+V', 'Ctrl+Cmd+L', 'Cmd+Shift+P', 'Cmd+/', 'Cmd+Alt+0…9', 'Cmd+Shift+H', 'Cmd+B, I, U, Shift+S', 'Cmd+Alt+T',
    ]));
  });

  it('names every action in the action table, so the page follows the code', () => {
    const ids = [...ACTION_TABLE.matchAll(/\{ id: '([a-z-]+)'/g)].map((match) => match[1]);
    const named = new Set(SELECTION_KEYS.flatMap((row) => row.actions));

    expect(ids.length).toBeGreaterThan(10);
    expect(ids.filter((id) => !named.has(id))).toEqual([]);
  });

  it('lists what a new block must declare, with the laws that check it', () => {
    const { container } = render();
    const text = sectionOf(container, 'A new block must declare')?.textContent ?? '';

    for (const name of ['selection-behaviour-fixtures.ts', 'onNavigationEnter', 'onNavigationActivate', 'onNavigationFullScreen', 'blockMenu.rows', 'blockMenu.titleKey', 'selection-behaviour-coverage-law.test.ts', 'selection-entry-law.spec.ts', 'selection-keys-law.spec.ts', 'selection-origin-law.spec.ts', 'selection-menu-law.spec.ts']) {
      expect(text).toContain(name);
    }
  });

  it('shows the menu frame in order', () => {
    const { container } = render();
    const items = [...(sectionOf(container, 'The block menu')?.querySelectorAll('ol > li') ?? [])].map((node) => node.textContent ?? '');

    expect(items[0]).toContain('Search');
    expect(items[1]).toContain('title');
    expect(items[2]).toContain('Turn into');
    expect(items.at(-1)).toContain('Delete');
  });

  it('reads back which blocks are selected', async () => {
    const { container } = render();
    const stage = sectionOf(container, 'Try it')?.querySelector('.gg-stage');
    const status = sectionOf(container, 'Try it')?.querySelector('[role="status"]');
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-id', 'sl-h');
    holder.setAttribute('data-blok-component', 'header');
    stage?.append(holder);
    holder.setAttribute('data-blok-selected', 'true');
    await new Promise((done) => setTimeout(done, 0));

    expect(status?.textContent).toBe('Selected: header (sl-h)');

    holder.removeAttribute('data-blok-selected');
    await new Promise((done) => setTimeout(done, 0));

    expect(status?.textContent).toBe('Nothing selected');
  });
});
