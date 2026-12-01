/**
 * Every menu Blok ships, with how to open it and where its parts are.
 * `test/playwright/tests/ui/menu-geometry-law.spec.ts` checks each one against the menu geometry mantra.
 * `test/unit/architecture/menu-geometry-coverage-law.test.ts` reads `source` here: a file that builds a menu must be listed.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import type { MenuParts } from './menu-geometry-check';

export interface MenuSurface {
  id: string;
  /** The files that build this menu, from the repo root. */
  source: string[];
  /** Opens the menu on a fresh test page and returns its card. */
  open: (page: Page) => Promise<Locator>;
  parts: MenuParts;
  /** Set while another lane owns the menu's look. Says who and why. */
  pending?: string;
}

declare global {
  interface Window {
    blokInstance?: { destroy?: () => Promise<void> | void; isReady: Promise<void> };
  }
}

type Setup = 'plain' | 'pages';

export const mountBlocks = async (page: Page, blocks: OutputBlockData[], setup: Setup = 'plain', width = 650): Promise<void> => {
  await page.evaluate(async ({ input, kind, maxWidth }) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      defaultBlockTools: Record<string, { class: unknown }>;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = `max-width:${maxWidth}px;margin:200px auto 0`;
    document.body.appendChild(holder);
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', icon: { type: 'emoji' as const, value: '🗺️' } },
      { pageId: 'notes', title: 'Meeting notes', icon: { type: 'emoji' as const, value: '📝' } },
    ];
    const config = {
      search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
      resolve: (pageId: string) => pages.find((p) => p.pageId === pageId) ?? null,
      createFromMention: true,
      create: () => ({ pageId: 'created' }),
    };
    const tools: Record<string, unknown> = {};

    if (kind === 'pages') {
      tools.page = { class: win.defaultBlockTools.page.class, config };
    }
    win.blokInstance = new win.Blok({ holder, tools, data: { blocks: input } });
    await win.blokInstance.isReady;
  }, { input: blocks, kind: setup, maxWidth: width });
};

const para = (text: string): OutputBlockData[] => [{ type: 'paragraph', data: { text } }];
const editable = (page: Page): Locator => page.locator('[data-blok-element-content] [contenteditable="true"]').first();
const openedPopover = (page: Page): Locator => page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();

/** The shared popover's rows and parts. */
export const POPOVER: MenuParts = {
  rows: ':scope > [data-blok-popover-items] > [data-blok-popover-item]:not([data-blok-hidden]):not([data-blok-popover-item-html])',
  icon: ':scope > [data-blok-popover-item-icon]:not([data-blok-popover-item-icon-chevron-right])',
  label: ':scope > [data-blok-popover-item-title]',
  trailing: ':scope > [data-blok-popover-item-secondary-title], :scope > [data-blok-popover-item-icon-chevron-right]',
  lines: ':scope > [data-blok-popover-items] > [data-blok-popover-item-separator] [data-blok-popover-item-separator-line]',
  field: ':scope > [data-blok-testid="popover-search-field"]',
  texts: ':scope > [data-blok-popover-header] [data-blok-popover-header-text], :scope > [data-blok-popover-items] > :is([data-blok-promoted-group-label], [data-blok-top-level-group-label]), :scope > [data-blok-popover-items] > [data-blok-item-name="edit-metadata"] > div > :first-child',
};

const blockMenu = async (page: Page): Promise<Locator> => {
  await mountBlocks(page, para('Every block has this menu.'));
  const text = page.getByText('Every block has this menu.');

  await text.click();
  await text.hover();
  await page.getByTestId('settings-toggler').click();

  return page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();
};
const blockSubmenu = async (page: Page, item: string): Promise<Locator> => {
  await blockMenu(page);
  await page.getByRole('menuitem', { name: item, exact: true }).click();

  return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');
};

const TABLE: OutputBlockData[] = [{ type: 'table', data: { withHeadings: true, content: [['Name', 'Status', 'Notes'], ['Login', 'Done', 'Ships Friday'], ['Search', 'Doing', 'Needs review']] } }];
const tableCell = (page: Page, row: number, col: number): Locator => page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);
const tableGrip = async (page: Page, axis: 'row' | 'col'): Promise<Locator> => {
  await mountBlocks(page, TABLE);
  await tableCell(page, 1, 1).click();
  await page.locator(`[data-blok-table-grip-${axis}="1"]`).click();

  return openedPopover(page);
};

