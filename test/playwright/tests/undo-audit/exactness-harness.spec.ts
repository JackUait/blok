import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

const P = (id: string, text: string): { id: string; type: string; data: { text: string } } =>
  ({ id, type: 'paragraph', data: { text } });

test.describe('undo exactness harness (e2e)', () => {
  test('typing then Cmd+Z restores the exact document', async ({ page }) => {
    await mountExact(page, [P('a', 'one'), P('b', 'two')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByText('one', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' more');
    });

    expect(JSON.stringify(after.saved)).toContain('one more');
  });

  test('goes red when undo leaves a DOM-only leftover', async ({ page }) => {
    await mountExact(page, [P('a', 'one'), P('b', 'two')]);
    const run = expectExactUndoE2E(page, async () => {
      await page.getByText('one', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' more');
      await pause(page);
      // Any later undo snapshot sees this attribute; the before snapshot did not.
      await page.evaluate(() => {
        document.querySelector('[data-blok-id="b"]')?.setAttribute('data-blok-depth', '3');
      });
    });

    await expect(run).rejects.toThrow(/undo: dom/);
  });
});
