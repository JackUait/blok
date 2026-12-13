import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

const P = (id: string, text: string, parent?: string): { id: string; type: string; data: Record<string, unknown>; parent?: string } =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('no box');
  }

  return box;
};

const contentOf = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first();

test.describe('dragging the only block out of a column', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('one undo puts the block back and the column list with it', async ({ page }) => {
    await mountExact(page, [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1'] },
      P('c1', 'first', 'box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
      P('out', 'outside'),
    ]);

    const { after } = await expectExactUndoE2E(page, async () => {
      const src = await boxOf(contentOf(page, 'x'));

      await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
      await expect(page.locator(HANDLE)).toBeVisible();
      const handle = await boxOf(page.locator(HANDLE));
      const tgt = await boxOf(contentOf(page, 'out'));

      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(tgt.x + tgt.width / 2, tgt.y + tgt.height * 0.1, { steps: 18 });
      await page.mouse.up();
      await expect(page.locator('[data-blok-interface=blok]')).not.toHaveAttribute('data-blok-dragging', 'true');
    });

    const saved = after.saved as Array<{ id: string; type: string; parent?: string }>;

    expect(saved.find(bl => bl.id === 'x')?.parent).toBeUndefined();
    expect(saved.some(bl => bl.type === 'column_list')).toBe(false);
  });
});
