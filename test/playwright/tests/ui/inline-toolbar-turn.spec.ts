import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok, paragraphs } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

for (const [turn, from, to] of [
  ['on its side', { width: 390, height: 844 }, { width: 844, height: 390 }],
  ['upright', { width: 844, height: 390 }, { width: 390, height: 844 }],
] as const) {
  test.describe(`a phone turned ${turn}`, () => {
    test.use({ ...PHONE, viewport: from });

    test('keeps the open text tools in the window, by the selected text', async ({ page }) => {
      await openBlok(page, [...paragraphs(3), { id: 'long', type: 'paragraph', data: { text: 'Paint the blue boat before the rain comes back to the harbour and the ropes get wet again' } }]);
      const select = (from = 0, to = 0): Promise<void> => page.getByText('Paint the blue boat').evaluate((node, [start, end]) => {
        const words = node.firstChild;

        if (words === null || !(node instanceof HTMLElement)) {
          throw new Error('no text');
        }
        node.focus();
        window.getSelection()?.setBaseAndExtent(words, start, words, end);
      }, [from, to]);

      await select(30, 44);
      const tools = page.getByTestId('inline-toolbar').locator('[data-blok-popover-container]').first();

      await expect(tools).toBeVisible();
      await page.setViewportSize(to);

      const place = (): Promise<{ inside: boolean; near: number }> => tools.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const words = window.getSelection()?.getRangeAt(0).getBoundingClientRect() ?? new DOMRect();

        return {
          inside: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
          near: Math.max(box.top - words.bottom, words.top - box.bottom),
        };
      });

      await expect.poll(async () => (await place()).inside).toBe(true);
      const { near } = await place();

      expect(near).toBeGreaterThanOrEqual(0);

      // The same place as tools opened in the turned window.
      const spot = async (): Promise<number[]> => {
        await tools.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((one) => one.finished)));
        const box = await tools.boundingBox();

        return [box?.x ?? 0, box?.y ?? 0].map(Math.round);
      };
      const turned = await spot();

      await select();
      await expect(tools).toBeHidden();
      await select(30, 44);
      await expect(tools).toBeVisible();
      await expect.poll(spot).toEqual(turned);
    });
  });
}
