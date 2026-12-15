/**
 * Form toolbar buttons and the no-results buttons against Notion
 * (notion-motion.md Round 41 Part B). Reads getComputedStyle: the Share form
 * bug was a cascade loss that the stylesheet text alone does not show.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a1' },
];

const blocks = (activeViewId: string, search = false): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: SCHEMA,
      views: [
        {
          id: 'v-table',
          name: 'Table',
          type: 'table',
          position: 'a0',
          sorts: [],
          filters: search ? [] : [ { id: 'f1', propertyId: 'p-amount', operator: 'greater_than', value: 100 } ],
          visibleProperties: [],
        },
        {
          id: 'v-form',
          name: 'Form',
          type: 'form',
          position: 'a1',
          sorts: [],
          filters: [],
          visibleProperties: [],
          properties: [ { id: 'p-title', visible: true } ],
        },
      ],
      activeViewId,
    },
    content: [ 'r1' ],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-amount': 3 } } },
];

const mount = async (page: Page, activeViewId: string, search = false): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks(activeViewId, search));
};

/** A token's computed colour, read through a probe inside the editor. */
const token = (page: Page, name: string): Promise<string> => page.evaluate((variable) => {
  const probe = document.createElement('div');

  probe.style.color = `var(${variable})`;
  document.querySelector('[data-blok-interface]')?.appendChild(probe);
  const value = getComputedStyle(probe).color;

  probe.remove();

  return value;
}, name);

const byTestId = (page: Page, id: string): Locator => page.locator(`[data-blok-testid="${id}"]`);

test.beforeAll(ensureBlokBundleBuilt);

