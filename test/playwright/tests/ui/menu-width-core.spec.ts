/**
 * Menu width law, core editor menus: each menu is exactly menuWidth(id, locale) wide,
 * whatever its rows. Checked in English and in the locale where the menu is widest.
 */
import type { Locator, Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';
import en from '../../../../src/components/i18n/locales/en.json';
import { menuWidth, type MenuWidthId } from '../../../../src/components/utils/popover/menu-width';
import { MENU_WIDTH_OVERRIDES } from '../../../../src/components/utils/popover/menu-widths.generated';
import { MENU_SURFACES } from '../../fixtures/menu-geometry-surfaces';
import { mountBlocks, openedPopover, para, selectWord, TABLE, tableCell } from '../../fixtures/menu-geometry/helpers';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const RTL = new Set(['ar', 'dv', 'fa', 'he', 'ku', 'ps', 'sd', 'ug', 'ur', 'yi']);

/** The left-to-right locale where the menu is widest; ru when every locale has the English width. */
const widestLocale = (id: MenuWidthId): string => Object.keys(MENU_WIDTH_OVERRIDES)
  .filter((locale) => !RTL.has(locale))
  .reduce((best, locale) => (menuWidth(id, locale) > menuWidth(id, best) ? locale : best), 'ru');

/** Opens a block's ⋮⋮ menu by hovering `target`, then one of its submenus. */
/** Opens the block menu, then each named row in turn; returns the last submenu. */
const toolSubmenu = async (page: Page, blocks: OutputBlockData[], target: (page: Page) => Locator, ...items: string[]): Promise<Locator> => {
  await mountBlocks(page, blocks);
  await target(page).hover();
  await page.getByTestId('settings-toggler').click();
  for (const item of items) {
    await page.getByRole('menuitem', { name: item, exact: true }).click();
  }

  return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').last().getByTestId('popover-container').first();
};

const DATABASE: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
      views: [{ id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
      activeViewId: 'view-1',
    },
    content: ['row-1'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Card one', properties: { 'prop-title': 'Card one' } } },
] as OutputBlockData[];

/** Lane A menus the geometry registry does not open. */
const EXTRA: Partial<Record<MenuWidthId, (page: Page) => Promise<Locator>>> = {
  'block-menu-duplicate': (page) => toolSubmenu(page, DATABASE, (p) => p.locator('[data-blok-database-title]').first(), 'Duplicate'),
  'audio-alignment': (page) => toolSubmenu(
    page,
    [{ type: 'audio', data: { url: '/test/playwright/fixtures/audio/sample.mp3', title: 'Song' } }],
    (p) => p.locator('[data-blok-tool="audio"]'),
    // Alignment is one of Blok's own rows, under More options (selection lab RULES M7).
    'More options',
    'Alignment'
  ),
  'video-alignment': (page) => toolSubmenu(
    page,
    [{ type: 'video', data: { url: '/public/samples/big-buck-bunny.mp4', alignment: 'center' } }],
    (p) => p.locator('[data-blok-tool="video"]'),
    'More options',
    'Alignment'
  ),
  'table-text-size': (page) => toolSubmenu(page, TABLE, (p) => tableCell(p, 1, 1), 'More options', 'Text size'),
  'code-block-language': (page) => toolSubmenu(
    page,
    [{ type: 'code', data: { code: 'const a = 1;', language: 'javascript' } }],
    (p) => p.getByTestId('code-content'),
    'Language'
  ),
  'inline-toolbar': async (page) => {
    await mountBlocks(page, para('Bold this word'));
    await selectWord(page, 'Bold this word', 5, 9);

    return page.getByTestId('inline-toolbar').locator('[data-blok-popover-container]').first();
  },
  'inline-more': async (page) => {
    await page.evaluate(async () => {
      const win = window as unknown as Record<string, unknown> & {
        Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
        blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      };

      await win.blokInstance?.destroy?.();
      document.getElementById('blok')?.remove();
      const holder = document.createElement('div');

      holder.id = 'blok';
      holder.style.cssText = 'max-width:650px;margin:200px auto 0';
      document.body.appendChild(holder);
      const toolsUrl = '/dist/tools.mjs';
      const bundle = await import(toolsUrl) as Record<string, unknown>;

      win.blokInstance = new win.Blok({
        holder,
        tools: { supSub: { class: win.BlokSupSub }, equation: { class: bundle.Equation } },
        data: { blocks: [{ type: 'paragraph', data: { text: 'More on this word' } }] },
      });
      await win.blokInstance.isReady;
    });
    await selectWord(page, 'More on this word', 8, 12);
    await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="more"]').click();

    return openedPopover(page);
  },
};

const LANE_A: MenuWidthId[] = [
  'ai-thinking-menu', 'at-menu', 'audio-alignment', 'block-menu', 'block-menu-duplicate', 'block-menu-turn-into',
  'code-block-language', 'code-lang-picker', 'find-options', 'image-alignment', 'inline-link-card',
  'inline-link-card-editing', 'inline-link-card-headings', 'inline-link-card-typed', 'inline-more', 'inline-toolbar',
  'inline-turn-into', 'link-to-page', 'move-to', 'paste-url-menu', 'quote-size', 'table-cell-menu', 'table-column-menu',
  'table-row-menu', 'table-text-size', 'tabs-tab-menu', 'toolbox', 'video-alignment', 'video-context-menu',
];

const opener = (id: MenuWidthId): ((page: Page) => Promise<Locator>) => {
  const open = EXTRA[id] ?? MENU_SURFACES.find((surface) => surface.id === id)?.open;

  if (open === undefined) {
    throw new Error(`no opener for ${id}`);
  }

  return open;
};

/** Every editor the test mounts gets `locale`, with English strings so the openers find their rows. */
const useLocale = (page: Page, locale: string): Promise<void> => page.evaluate(({ code, messages }) => {
  type BlokClass = new (config: Record<string, unknown>) => Record<string, unknown>;
  const win = window as unknown as { Blok: BlokClass; __menuWidthBlok?: BlokClass };
  const Original = win.__menuWidthBlok ?? win.Blok;

  win.__menuWidthBlok = Original;
  win.Blok = class extends Original {
    constructor(config: Record<string, unknown>) {
      super({ ...config, i18n: { locale: code, direction: 'ltr', messages } });
    }
  };
}, { code: locale, messages: en });

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof (window as unknown as { Blok?: unknown }).Blok === 'function');
});

test.afterEach(async ({ page }) => {
  await page.evaluate(() => {
    const win = window as unknown as { Blok: unknown; __menuWidthBlok?: unknown };

    if (win.__menuWidthBlok !== undefined) {
      win.Blok = win.__menuWidthBlok;
      win.__menuWidthBlok = undefined;
    }
  });
});

for (const id of LANE_A) {
  for (const locale of ['en', widestLocale(id)]) {
    test(`${id} is ${menuWidth(id, locale)}px wide in ${locale}`, async ({ page }) => {
      await useLocale(page, locale);
      const card = await opener(id)(page);

      await expect(card).toBeVisible();
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
      const editorLocale = await page.evaluate(() => (window as unknown as { blokInstance?: { i18n?: { getLocale(): string } } }).blokInstance?.i18n?.getLocale());

      expect(editorLocale).toBe(locale);
      const width = await card.evaluate((element) => element.getBoundingClientRect().width);

      expect(Math.abs(width - menuWidth(id, locale))).toBeLessThanOrEqual(0.5);
    });
  }
}
