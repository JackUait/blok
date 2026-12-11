import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

/**
 * Dragging a list item right nests it under the item above. The bullet must
 * show the new depth right after the drop, the same bullet redo shows, and
 * undo must bring back the bullet it had.
 */

type Block = Record<string, unknown> & { id: string; parent?: string };
type Saved = Array<{ id: string; parent?: string }>;

const L = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }) });

const OUT: Block = { id: 'out', type: 'paragraph', data: { text: 'outside' } };
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const INDENT_PER_LEVEL = 27;

const docs: Record<string, Block[]> = {
  top: [L('first', 'First'), L('second', 'Second'), L('third', 'Third'), OUT],
  'list-nested': [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['first', 'second', 'third'] },
    L('first', 'First', 'box'),
    L('second', 'Second', 'box'),
    L('third', 'Third', 'box'),
    OUT,
  ],
};

test.describe('drag a list item right to nest it', () => {
  for (const ctx of ['top', 'list-nested']) {
    test(`the bullet follows the new depth through undo and redo (${ctx})`, async ({ page }) => {
      await mountExact(page, docs[ctx] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        const third = page.getByTestId('block-wrapper').filter({ hasText: 'Third' }).last();

        await third.hover();
        const handle = page.locator(HANDLE);

        await expect(handle).toBeVisible();
        const first = page.getByTestId('block-wrapper').filter({ hasText: 'First' }).last();
        const contentLeft = await page.evaluate(() => document.querySelector('[data-blok-element-content]')?.getBoundingClientRect().left ?? 0);
        const source = await handle.boundingBox();
        const target = await first.boundingBox();

        if (source === null || target === null) {
          throw new Error('no box');
        }
        const dropY = target.y + target.height - 1;

        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width / 2, dropY, { steps: 12 });
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true');
        await page.mouse.move(contentLeft + Math.round((ctx === 'top' ? 1.3 : 2.3) * INDENT_PER_LEVEL), dropY, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true');
      });

      expect((after.saved as Saved).find(bl => bl.id === 'third')?.parent).toBe('first');
    });
  }
});