/** A shared color picker (block menu Color, inline color): two columns of tile rows. */
const colorPicker = (prefix: string): MenuParts => ({
  rows: `[data-blok-testid="${prefix}-picker"] [data-blok-testid="${prefix}-title"] + div > button`,
  icon: `:scope > [data-blok-testid="${prefix}-tile"]`,
  label: `:scope > [data-blok-testid="${prefix}-name"]`,
  texts: `[data-blok-testid="${prefix}-title"]`,
  columns: true,
});

/** The page picker ("@", Link to page, Move to). */
const PAGE_PICKER: MenuParts = {
  rows: '[data-blok-testid="page-picker-option"], [data-blok-testid^="page-picker-new"]',
  icon: ':scope > [data-blok-page-picker-icon], :scope > [data-blok-testid="page-picker-option-icon"]',
  label: ':scope > div',
  lines: '[data-blok-testid="page-picker-separator"] > div',
  texts: '[data-blok-page-picker-section]',
  multiline: true,
};

const selectWord = async (page: Page, text: string, start: number, end: number): Promise<void> => {
  await page.getByText(text, { exact: true }).evaluate((element, [from, to]) => {
    const node = element.firstChild;

    if (node === null) throw new Error('no text');
    const range = document.createRange();

    range.setStart(node, from);
    range.setEnd(node, to);
    (element as HTMLElement).focus();
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, [start, end]);
};

export const MENU_SURFACES: MenuSurface[] = [
  {
    id: 'block-menu',
    source: ['src/components/modules/toolbar/blockSettings.ts'],
    open: blockMenu,
    parts: POPOVER,
  },
  {
    id: 'block-menu-turn-into',
    source: ['src/components/utils/convert-menu.ts'],
    open: (page) => blockSubmenu(page, 'Turn into'),
    parts: POPOVER,
  },
  {
    id: 'toolbox',
    source: ['src/components/ui/toolbox.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''));
      await editable(page).click();
      await page.keyboard.type('/');

      return page.getByTestId('toolbox-popover').getByTestId('popover-container').first();
    },
    parts: POPOVER,
  },
  {
    id: 'table-column-menu',
    source: ['src/tools/table/table-row-col-popover.ts'],
    open: (page) => tableGrip(page, 'col'),
    parts: POPOVER,
  },
  {
    id: 'table-row-menu',
    source: ['src/tools/table/table-row-col-popover.ts'],
    open: (page) => tableGrip(page, 'row'),
    parts: POPOVER,
  },
  {
    id: 'block-menu-color',
    source: ['src/components/shared/color-picker.ts'],
    open: (page) => blockSubmenu(page, 'Color'),
    parts: colorPicker('block-color'),
  },
  {
    id: 'inline-color',
    source: ['src/components/shared/color-picker.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Color this word'));
      await selectWord(page, 'Color this word', 6, 10);
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="marker"]').click();

      return openedPopover(page);
    },
    parts: colorPicker('marker'),
  },
  {
    id: 'inline-turn-into',
    source: ['src/components/utils/convert-menu.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Turn this into a heading'));
      await selectWord(page, 'Turn this into a heading', 0, 4);
      await page.getByTestId('inline-toolbar').getByRole('menuitem', { name: 'Text', exact: true }).click();

      return page.getByTestId('popover-container').filter({ has: page.locator('[data-blok-convert-item]') }).last();
    },
    parts: POPOVER,
  },
  {
    id: 'at-menu',
    source: ['src/tools/page/page-picker.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''), 'pages');
      await editable(page).click();
      await page.keyboard.type('@');
      await page.getByTestId('page-picker-new-sub-page').waitFor();

      return openedPopover(page);
    },
    parts: PAGE_PICKER,
  },
  {
    id: 'table-cell-menu',
    source: ['src/tools/table/table-cell-selection.ts'],
    open: async (page) => {
      await mountBlocks(page, TABLE);
      const box = await tableCell(page, 1, 1).boundingBox();

      if (box === null) throw new Error('no cell');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const pill = page.locator('[data-blok-table-selection-pill]');
      const pillBox = await pill.boundingBox();

      if (pillBox === null) throw new Error('no pill');
      await page.mouse.move(pillBox.x + pillBox.width / 2, pillBox.y + pillBox.height / 2);
      await pill.click();

      return openedPopover(page);
    },
    parts: POPOVER,
  },
];
