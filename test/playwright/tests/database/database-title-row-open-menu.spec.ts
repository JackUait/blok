import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
  }
}

/** A one-view database: "+" and "⋯" share the title row and show on hover. */
const HOLDER_ID = 'blok';
const ROW = `${BLOK_INTERFACE_SELECTOR} [data-blok-database-title-row]`;

const blocks: OutputData['blocks'] = [{
  id: 'db-1',
  type: 'database',
  data: {
    title: 'Projects',
    // A title-only database hides Filter and Sort.
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 's', name: 'Notes', type: 'text', position: 'a1' }],
    views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], properties: [{ id: 't', visible: true, width: 280 }] }],
    activeViewId: 'v1',
  },
  content: [],
}];

const create = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    container.style.width = '1000px';
    document.body.appendChild(container);
    const blok = new window.Blok({
      holder,
      data: { blocks: blokBlocks },
      tools: {
        database: { class: window.BlokDatabase },
        'database-row': { class: window.BlokDatabaseRow },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
};

test.describe('Database — the title row keeps "+" and "⋯" while a menu is open', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 717 });
    await gotoTestPage(page);
    await create(page);
  });

  const plus = (page: Page) => page.locator(ROW).locator('[data-blok-database-add-view]');
  const more = (page: Page) => page.locator(ROW).locator('[data-blok-database-title-more]');
  const fill = (page: Page, which: 'plus' | 'more'): Promise<string> =>
    (which === 'plus' ? plus(page) : more(page)).evaluate((el) => getComputedStyle(el).backgroundColor);

  test('the "⋯" menu: both stay shown and "⋯" stays filled after the pointer leaves', async ({ page }) => {
    await more(page).click();
    await expect(page.getByText('Duplicate view')).toBeVisible();
    await page.mouse.move(1500, 700);

    await expect(more(page)).toHaveCSS('opacity', '1');
    await expect(plus(page)).toHaveCSS('opacity', '1');
    expect(await fill(page, 'more')).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('the "+" menu: both stay shown after the pointer leaves', async ({ page }) => {
    await plus(page).click();
    await expect(page.getByText('Add a new view')).toBeVisible();
    await page.mouse.move(1500, 700);

    await expect(plus(page)).toHaveCSS('opacity', '1');
    await expect(more(page)).toHaveCSS('opacity', '1');
    expect(await fill(page, 'plus')).not.toBe('rgba(0, 0, 0, 0)');
    expect(await fill(page, 'more')).toBe('rgba(0, 0, 0, 0)');
  });

  test('"+" and "⋯" are drawn at the toolbar icons\' size, so their lines are as heavy', async ({ page }) => {
    const width = (selector: string): Promise<number> =>
      page.locator(ROW).locator(selector).first().evaluate((el) => el.getBoundingClientRect().width);

    await page.locator(ROW).hover();
    await expect(page.locator(ROW).getByTestId('database-toolbar-sort')).toBeVisible();
    const toolbar = await width('[data-blok-testid="database-toolbar-sort"] svg');

    expect(toolbar).toBe(20);
    expect(await width('[data-blok-database-add-view] svg')).toBe(toolbar);
    expect(await width('[data-blok-database-title-more] svg')).toBe(toolbar);
  });

  test('with no menu open, both hide when the pointer leaves', async ({ page }) => {
    await page.locator(ROW).hover();
    await page.mouse.move(1500, 700);

    await expect(more(page)).toHaveCSS('opacity', '0');
    await expect(plus(page)).toHaveCSS('opacity', '0');
  });
});
