/**
 * Shared openers and parts for the menu geometry registry.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import type { MenuParts } from '../menu-geometry-check';
import type { GapOptions } from '../menu-gap-check';

export interface MenuSurface {
  id: string;
  /** The files that build this menu, from the repo root. */
  source: string[];
  /** Opens the menu on a fresh test page and returns its card. */
  open: (page: Page) => Promise<Locator>;
  parts: MenuParts;
  /** How the gap rules read this menu (CLAUDE.md "Menu gap rules"). Default: a menu. */
  gaps?: GapOptions;
  /** Set while another lane owns the menu's look. Says who and why. */
  pending?: string;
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

export const para = (text: string): OutputBlockData[] => [{ type: 'paragraph', data: { text } }];
export const editable = (page: Page): Locator => page.locator('[data-blok-element-content] [contenteditable="true"]').first();
export const openedPopover = (page: Page): Locator => page.locator('[data-blok-popover-opened] [data-blok-popover-container]:visible').last();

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

export const blockMenu = async (page: Page): Promise<Locator> => {
  await mountBlocks(page, para('Every block has this menu.'));
  const text = page.getByText('Every block has this menu.');

  await text.click();
  await text.hover();
  await page.getByTestId('settings-toggler').click();

  return page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();
};
export const blockSubmenu = async (page: Page, item: string): Promise<Locator> => {
  await blockMenu(page);
  await page.getByRole('menuitem', { name: item, exact: true }).click();

  return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');
};

export const TABLE: OutputBlockData[] = [{ type: 'table', data: { withHeadings: true, content: [['Name', 'Status', 'Notes'], ['Login', 'Done', 'Ships Friday'], ['Search', 'Doing', 'Needs review']] } }];
export const tableCell = (page: Page, row: number, col: number): Locator => page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);
export const tableGrip = async (page: Page, axis: 'row' | 'col'): Promise<Locator> => {
  await mountBlocks(page, TABLE);
  await tableCell(page, 1, 1).click();
  await page.locator(`[data-blok-table-grip-${axis}="1"]`).click();

  return openedPopover(page);
};

/** A shared color picker with named rows. The table's has two columns, the block menu's one. */
export const colorPicker = (prefix: string): MenuParts => ({
  rows: `[data-blok-testid="${prefix}-picker"] [data-blok-testid="${prefix}-title"] + div > button`,
  icon: `:scope > [data-blok-testid="${prefix}-tile"]`,
  label: `:scope > [data-blok-testid="${prefix}-name"]`,
  texts: `[data-blok-testid="${prefix}-title"]`,
  columns: true,
});

/** The page picker ("@", Link to page, Move to). */
export const PAGE_PICKER: MenuParts = {
  rows: '[data-blok-testid="page-picker-option"], [data-blok-testid^="page-picker-new"]',
  icon: ':scope > [data-blok-page-picker-icon], :scope > [data-blok-testid="page-picker-option-icon"]',
  label: ':scope > div',
  lines: '[data-blok-testid="page-picker-separator"] > div',
  texts: '[data-blok-page-picker-section]',
  multiline: true,
};

export const selectWord = async (page: Page, text: string, start: number, end: number): Promise<void> => {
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
