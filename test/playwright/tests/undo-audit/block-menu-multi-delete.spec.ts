import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Clicking Delete in the block menu deletes every selected block. The press on
 * the menu row clears the block selection before the item runs, so the item
 * must act on the selection the menu was opened for.
 */

type Saved = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const MENU_KEY = process.platform === 'darwin' ? 'Meta+/' : 'Control+/';

const kids = (parent?: string): Saved[] => [P('c1', 'first', parent), P('c2', 'second', parent), P('c3', 'third', parent)];

const CONTEXTS: Array<{ name: string; blocks: Saved[] }> = [
  { name: 'top level', blocks: [...kids(), P('out', 'outside')] },
  {
    name: 'toggle',
    blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2', 'c3'] }, ...kids('box'), P('out', 'outside')],
  },
  {
    name: 'callout',
    blocks: [
      { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2', 'c3'] },
      ...kids('box'),
      P('out', 'outside'),
    ],
  },
];

const editable = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();
const menuItem = (page: Page, name: string): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="${name}"]`);

/** Caret in c1, Shift+ArrowDown to select c1 and c2, then the block menu by shortcut. */
const selectTwoAndOpenMenu = async (page: Page): Promise<void> => {
  await editable(page, 'c1').click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('#blok [data-blok-selected="true"]')).toHaveCount(2);
  await pause(page);
  await page.keyboard.press(MENU_KEY);
  await expect(page.locator(TUNES_POPOVER)).toBeVisible();
};

test.describe('block menu Delete on a multi-block selection', () => {
  for (const ctx of CONTEXTS) {
    test(`a click on Delete removes both selected blocks and undoes exactly (${ctx.name})`, async ({ page }) => {
      await mountExact(page, structuredClone(ctx.blocks) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectTwoAndOpenMenu(page);
        await menuItem(page, 'delete').click();
      });
      const ids = (after.saved as Array<{ id: string }>).map(block => block.id);

      expect(ids).not.toContain('c1');
      expect(ids).not.toContain('c2');
      expect(ids).toContain('c3');
    });
  }
});
