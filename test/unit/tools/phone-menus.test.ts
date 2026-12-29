import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../src/blok';
import { Paragraph } from '../../../src/tools/paragraph';
import { TabTool } from '../../../src/tools/tab';
import { TabsTool } from '../../../src/tools/tabs';
import { PasteMenuController } from '../../../src/tools/link/paste-menu/controller';
import type { PasteMenuI18n } from '../../../src/tools/link/paste-menu/items';
import { PagePicker } from '../../../src/tools/page/page-picker';
import { TableCellSelection } from '../../../src/tools/table/table-cell-selection';
import { createGripPopover } from '../../../src/tools/table/table-row-col-popover';
import type { I18n } from '../../../types/api';

const WORDS: Record<string, string> = { 'find.close': 'Close', 'a11y.back': 'Back', 'tools.table.rows': 'Rows', 'tools.table.title': 'Table' };
const i18n = { t: (key: string) => WORDS[key] ?? key, has: () => false, getLocale: () => 'en', getEnglishTranslation: (key: string) => key } as unknown as I18n & PasteMenuI18n;
const openSheet = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-popover-sheet][data-blok-popover-opened="true"]');
// jsdom keeps innerText out of textContent.
const title = (): string | undefined => openSheet()?.querySelector<HTMLElement>('[data-blok-testid="popover-header-text"]')?.innerText;
const windowIs = (phone: boolean): void => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('innerWidth', phone ? 390 : 1200);
};

describe('on a phone a menu is a sheet from below', () => {
  const cleanups: Array<() => void> = [];
  let anchor: HTMLButtonElement;

  beforeEach(() => {
    anchor = document.createElement('button');
    anchor.setAttribute('aria-label', 'Row 1');
    document.body.append(anchor);
  });

  afterEach(() => {
    cleanups.splice(0).forEach((clean) => clean());
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const openRowMenu = (): void => {
    const { popover } = createGripPopover('row', 0, 1, { col: [], row: [anchor] }, {
      getColumnCount: () => 3, getRowCount: () => 3, isHeadingRow: () => false, isHeadingColumn: () => false,
      onAction: vi.fn(), onClearContents: vi.fn(), onColorChange: vi.fn(), i18n,
    }, {
      destroyPopover: vi.fn(), clearHideTimeout: vi.fn(), hideAllGripsExcept: vi.fn(), applyActiveClasses: vi.fn(), applyVisibleClasses: vi.fn(), scheduleHideAll: vi.fn(),
    });

    popover?.show();
    cleanups.push(() => popover?.destroy());
  };
  const openPaste = (trigger?: HTMLElement): void => {
    const menu = new PasteMenuController(i18n);

    menu.open({ url: 'https://example.com/a', position: new DOMRect(10, 10, 0, 20), trigger, onSelect: vi.fn(), onDismiss: vi.fn() } as never);
    cleanups.push(() => menu.destroy());
  };
  const openPicker = (field: boolean): PagePicker => {
    const picker = new PagePicker('Move to', 'Page', 'Draft', 'Nothing', i18n.t);

    picker.open('', anchor, vi.fn(), field ? { searchField: { placeholder: 'Search pages', onQuery: vi.fn() } } : {});
    cleanups.push(() => picker.close());

    return picker;
  };

  it('the menu of a table row, with its name and a word to close it', () => {
    windowIs(true);
    openRowMenu();

    expect(title()).toBe('Rows');
    expect(openSheet()?.textContent).toContain('Close');
  });

  it('the menu of the chosen cells of a table', () => {
    windowIs(true);
    const grid = document.createElement('div');

    grid.innerHTML = '<div data-blok-table-row><div data-blok-table-cell data-blok-table-cell-row="0" data-blok-table-cell-col="0"></div></div>';
    document.body.append(grid);
    const selection = new TableCellSelection({ grid, i18n });

    cleanups.push(() => selection.destroy());
    selection.selectRow(0);
    grid.querySelector('[data-blok-table-selection-pill]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    expect(title()).toBe('Table');
  });

  it('the menu of a tab, with the name of the tab', async () => {
    windowIs(true);
    const holder = document.createElement('div');

    document.body.append(holder);
    const editor = new Blok({
      holder,
      tabSync: false,
      tools: { paragraph: Paragraph, tabs: TabsTool, tab: TabTool },
      data: { blocks: [
        { id: 'tabs', type: 'tabs', data: {}, content: ['t1'] },
        { id: 't1', type: 'tab', data: { title: 'Rye' }, parent: 'tabs', content: [] },
      ] },
    });

    cleanups.push(() => editor.destroy());
    await editor.isReady;
    await vi.waitFor(() => expect(holder.querySelector('[role="tab"]')).not.toBeNull());
    holder.querySelector('[role="tab"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(title()).toBe('Rye'));
  });

  it('the menu after a pasted link', () => {
    windowIs(true);
    openPaste(anchor);

    expect(title()).toBe('https://example.com/a');
  });

  it('a place to move something to, with its field', () => {
    windowIs(true);
    openPicker(true);

    expect(title()).toBe('Move to');
    expect(openSheet()?.querySelector('input')).not.toBeNull();
  });

  it('pages offered while a person writes stay beside the text', () => {
    windowIs(true);
    openPicker(false);

    expect(openSheet()).toBeNull();
    expect(document.querySelector('[data-blok-phone-card]')).not.toBeNull();
  });

  it('none of them in a wide window', () => {
    windowIs(false);
    openRowMenu();
    openPaste(anchor);
    openPicker(true);

    expect(openSheet()).toBeNull();
  });
});
