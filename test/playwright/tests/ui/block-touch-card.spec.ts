/** The card a held block rides on, as Notion's phone shows it (block-drag-touch): opaque and 1.05 at rest, a faint outline while it moves. */

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { Finger, middleOf, openBlok, paragraphs, PHONE } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('a held block lifts on a card at once, and the card goes faint when it moves', async ({ page }) => {
  await openBlok(page, paragraphs(6));
  const block = page.locator('[data-blok-id="line-1"]');
  const start = middleOf(await block.boundingBox());
  const card = page.getByTestId('drag-preview');
  const look = (): Promise<string[]> => card.evaluate((element) => {
    const style = getComputedStyle(element);

    return [style.opacity, style.transform, style.borderRadius, String(style.boxShadow !== 'none'), String(style.backgroundColor !== 'rgba(0, 0, 0, 0)')];
  });
  const finger = await Finger.down(page, start);

  await finger.hold();
  await expect.poll(look).toEqual(['1', 'matrix(1.05, 0, 0, 1.05, 0, 0)', '3px', 'true', 'true']);

  const held = middleOf(await card.boundingBox());

  expect(Math.abs(held.y - start.y)).toBeLessThan(3);

  await finger.move({ x: start.x, y: start.y + 80 });
  // No fill: under Notion's moving ghost the heading and the drop line keep their full color.
  await expect.poll(look).toEqual(['0.25', 'none', '3px', 'true', 'false']);

  await finger.up();
  await expect(card).toHaveCount(0);
});
