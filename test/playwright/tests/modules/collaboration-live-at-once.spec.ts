import { expect, test, type Page } from '@playwright/test';

import { gotoCollabPage, mountCollabEditor, seedDocument } from '../helpers/collab';
import { PHONE } from '../helpers/touch';

declare global {
  interface Window {
    /** Per frame of the skeleton's fade: whether a press on the words reaches their block. */
    pressesInFade?: boolean[];
  }
}

/** Asks on every frame of the fade what a press on the first line hits. */
const watchFade = (page: Page): Promise<void> => page.evaluate(() => {
  const presses: boolean[] = [];

  window.pressesInFade = presses;
  const look = (): void => {
    const line = document.querySelector('[data-blok-component="paragraph"]');

    if (line !== null && document.querySelector('[data-blok-loading-skeleton]') !== null && document.querySelector('[data-blok-loading]') === null) {
      const box = line.getBoundingClientRect();

      presses.push(line.contains(document.elementFromPoint(box.left + 10, box.top + box.height / 2)));
    }
    requestAnimationFrame(look);
  };

  look();
});

test.describe('a shared page that just loaded', () => {
  test.use(PHONE);

  test('takes a press on its words while the skeleton still fades', async ({ page, context }) => {
    const doc = `room-live-${Date.now().toString(36)}`;
    const other = await context.newPage();

    await gotoCollabPage(other);
    await mountCollabEditor(other, { doc, name: 'first', seedsEmptyRoom: true });
    await seedDocument(other, 'first', [{ id: 'words', data: { text: 'Words from the room' } }]);

    await page.bringToFront();
    await gotoCollabPage(page);
    await watchFade(page);
    await mountCollabEditor(page, { doc, name: 'second', seedsEmptyRoom: false, loader: { delay: 0 } });
    await expect(page.getByTestId('second').getByText('Words from the room')).toBeVisible();
    await expect(page.locator('[data-blok-loading-skeleton]')).toHaveCount(0);

    const presses = await page.evaluate(() => window.pressesInFade ?? []);

    expect(presses.length).toBeGreaterThan(0);
    expect(presses).not.toContain(false);
  });
});
