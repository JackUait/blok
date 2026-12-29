// spec: the line between two cover buttons is drawn on the same buttons as "button + button" would draw it
import type { Browser, Page } from '@playwright/test';

import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { PHONE } from '../helpers/touch';

/**
 * The sheets say `button:not(:first-child)`: a pair that starts at a bare tag
 * restyles the page (sibling-subject-invalidation-law). The two pick the same
 * buttons only while a group holds nothing but buttons. A label or an icon put
 * in a group needs an attribute of its own.
 */
const PAGE_GROUP = '[data-blok-page-cover-controls]';
const ROW_GROUP = '[data-blok-database-drawer-cover-controls]';
const COVER = '/test/playwright/fixtures/image/shot.png';

const SCREENS = [
  { name: 'desktop', device: { viewport: { width: 1400, height: 900 } } },
  { name: 'phone', device: PHONE },
];

/** How many buttons get the line, and whether both ways of asking name the same ones. */
const lines = (page: Page, group: string): Promise<{ groups: number; lines: number; same: boolean }> => page.evaluate((selector) => {
  const pairs = [...document.querySelectorAll(`${selector} > button + button`)];
  const notFirst = [...document.querySelectorAll(`${selector} > button:not(:first-child)`)];

  return {
    groups: document.querySelectorAll(selector).length,
    lines: notFirst.length,
    same: pairs.length === notFirst.length && pairs.every((element, index) => element === notFirst[index]),
  };
}, group);

const mount = async (page: Page, data: OutputData, direction: 'ltr' | 'rtl', readOnly = false): Promise<void> => {
  await page.evaluate(async (config) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, pageTitle: { cover: true }, ...config });
    await window.blokInstance.isReady;
  }, { data, readOnly, i18n: { direction } });
};

const BODY = [{ id: 'p', type: 'paragraph', data: { text: 'Body' } }];
const withCover = (cover: OutputData['cover']): OutputData => ({ title: 'Plans', cover, blocks: BODY });
const ROW_PAGE: OutputData = {
  blocks: [
    {
      id: 'db',
      type: 'database',
      data: {
        schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
        views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
        activeViewId: 'v',
      },
      content: ['r'],
    },
    { id: 'r', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'p-title': 'Alpha' }, cover: COVER } },
  ],
};

const openPage = async (browser: Browser, device: (typeof SCREENS)[number]['device']): Promise<Page> => {
  const page = await (await browser.newContext(device)).newPage();

  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  return page;
};

/** A plain click: on a phone the controls show without a hover. */
const click = (page: Page, selector: string): Promise<void> => page.locator(selector).first().evaluate((element: HTMLElement) => element.click());

test.beforeAll(ensureBlokBundleBuilt);

for (const { name, device } of SCREENS) {
  for (const direction of ['ltr', 'rtl'] as const) {
    test(`the page's cover, ${name}, ${direction}`, async ({ browser }) => {
      const page = await openPage(browser, device);

      await mount(page, withCover({ type: 'image', url: COVER }), direction);
      expect(await lines(page, PAGE_GROUP), 'Change and Reposition').toEqual({ groups: 1, lines: 1, same: true });

      await click(page, '[data-blok-testid="page-cover-change"]');
      await expect(page.getByTestId('page-cover-picker')).toBeVisible();
      expect(await lines(page, PAGE_GROUP), 'with the picker open').toEqual({ groups: 1, lines: 1, same: true });
      await click(page, '[data-blok-testid="page-cover-change"]');

      await click(page, '[data-blok-testid="page-cover-reposition"]');
      await expect(page.getByTestId('page-cover-save-position')).toHaveCount(1);
      expect(await lines(page, PAGE_GROUP), 'Save and Cancel').toEqual({ groups: 1, lines: 1, same: true });
      await click(page, '[data-blok-testid="page-cover-cancel-position"]');
      await expect(page.getByTestId('page-cover-reposition')).toHaveCount(1);
      expect(await lines(page, PAGE_GROUP), 'after Cancel').toEqual({ groups: 1, lines: 1, same: true });

      await mount(page, withCover({ type: 'gallery', id: 'red' }), direction);
      expect(await lines(page, PAGE_GROUP), 'a gallery cover has Change alone').toEqual({ groups: 1, lines: 0, same: true });

      await mount(page, withCover({ type: 'image', url: COVER }), direction, true);
      await expect(page.getByTestId('page-cover')).toHaveCount(1);
      expect(await lines(page, PAGE_GROUP), 'read-only').toEqual({ groups: 0, lines: 0, same: true });
      await page.context().close();
    });

    test(`a database page's cover, ${name}, ${direction}`, async ({ browser }) => {
      const page = await openPage(browser, device);
      const openRow = async (): Promise<void> => {
        await click(page, '[data-row-id="r"] [data-blok-database-table-open]');
        await expect(page.locator('[data-blok-database-drawer-cover]')).toHaveCount(1);
      };

      await mount(page, ROW_PAGE, direction);
      await openRow();
      expect(await lines(page, ROW_GROUP), 'Change, Reposition and Download').toEqual({ groups: 1, lines: 2, same: true });

      await click(page, '[data-blok-database-drawer-change-cover]');
      await expect(page.locator('[data-role="audio-cover-picker"]')).toHaveCount(1);
      expect(await lines(page, ROW_GROUP), 'with the picker open').toEqual({ groups: 1, lines: 2, same: true });

      await click(page, '[data-blok-database-drawer-reposition-cover]');
      await expect(page.locator('[data-blok-database-drawer-cover-repositioning]')).toHaveCount(1);
      expect(await lines(page, ROW_GROUP), 'Save and Cancel').toEqual({ groups: 1, lines: 1, same: true });
      await click(page, '[data-blok-database-drawer-cancel-cover-position]');
      await expect(page.locator('[data-blok-database-drawer-cover-repositioning]')).toHaveCount(0);
      expect(await lines(page, ROW_GROUP), 'after Cancel').toEqual({ groups: 1, lines: 2, same: true });

      await mount(page, ROW_PAGE, direction, true);
      await openRow();
      expect(await lines(page, ROW_GROUP), 'read-only').toEqual({ groups: 0, lines: 0, same: true });
      await page.context().close();
    });
  }
}
