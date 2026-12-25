import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '../../../../types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
  }
}

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const openBlok = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (data) => {
    const holder = document.createElement('div');

    holder.style.padding = '160px 120px';
    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: data }, tools: {
      table: { class: window.defaultBlockTools.table.class },
      database: { class: window.BlokDatabase },
      'database-row': { class: window.BlokDatabaseRow },
    } });
    await window.blokInstance.isReady;
  }, blocks);
};

const hint = (page: Page): Locator => page.locator('[data-blok-testid="tooltip"][data-blok-shown="true"]');

const box = async (target: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('no box');

  return found;
};

test('a hint of the selection toolbar stands 6 above its button, two lines are 43.6 high', async ({ page }) => {
  await openBlok(page, [{ type: 'paragraph', data: { text: 'Boats in the harbour' } }]);
  await page.getByText('Boats in the harbour').selectText();
  const bold = page.locator('[data-blok-item-name="bold"]').first();

  await bold.hover();
  await expect(hint(page)).toBeVisible();
  const [control, bubble] = [await box(bold), await box(hint(page))];

  expect(Math.abs(control.y - (bubble.y + bubble.height) - 6)).toBeLessThanOrEqual(0.7);
  expect(Math.abs(bubble.height - 43.6)).toBeLessThanOrEqual(0.5);
});

test('the block type and the dots of the selection toolbar show no hint', async ({ page }) => {
  await page.clock.install();
  await openBlok(page, [{ type: 'paragraph', data: { text: 'Boats in the harbour' } }]);
  await page.getByText('Boats in the harbour').selectText();
  await page.locator('[data-blok-item-name="convert-to"]').first().hover();
  // Longer than any wait of a hint.
  await page.clock.runFor(900);
  await expect(hint(page)).toHaveCount(0);
});

// A bar shows only near its own edge; near both edges the row bar would hide the column bar.
for (const [name, attribute, across, down] of [['row', 'data-blok-table-add-row', 0.5, 1], ['column', 'data-blok-table-add-col', 1, 0.5]] as const) {
  test(`the table's add ${name} bar shows its hint at once, 6 under the bar`, async ({ page }) => {
    await openBlok(page, [{ type: 'table', data: { withHeadings: false, content: [['a', 'b'], ['c', 'd']] } }]);
    const strip = page.locator(`[${attribute}]`);

    const table = await box(page.locator('[data-blok-tool="table"]'));

    await page.mouse.move(table.x + table.width * across - 10, table.y + table.height * down - 10);
    await strip.hover();
    await expect(hint(page)).toBeVisible();
    // The bar is the strip's one child; the strip around it is only room for the pointer.
    const barEnd = await strip.evaluate((element) => element.firstElementChild?.getBoundingClientRect().bottom ?? NaN);
    const bubble = await box(hint(page));

    expect(Math.abs(bubble.y - barEnd - 6)).toBeLessThanOrEqual(0.7);
  });
}

test('a hint has a 6 corner, also with two lines', async ({ page }) => {
  await openBlok(page, [{ type: 'paragraph', data: { text: 'Boats in the harbour' } }]);
  await page.getByText('Boats in the harbour').selectText();
  await page.locator('[data-blok-item-name="bold"]').first().hover();
  await expect(hint(page)).toBeVisible();
  await expect(hint(page)).toHaveCSS('border-radius', '6px');
});

test('Tab shows the hint of a control at once, Escape hides it and the focus stays, a press shows none', async ({ page }) => {
  await page.clock.install();
  await openBlok(page, [{
    type: 'database',
    data: {
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], properties: [{ id: 't', visible: true }] }],
      activeViewId: 'v1',
    },
  }]);
  // Filter and Sort are hidden here: the view has no rules.
  const [first, second] = [page.getByTestId('database-toolbar-full-page'), page.getByTestId('database-toolbar-settings')];

  await first.focus();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await expect(hint(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hint(page)).toHaveCount(0);
  await expect(second).toBeFocused();
  await page.mouse.move(2, 2);
  await page.mouse.down();
  await second.focus();
  await page.mouse.up();
  await page.clock.runFor(400);
  await expect(hint(page)).toHaveCount(0);
});
