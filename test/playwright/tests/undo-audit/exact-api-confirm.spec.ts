import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

const P = (id: string, text: string, parent?: string): Record<string, unknown> =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

test.describe('API exactness confirmed in a browser', () => {
  test('convert to header then undo leaves no header key in the model', async ({ page }) => {
    await mountExact(page, [P('c1', 'first'), P('c2', 'second')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.convert('c1', 'header');
      });
    }, { via: 'api' });

    expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1', type: 'header' })]));
  });

  test('update text in a toggle child then undo keeps the child depth', async ({ page }) => {
    await mountExact(page, [
      { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] },
      P('c1', 'first', 'box'), P('c2', 'second', 'box'),
    ] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.update('c1', { text: 'edited' });
      });
    }, { via: 'api' });

    expect(after.dom).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'c1', attrs: expect.objectContaining({ 'data-blok-depth': '1' }) }),
    ]));
  });
});
