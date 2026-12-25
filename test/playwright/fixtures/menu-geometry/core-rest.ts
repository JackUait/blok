/**
 * Core menus with their own rows: link card, Ask AI, find, paste, tabs, code, audio, pickers.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import type { MenuSurface } from './helpers';
import { POPOVER, PAGE_PICKER, colorPicker, editable, mountBlocks, openedPopover, para, selectWord, TABLE, tableCell } from './helpers';

// Not `process.platform`: the playground's Menus page runs these openers in a browser.
const MOD = 'ControlOrMeta';

/** The shared popover, with the "✓" a picked row ends on. */
const POPOVER_CHECKED = {
  ...POPOVER,
  trailing: `${POPOVER.trailing ?? ''}, :scope > [data-blok-testid="popover-item-trailing-icon"]`,
};

type Extra = 'assistant' | 'page-link';

/** Mounts an editor with a config `mountBlocks` has no switch for. */
const mountWith = async (page: Page, blocks: OutputBlockData[], extra: Extra): Promise<void> => {
  await page.evaluate(async ({ input, kind }) => {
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
    holder.style.cssText = 'max-width:650px;margin:200px auto 0';
    document.body.appendChild(holder);
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', path: ['Work', 'Team'] },
      { pageId: 'notes', title: 'Meeting notes', path: ['Work'] },
    ];
    const pageConfig = {
      search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
      resolve: (pageId: string) => pages.find((p) => p.pageId === pageId) ?? null,
    };
    const config: Record<string, unknown> = { holder, data: { blocks: input } };

    if (kind === 'assistant') {
      config.agent = {
        assistant: {
          name: 'Claude',
          thinking: { levels: ['low', 'medium', 'high'], default: 'low' },
          model: () => new Promise(() => undefined),
        },
      };
    }
    if (kind === 'page-link') {
      // The page sets it, so the Menus page gets the same build as Blok itself.
      const PageLink = (window as unknown as { BlokPageLink: unknown }).BlokPageLink;

      config.tools = {
        page: { class: win.defaultBlockTools.page.class, config: pageConfig },
        'page-link': { class: PageLink, config: pageConfig },
      };
    }
    win.blokInstance = new win.Blok(config);
    await win.blokInstance.isReady;
  }, { input: blocks, kind: extra });
};

/** A read-only page with one video, right-clicked near its top-left corner. Returns the card. */
const videoContextMenu = async (page: Page): Promise<Locator> => {
  await page.evaluate(async () => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:650px;margin:200px auto 0';
    document.body.appendChild(holder);
    const url = `${location.origin}/public/samples/big-buck-bunny.mp4`;

    win.blokInstance = new win.Blok({ holder, readOnly: true, data: { blocks: [{ type: 'video', data: { url } }] } });
    await win.blokInstance.isReady;
  });
  const video = page.getByTestId('video-player');

  await video.waitFor();
  await video.click({ button: 'right', position: { x: 40, y: 30 } });

  return page.locator('[data-role="video-menu"]');
};

/** The video right-click card: rows are buttons with a lead icon box, a label, then a switch or "›". */
const VIDEO_CONTEXT_MENU = {
  rows: '[data-action]',
  icon: ':scope > span[aria-hidden="true"]:first-child',
  label: ':scope > span:not([aria-hidden])',
  trailing: ':scope > span[aria-hidden="true"]:not(:first-child)',
  lines: '[role="separator"]',
  texts: '[role="group"] > div > span:first-child',
};

/** Opens a block's ⋮⋮ menu by hovering `target`, then one of its submenus. */
const toolSubmenu = async (page: Page, blocks: OutputBlockData[], target: (page: Page) => Locator, item: string): Promise<Locator> => {
  await mountBlocks(page, blocks);
  const block = target(page);

  await block.hover();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();

  return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');
};

const MOVE_DOC: OutputBlockData[] = [
  { id: 'p-a', type: 'paragraph', data: { text: 'Move this paragraph' } },
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
      views: [{ id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
      activeViewId: 'view-1',
    },
    content: ['row-1', 'row-2'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Card one', properties: { 'prop-title': 'Card one' } } },
  { id: 'row-2', type: 'database-row', parent: 'db-1', data: { position: 'a1', title: 'Card two', properties: { 'prop-title': 'Card two' } } },
];

const TABS: OutputBlockData[] = [
  { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: ['p1'] },
  { id: 'p1', type: 'paragraph', data: { text: 'Alpha body' }, parent: 't1' },
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: ['p2'] },
  { id: 'p2', type: 'paragraph', data: { text: 'Beta body' }, parent: 't2' },
];

const pasteText = async (target: Locator, text: string): Promise<void> => {
  await target.evaluate((element, value) => {
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: (type: string): string => (type === 'text/plain' ? value : ''), types: ['text/plain'] },
    });

    element.dispatchEvent(event);
  }, text);
};