test.describe('form toolbar and no-results buttons (notion-motion.md Round 41)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 717 });
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('"Share form" is the blue filled button, white 14px 500 text', async ({ page }) => {
    await mount(page, 'v-form');
    const share = byTestId(page, 'database-toolbar-share-form');

    await expect(share).toBeVisible();
    await expect(share).toHaveCSS('background-color', await token(page, '--blok-blue-fill-button'));
    await expect(share).toHaveCSS('color', await token(page, '--blok-blue-text-on-accent'));
    await expect(share).toHaveCSS('font-weight', '500');
    await expect(share).toHaveCSS('height', '28px');
  });

  test('"Share form" stays blue while a key presses it', async ({ page }) => {
    await mount(page, 'v-form');
    const share = byTestId(page, 'database-toolbar-share-form');

    await share.focus();
    await page.keyboard.down('Space');
    const pressed = await page.evaluate(() => {
      const probe = document.createElement('div');

      // The press rule: the button's fill, 10 lightness toward contrast.
      probe.style.background = 'hsl(from var(--blok-blue-fill-button) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 10) / alpha)';
      document.querySelector('[data-blok-interface]')?.appendChild(probe);
      const value = getComputedStyle(probe).backgroundColor;

      probe.remove();

      return value;
    });

    await expect(share).toHaveCSS('background-color', pressed);
    await page.keyboard.up('Space');
  });

  test('"Preview" is a 28px bordered button with an eye and a label in primary ink', async ({ page }) => {
    await mount(page, 'v-form');
    const preview = byTestId(page, 'database-toolbar-preview-form');

    await expect(preview).toBeVisible();
    await expect(preview).toHaveText('Preview');
    await expect(preview).toHaveCSS('border-top-width', '1px');
    await expect(preview).toHaveCSS('border-top-style', 'solid');
    await expect(preview).toHaveCSS('border-top-color', await token(page, '--blok-line-overlay'));
    await expect(preview).toHaveCSS('color', await token(page, '--blok-text'));
    await expect(preview).toHaveCSS('height', '28px');
    const box = await preview.boundingBox();

    // Notion: 94 wide. Font metrics differ a little between the apps.
    expect(box?.width).toBeGreaterThan(88);
    expect(box?.width).toBeLessThan(100);
  });

  // notion-motion.md Round 61 §6 Form (r61-n-glance-form-builder.raw): the toolbar's last icon ends 6 before
  // Preview, Preview ends 6 before "Share form", and Share form ends at the toolbar's end.
  test('Preview sits 6 from the icons and from Share form, which ends the toolbar', async ({ page }) => {
    await mount(page, 'v-form');
    const toolbar = await page.locator('[data-blok-database-view-toolbar]').boundingBox();
    const settings = await byTestId(page, 'database-toolbar-settings').boundingBox();
    const preview = await byTestId(page, 'database-toolbar-preview-form').boundingBox();
    const share = await byTestId(page, 'database-toolbar-share-form').boundingBox();

    if (toolbar === null || settings === null || preview === null || share === null) throw new Error('no toolbar');
    expect(share.x + share.width).toBeCloseTo(toolbar.x + toolbar.width, 1);
    expect(share.x - (preview.x + preview.width)).toBeCloseTo(6, 1);
    expect(preview.x - (settings.x + settings.width)).toBeCloseTo(6, 1);
  });

  // Same raw: "Change" is 28 tall with no vertical padding and ends 18 inside the 600 access bar.
  test('the access bar\'s "Change" is 28 tall and ends 18 inside the bar', async ({ page }) => {
    await mount(page, 'v-form');
    const bar = await page.locator('[data-blok-database-form-access]').boundingBox();
    const change = byTestId(page, 'database-form-access-change');
    const box = await change.boundingBox();

    if (bar === null || box === null) throw new Error('no access bar');
    expect(box.height).toBeCloseTo(28, 1);
    expect(bar.x + bar.width - (box.x + box.width)).toBeCloseTo(18, 1);
    expect(box.y - bar.y).toBeCloseTo(10, 1);
    await expect(change).toHaveCSS('padding-top', '0px');
  });

  // "Form icon" and "Form cover" draw a 16 glyph 8 into the button, in the database's secondary ink.
  test('"Form icon" and "Form cover" carry a 16 glyph 8 in, in the database ink', async ({ page }) => {
    await mount(page, 'v-form');
    const ink = await token(page, '--blok-text-soft');

    for (const name of ['add-icon', 'add-cover']) {
      const button = page.locator(`[data-blok-database-form-header] [data-blok-page-${name}]`);
      const box = await button.boundingBox();
      const glyph = await button.evaluate((el) => {
        const rect = el.querySelector('svg')?.getBoundingClientRect();

        return rect === undefined ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      });

      if (box === null || glyph === null) throw new Error(`no ${name}`);
      expect(glyph.width).toBeCloseTo(16, 1);
      expect(glyph.x - box.x).toBeCloseTo(8, 1);
      expect(glyph.y + glyph.height / 2).toBeCloseTo(box.y + box.height / 2, 1);
      await expect(button).toHaveCSS('color', ink);
    }
  });

  test('Preview and Share form stay hidden on a table view', async ({ page }) => {
    await mount(page, 'v-table');

    await expect(byTestId(page, 'database-toolbar-preview-form')).toHaveCSS('display', 'none');
    await expect(byTestId(page, 'database-toolbar-share-form')).toHaveCSS('display', 'none');
  });

  test('no results: "Edit filters" carries a 16px filter icon and "+ New page" is bordered, 14px 500', async ({ page }) => {
    await mount(page, 'v-table');
    const empty = page.locator('[data-blok-database-table-empty]');
    const edit = empty.locator('[data-blok-database-table-edit-filters]');
    const add = empty.locator('[data-blok-database-table-add-row]');

    await expect(edit).toBeVisible();
    expect(await edit.evaluate((el) => el.querySelector('svg')?.getBoundingClientRect().width)).toBe(16);
    await expect(add).toHaveCSS('border-top-width', '1px');
    await expect(add).toHaveCSS('border-top-color', await token(page, '--blok-line-overlay'));
    await expect(add).toHaveCSS('font-size', '14px');
    await expect(add).toHaveCSS('font-weight', '500');
    await expect(add).toHaveCSS('height', '28px');
    await expect(add).toHaveCSS('color', await edit.evaluate((el) => getComputedStyle(el).color));
  });

  // notion-motion.md Round 86 §1 #13 (r86-n-noresults.raw): the buttons start 22 under the header, in a 72 tall block.
  test('no results: the buttons sit 22px under the header in a 72px block', async ({ page }) => {
    await mount(page, 'v-table');
    const empty = page.locator('[data-blok-database-table-empty]');
    const header = await page.locator('[data-blok-database-table-header]').first().boundingBox();
    const block = await empty.boundingBox();
    const edit = await empty.locator('[data-blok-database-table-edit-filters]').boundingBox();
    const add = await empty.locator('[data-blok-database-table-add-row]').boundingBox();

    if (header === null || block === null || edit === null || add === null) throw new Error('no box');
    expect(edit.y - (header.y + header.height)).toBe(22);
    expect(add.y).toBe(edit.y);
    expect(block.height).toBe(72);
  });

  test('the table body\'s "+ New page" row stays borderless', async ({ page }) => {
    await mount(page, 'v-table', true);
    const add = page.locator('[data-blok-database-table-add-row]').first();

    await expect(add).toBeVisible();
    await expect(add).toHaveCSS('border-top-width', '0px');
    await expect(add).toHaveCSS('font-weight', '400');
  });
});
