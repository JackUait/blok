/**
 * The database's ⋮⋮ menu is every block's ⋮⋮ menu: only its items differ, never its look.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const database = (): OutputBlockData[] => [
  { id: 'p-1', type: 'paragraph', data: { text: 'Every block has this menu.' } },
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha' } } },
] as OutputBlockData[];

const mount = async (page: Page): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:240px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, database());
  await expect(page.getByRole('grid')).toBeVisible();
};

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

/** The look of a ⋮⋮ menu: everything a reader sees that is not an item's own words or icon. */
const lookOf = async (page: Page): Promise<Record<string, string>> => {
  const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

  await expect(menu).toBeVisible();
  await settle(page);

  return menu.evaluate((el) => {
    const read = (node: Element | null, props: string[], pseudo?: string): string => {
      if (node === null) return 'missing';
      const style = getComputedStyle(node, pseudo);

      return props.map((prop) => `${prop}=${style.getPropertyValue(prop)}`).join(' ');
    };
    const row = el.querySelector('[data-blok-popover-item]');
    const footer = el.querySelector('[data-edit-meta-label]');

    return {
      card: read(el, ['width', 'border-radius', 'padding-left', 'padding-right']),
      field: read(el.querySelector('[data-blok-field="search"]'), ['height', 'font-size', 'padding-left', 'background-color', 'border-radius']),
      glyph: read(el.querySelector('[data-blok-field="search"]'), ['display'], '::before'),
      row: read(row, ['height', 'padding-left', 'padding-right', 'margin-bottom']),
      label: read(row?.querySelector('[data-blok-popover-item-title]') ?? null, ['font-size', 'font-weight', 'color']),
      icon: read(row?.querySelector('[data-blok-popover-item-icon]') ?? null, ['width', 'margin-left', 'margin-right', 'color']),
      separator: read(el.querySelector('[role="separator"]'), ['margin-left', 'padding-top', 'padding-bottom']),
      footer: read(footer, ['display', 'font-size', 'color']),
    };
  });
};

test('the database ⋮⋮ menu looks like every block\'s ⋮⋮ menu', async ({ page }) => {
  await page.getByText('Every block has this menu.').click();
  await page.getByTestId('settings-toggler').first().click();
  const paragraph = await lookOf(page);

  await page.keyboard.press('Escape');
  await page.locator('[data-blok-database-title]').hover();
  await page.getByTestId('settings-toggler').first().click();

  expect(await lookOf(page)).toEqual(paragraph);
});