export const CORE_REST: MenuSurface[] = [
  {
    id: 'find-options',
    source: ['src/components/modules/find/find-bar.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Find a word here'));
      await editable(page).click();
      await page.keyboard.press('ControlOrMeta+f');
      await page.getByTestId('find-options').click();

      return page.locator('[data-blok-popover][data-blok-find-options-menu] [data-blok-popover-container]');
    },
    parts: POPOVER,
  },
  {
    id: 'paste-url-menu',
    source: ['src/tools/link/paste-menu/controller.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''));
      await editable(page).click();
      await pasteText(editable(page), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      await page.locator('[data-blok-item-name="paste-menu-embed"]').waitFor();

      return page.locator('[data-blok-popover]:has([data-blok-item-name^="paste-menu-"]) [data-blok-popover-container]').last();
    },
    parts: POPOVER,
  },
  {
    id: 'code-lang-picker',
    source: ['src/tools/code/index.ts', 'src/tools/code/language-picker.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'code', data: { code: 'const a = 1;', language: 'javascript' } }]);
      await page.getByTestId('code-content').hover();
      await page.getByTestId('code-language-btn').click();
      await page.locator('[data-blok-item-name="javascript"] [data-blok-testid="code-language-badge"] svg').waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-testid="code-language-badge"])').last();
    },
    parts: {
      ...POPOVER_CHECKED,
      texts: `${POPOVER.texts ?? ''}, :scope > [data-blok-popover-items] > [data-blok-popover-item-html] > [data-blok-code-language-section] > [data-label]`,
    },
  },
  {
    id: 'tabs-tab-menu',
    source: ['src/tools/tabs/index.ts'],
    open: async (page) => {
      await mountBlocks(page, TABS);
      await page.getByRole('tab', { name: 'Alpha', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Rename' }).waitFor();

      return page.locator('[data-blok-popover-dense] [data-blok-popover-container]').last();
    },
    parts: POPOVER,
  },
  {
    id: 'ai-thinking-menu',
    source: ['src/components/modules/assistant/assistant-bar.ts'],
    open: async (page) => {
      await mountWith(page, para('Ask about this'), 'assistant');
      await page.getByText('Ask about this').click();
      await page.keyboard.press(`${MOD}+KeyJ`);
      await page.getByTestId('assistant-thinking').click();
      await page.getByRole('menuitemradio', { name: 'Low' }).waitFor();
      // The bar's endless animations (the shine, Blok's ink) never end, and the law waits for every animation to end.
      await page.evaluate(() => document.getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations === Infinity)
        .forEach((animation) => animation.cancel()));

      return page.locator('[data-blok-popover][data-blok-assistant-thinking-menu] [data-blok-popover-container]');
    },
    parts: POPOVER_CHECKED,
  },
  {
    id: 'quote-size',
    source: ['src/tools/quote/index.ts'],
    open: (page) => toolSubmenu(page, [{ type: 'quote', data: { text: 'A quote to size', size: 'default' } }], (p) => p.getByText('A quote to size'), 'Quote size'),
    parts: POPOVER,
  },
  {
    id: 'image-alignment',
    source: ['src/tools/image/index.ts'],
    open: (page) => toolSubmenu(
      page,
      [{ type: 'image', data: { url: 'http://127.0.0.1:4444/test/playwright/fixtures/image/shot.png' } }],
      (p) => p.locator('[data-blok-tool="image"] img').first(),
      'Alignment'
    ),
    parts: POPOVER,
  },
  {
    // Blok's own media rows, folded under "More options ›" (selection lab RULES M7, M8).
    id: 'block-menu-more-options',
    source: ['src/components/modules/toolbar/block-menu-frame.ts'],
    open: (page) => toolSubmenu(
      page,
      [{ type: 'video', data: { url: 'http://127.0.0.1:4444/test/playwright/fixtures/video/clip.webm' } }],
      (p) => p.locator('[data-blok-tool="video"]').first(),
      'More options'
    ),
    parts: POPOVER,
  },
  {
    id: 'move-to',
    source: ['src/components/modules/toolbar/move-to.ts'],
    open: async (page) => {
      await mountBlocks(page, MOVE_DOC);
      const text = page.getByText('Move this paragraph');

      await text.click();
      await text.hover();
      await page.getByTestId('settings-toggler').click();
      await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
      await page.getByRole('listbox', { name: 'Move to' }).getByRole('option').first().waitFor();

      return openedPopover(page);
    },
    parts: { ...PAGE_PICKER, field: '[data-blok-testid="popover-search-field"]' },
  },
  {
    id: 'link-to-page',
    source: ['src/tools/page-link/index.ts'],
    open: async (page) => {
      await mountWith(page, para(''), 'page-link');
      await editable(page).click();
      await page.keyboard.type('/link');
      await page.getByRole('option', { name: 'Link to page' }).waitFor();
      await page.keyboard.press('Enter');
      await page.getByTestId('page-picker-option').first().waitFor();

      return openedPopover(page);
    },
    parts: PAGE_PICKER,
  },
  {
    // A titled menu: "Callout" under the search field, then Turn into, Color, Edit icon.
    id: 'callout-block-menu',
    source: ['src/tools/callout/index.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'callout', data: { emoji: '💡', color: 'default' } }]);
      const child = page.locator('[data-blok-tool="callout"] [data-blok-component="paragraph"] [contenteditable]').first();

      await child.click();
      await page.locator('[data-blok-tool="callout"]').first().hover();
      await page.getByTestId('settings-toggler').click();

      return page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();
    },
    parts: POPOVER,
  },
  {
    id: 'callout-color-picker',
    source: ['src/tools/callout/index.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'callout', data: { emoji: '💡', color: 'default' } }]);
      const child = page.locator('[data-blok-tool="callout"] [data-blok-component="paragraph"] [contenteditable]').first();

      await child.click();
      await page.locator('[data-blok-tool="callout"]').first().hover();
      await page.getByTestId('settings-toggler').click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).click();

      return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').getByTestId('popover-container');
    },
    parts: { ...colorPicker('callout-color'), columns: false },
  },
  {
    id: 'cell-color-picker',
    source: ['src/tools/table/table-cell-color-picker.ts'],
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
      await page.getByRole('menuitem', { name: 'Color' }).hover();
      await page.getByTestId('cell-color-picker').waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-testid="cell-color-picker"])').last();
    },
    parts: colorPicker('cell-color'),
  },
  {
    id: 'inline-link-card',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Link this word'));
      await selectWord(page, 'Link this word', 5, 9);
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
      await page.locator('[data-link-kind-row], [data-link-recent-row]').first().waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-link-options] [role="option"]',
      icon: ':scope > [aria-hidden="true"]:first-child',
      label: ':scope > span:not([aria-hidden]) > :first-child',
      field: '[data-blok-testid="inline-tool-input"]',
      texts: '[data-link-options] [data-link-group] > div:first-child:not(:last-child)',
      multiline: true,
    },
  },
  {
    id: 'inline-link-card-headings',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await mountBlocks(page, [
        { type: 'header', data: { text: 'Overview', level: 2 } },
        { type: 'header', data: { text: 'Next steps', level: 2 } },
        { type: 'paragraph', data: { text: 'Link this word' } },
      ]);
      await selectWord(page, 'Link this word', 5, 9);
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
      await page.locator('[data-link-heading-row]').first().waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-link-options] [role="option"]',
      label: ':scope > span:not([aria-hidden]) > :first-child',
      trailing: ':scope > [data-link-heading-tag]',
      field: '[data-blok-testid="inline-tool-input"]',
      texts: '[data-link-options] [data-link-group] > div:first-child:not(:last-child)',
    },
  },
  {
    id: 'inline-link-card-typed',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Link this word'));
      await selectWord(page, 'Link this word', 5, 9);
      await page.keyboard.press(`${MOD}+k`);
      await page.getByTestId('inline-tool-input').fill('example.com');
      await page.locator('[data-link-suggestion-row]').waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-link-suggestion-row]',
      icon: ':scope > [data-link-suggestion-icon]',
      label: '[data-link-suggestion-url]',
      field: '[data-blok-testid="inline-tool-input"]',
      multiline: true,
    },
  },
  {
    id: 'inline-link-card-cmdk',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await mountBlocks(page, [
        { type: 'header', data: { text: 'Overview', level: 2 } },
        { type: 'header', data: { text: 'Next steps', level: 2 } },
        { type: 'paragraph', data: { text: 'Link this word' } },
      ]);
      await selectWord(page, 'Link this word', 5, 9);
      await page.keyboard.press(`${MOD}+k`);
      await page.locator('[data-link-heading-row]').first().waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-link-options] [role="option"]',
      label: ':scope > span:not([aria-hidden]) > :first-child',
      trailing: ':scope > [data-link-heading-tag]',
      field: '[data-blok-testid="inline-tool-input"]',
      texts: '[data-link-options] [data-link-group] > div:first-child:not(:last-child)',
    },
  },
  {
    id: 'inline-link-card-recents',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await page.evaluate(() => localStorage.setItem('blok-recent-links', JSON.stringify([{ url: 'https://example.com', title: 'Example', checked: true }])));
      await mountBlocks(page, [
        { type: 'header', data: { text: 'Overview', level: 2 } },
        { type: 'paragraph', data: { text: 'Link this word' } },
      ]);
      await selectWord(page, 'Link this word', 5, 9);
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
      await page.locator('[data-link-heading-row]').first().waitFor();
      await page.locator('[data-link-recent-row]').first().waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-link-options] [role="option"]',
      icon: ':scope > [aria-hidden="true"]:first-child',
      label: ':scope > span:not([aria-hidden]) > :first-child',
      field: '[data-blok-testid="inline-tool-input"]',
      texts: '[data-link-options] [data-link-group] > div:first-child:not(:last-child)',
      multiline: true,
    },
  },
  {
    id: 'inline-link-card-editing',
    source: ['src/components/inline-tools/inline-tool-link.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Edit <a href="https://example.com/">this link</a> now'));
      await page.getByText('this link', { exact: true }).evaluate((element) => {
        const range = document.createRange();

        range.selectNodeContents(element);
        (element.closest('[contenteditable]') as HTMLElement).focus();
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
      await page.getByTestId('inline-tool-remove-link').waitFor();

      return openedPopover(page);
    },
    parts: {
      rows: '[data-blok-testid="inline-tool-remove-link"]',
      icon: ':scope > span:first-child',
      label: ':scope > span:last-child',
      lines: '[data-blok-testid="inline-tool-link-divider"]',
      texts: '[data-blok-testid="inline-tool-url-label"], [data-blok-testid="inline-tool-title-label"]',
    },
  },
  {
    id: 'inline-ask-ai',
    source: ['src/components/inline-tools/inline-tool-ask-ai.ts'],
    open: async (page) => {
      await mountWith(page, para('Ask about this word'), 'assistant');
      await selectWord(page, 'Ask about this word', 10, 14);
      await page.locator('[data-blok-ask-ai-toggle]').click();
      await page.locator('[data-blok-ask-ai-skill]').first().waitFor();

      return page.getByTestId('inline-toolbar').locator('[data-blok-popover-container]').first();
    },
    parts: {
      rows: '[data-blok-ask-ai-open], [data-blok-ask-ai-skill]',
      icon: ':scope > [data-blok-ask-ai-glyph]',
      label: ':scope > [data-blok-ask-ai-label]',
      multiline: true,
    },
    pending: 'lead: the rows sit in the inline toolbar card, which pads 8px for its own buttons; plates on 4 need that card changed, which moves the toolbar.',
  },
  {
    id: 'video-context-menu',
    source: ['src/tools/video/context-menu.ts'],
    open: videoContextMenu,
    parts: VIDEO_CONTEXT_MENU,
  },
  {
    id: 'video-context-menu-stats',
    source: ['src/tools/video/context-menu.ts'],
    open: async (page) => {
      const card = await videoContextMenu(page);

      await card.locator('[data-action="stats"]').click();
      await card.locator('[data-action="stats-back"]').waitFor();
      // The card's height eases to the new page, then its inline height is dropped.
      await page.waitForFunction(() => document.querySelector('[data-role="video-menu"] > div')?.getAttribute('style') === '');

      return card;
    },
    parts: VIDEO_CONTEXT_MENU,
  },
];
