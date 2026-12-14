/**
 * The breadcrumb's menus: the block's "…" list and the standalone bar's hover navigator.
 */
import type { Locator, Page } from '@playwright/test';

import type { MenuSurface } from './helpers';
import type { MenuParts } from '../menu-geometry-check';

/**
 * Rows after a "↳" put their icon on 38 and their label on 66: Notion's own nesting mark,
 * kept by the USER (2026-12-14). Only the rows without it are held to 12 and 40.
 */
const PAGE_MENU: MenuParts = {
  rows: '[data-blok-page-menu-row], [data-blok-page-menu-more]',
  icon: ':scope:not(:has(> [data-blok-page-menu-arrow])) > [data-blok-page-menu-icon]',
  label: ':scope:not(:has(> [data-blok-page-menu-arrow])) > :is([data-blok-page-menu-title])',
  trailing: ':scope > [data-blok-page-menu-chevron]',
  texts: '[data-blok-page-menu-label] > span',
};

const pages = (count: number): Array<{ pageId: string; title: string }> =>
  Array.from({ length: count }, (_, index) => ({ pageId: `p${index + 1}`, title: `Page ${index + 1}` }));

/** The block, under a 7-page trail, with its "…" list open. */
const openHiddenPages = async (page: Page): Promise<Locator> => {
  await page.evaluate(async (trail) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      BlokBreadcrumb: unknown;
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
    win.blokInstance = new win.Blok({
      holder,
      tools: { breadcrumb: { class: win.BlokBreadcrumb, config: { trail: () => trail, href: (id: string) => `#${id}` } } },
      data: { blocks: [{ type: 'breadcrumb', data: {} }] },
    });
    await win.blokInstance.isReady;
  }, pages(7));
  await page.locator('[data-blok-crumb-more]').click();

  return page.locator('[data-blok-page-menu]').last();
};

/** The standalone bar, with its first crumb's menu open and, with `deeper`, its first row's children. */
const openNavigator = async (page: Page, deeper: boolean | 'views'): Promise<Locator> => {
  await page.evaluate(() => {
    const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown };
    const tree: Record<string, Array<{ pageId: string; title: string; hasChildren?: boolean; icon?: { type: 'emoji'; value: string }; views?: Array<{ viewId: string; name: string; type: string }> }>> = {
      root: [
        { pageId: 'home', title: 'Home', hasChildren: true, icon: { type: 'emoji', value: '🏠' } },
        { pageId: 'notes', title: 'Meeting notes' },
        { pageId: 'roadmap', title: 'Roadmap', hasChildren: true },
        { pageId: 'docs', title: 'Docs' },
        { pageId: 'wiki', title: 'Wiki' },
        { pageId: 'archive', title: 'Archive' },
        { pageId: 'drafts', title: 'Drafts' },
        { pageId: 'tasks', title: 'Tasks', views: [{ viewId: 'v1', name: 'Table', type: 'table' }, { viewId: 'v2', name: 'Board', type: 'board' }] },
      ],
      home: [{ pageId: 'plans', title: 'Plans', hasChildren: true }, { pageId: 'ideas', title: 'Ideas' }],
    };

    document.getElementById('bc-bar')?.remove();
    const holder = document.createElement('div');

    holder.id = 'bc-bar';
    holder.setAttribute('data-blok-testid', 'bc-bar');
    holder.style.cssText = 'position:fixed;top:10px;left:42px';
    document.body.appendChild(holder);
    new win.BlokBreadcrumbs({
      holder,
      trail: [{ pageId: 'home', title: 'Home', icon: { type: 'emoji', value: '🏠' } }, { pageId: 'plans', title: 'Plans' }],
      pages: { children: async (id: string | null) => tree[id ?? 'root'] ?? [], href: (id: string) => `#${id}` },
      label: 'Private',
    });
  });
  await page.getByTestId('bc-bar').locator('[data-blok-crumb]').first().hover();
  const menus = page.locator('[data-blok-page-menu]');

  await menus.first().getByRole('menuitem').first().waitFor();
  if (!deeper) {
    return menus.first();
  }
  if (deeper === 'views') {
    // "Tasks" sits past the first 5 rows, behind "N more".
    await menus.first().locator('[data-blok-page-menu-more]').click();
  }
  await (deeper === 'views' ? menus.first().getByRole('menuitem', { name: 'Tasks' }) : menus.first().getByRole('menuitem').first()).hover();
  await menus.nth(1).getByRole('menuitem').first().waitFor();

  return menus.nth(1);
};

export const BREADCRUMB: MenuSurface[] = [
  { id: 'breadcrumb-hidden-pages', source: ['src/components/breadcrumbs/page-menu.ts', 'src/tools/breadcrumb/index.ts'], open: openHiddenPages, parts: PAGE_MENU },
  { id: 'breadcrumb-navigator', source: ['src/components/breadcrumbs/page-menu.ts', 'src/components/breadcrumbs/navigator.ts'], open: (page) => openNavigator(page, false), parts: PAGE_MENU },
  { id: 'breadcrumb-navigator-children', source: ['src/components/breadcrumbs/page-menu.ts', 'src/components/breadcrumbs/navigator.ts'], open: (page) => openNavigator(page, true), parts: PAGE_MENU },
  { id: 'breadcrumb-navigator-views', source: ['src/components/breadcrumbs/page-menu.ts', 'src/components/breadcrumbs/navigator.ts'], open: (page) => openNavigator(page, 'views'), parts: PAGE_MENU },
];
