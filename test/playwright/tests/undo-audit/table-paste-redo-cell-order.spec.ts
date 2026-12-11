import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

/**
 * The shared document keeps no child order for a table: the grid places its
 * cells. Redo rebuilds the cells from the document, so core sorts them by the
 * table's grid again. Without that, the saved order of the cell blocks
 * follows their random ids and flips on about half the redos.
 */

/** Puts `flavours` on the clipboard through a real Cmd/Ctrl+C. */
const plant = async (page: Page, flavours: Record<string, string>): Promise<void> => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((f) => {
    const w = window as unknown as { planted?: boolean };

    w.planted = false;
    window.addEventListener('copy', (event) => {
      Object.entries(f).forEach(([type, value]) => event.clipboardData?.setData(type, value));
      event.preventDefault();
      event.stopImmediatePropagation();
      w.planted = true;
    }, { capture: true, once: true });
  }, flavours);
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => (window as unknown as { planted?: boolean }).planted)).toBe(true);
};

const savedText = (page: Page): Promise<string> => page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks ?? []));

// Each run mints new random ids; one run passes by chance half the time.
for (const run of [1, 2, 3, 4]) {
  test(`redo of an html table paste keeps the cells in grid order (run ${run})`, async ({ page }) => {
    await mountExact(page, [
      { id: 'before', type: 'paragraph', data: { text: 'before' } },
      { id: 'p', type: 'paragraph', data: { text: '' } },
      { id: 'out', type: 'paragraph', data: { text: 'outside' } },
    ] as never);
    await plant(page, {
      'text/html': '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>a</td></tr></tbody></table>',
      'text/plain': 'H\na',
    });

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="p"] [contenteditable="true"]').first().click();
      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => (await savedText(page)).includes('"a"') && (await savedText(page)).includes('"table"')).toBe(true);
    });

    expect(JSON.stringify(after.saved)).toContain('"table"');
  });
}
