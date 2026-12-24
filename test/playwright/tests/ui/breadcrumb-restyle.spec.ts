// spec: the breadcrumb's menus restyle their own cards, not the page under them
import type { Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/** A page that costs about 1,500 styles to restyle whole: 300 paragraphs under a folded breadcrumb. */
const mountLongPage = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void> };
      BlokBreadcrumb: unknown;
    };
    const holder = document.createElement('div');
    const trail = Array.from({ length: 7 }, (_, index) => ({ pageId: `p${index + 1}`, title: `Page ${index + 1}` }));
    const paragraphs = Array.from({ length: 300 }, (_, index) => ({ type: 'paragraph', data: { text: `Line ${index}` } }));

    holder.id = 'blok';
    document.body.append(holder);
    const blok = new win.Blok({
      holder,
      tools: { breadcrumb: { class: win.BlokBreadcrumb, config: { trail: () => trail, href: (id: string) => `#${id}` } } },
      data: { blocks: [{ type: 'breadcrumb', data: {} }, ...paragraphs] },
    });

    await blok.isReady;
  });
  await page.locator('[data-blok-crumb-more]').waitFor();
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const pageSize = (page: Page): Promise<number> => page.evaluate(() => document.querySelectorAll('*').length);

const menuRows = (page: Page): ReturnType<Page['getByRole']> => page.locator('[data-blok-page-menu]').getByRole('menuitem');

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('breadcrumb menus restyle', () => {
  test('opening the "…" list restyles a small part of the page', async ({ page }) => {
    await mountLongPage(page);
    // The editor builds its menus in idle time, after it is ready.
    await expect.poll(() => pageSize(page)).toBeGreaterThan(1500);
    const size = await pageSize(page);

    const styled = await countStyled(page, async () => {
      await page.locator('[data-blok-crumb-more]').click();
      await menuRows(page).first().waitFor();
      await settle(page);
    });

    expect(styled).toBeLessThan(size * 0.15);
  });

  test('an arrow key in the "…" list restyles no more than the card', async ({ page }) => {
    await mountLongPage(page);
    await page.locator('[data-blok-crumb-more]').click();
    await menuRows(page).first().waitFor();
    await settle(page);
    const card = await page.locator('[data-blok-page-menu]').evaluate((menu) => menu.querySelectorAll('*').length + 1);
    const styled = await countStyled(page, async () => {
      await page.keyboard.press('ArrowDown');
      await settle(page);
    });

    // Before the card owned its keys, the editor moved its current block too: 88 styles.
    expect(styled).toBeLessThanOrEqual(card);
  });

  test('a navigator card opening on hover restyles a small part of the page', async ({ page }) => {
    await mountLongPage(page);
    await page.evaluate(() => {
      const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown };
      const holder = document.createElement('div');
      const siblings = Array.from({ length: 7 }, (_, index) => ({ pageId: `s${index}`, title: `Sibling ${index}`, hasChildren: true }));

      holder.setAttribute('data-blok-testid', 'restyle-bar');
      holder.style.cssText = 'position:fixed;top:10px;left:42px';
      document.body.append(holder);
      new win.BlokBreadcrumbs({
        holder,
        trail: [{ pageId: 's0', title: 'Sibling 0' }, { pageId: 'leaf', title: 'Leaf' }],
        pages: { children: async (id: string | null) => (id === null ? siblings : [{ pageId: `${id}-a`, title: 'Child' }]) },
      });
    });
    const size = await pageSize(page);
    const styled = await countStyled(page, async () => {
      await page.getByTestId('restyle-bar').locator('[data-blok-crumb]').first().hover();
      await menuRows(page).first().waitFor();
      await settle(page);
    });

    expect(styled).toBeLessThan(size * 0.15);
  });
});
