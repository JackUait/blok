import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

/**
 * A mark shortcut at a collapsed caret (Cmd/Ctrl+E for code) turns the mark on
 * for the next typed text. Toggling it and typing is one edit: one undo takes
 * both back, with no invisible placeholder left in the saved data.
 */

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

const caretAtEnd = async (page: Page, id: string): Promise<void> => {
  const editable = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await editable.click();
  await editable.press('End');
};

test('Cmd/Ctrl+E at a caret, then typing: one undo takes both back', async ({ page }) => {
  await mountExact(page, [
    { id: 'x', type: 'paragraph', data: { text: 'Hello' } },
    { id: 'z', type: 'paragraph', data: { text: 'two' } },
  ] as never);

  const { after } = await expectExactUndoE2E(page, async () => {
    await caretAtEnd(page, 'x');
    await page.keyboard.press(`${MOD}+e`);
    await page.keyboard.type('x');
  });

  expect(JSON.stringify(after.model)).toContain('<code');
});
