import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { Finger, PHONE, middleOf, openBlok, paragraphs } from './helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const order = (page: Page): Promise<string[]> => page.locator('[data-blok-testid="block-wrapper"] [contenteditable="true"]').allTextContents();
const editor = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-interface=blok]');

test('a held block follows the finger, and the page scrolls at the edge', async ({ page }) => {
  await openBlok(page, paragraphs(60));
  const finger = await Finger.down(page, middleOf(await page.getByText('Line 1', { exact: true }).boundingBox()));

  await finger.hold();
  await finger.move({ x: 195, y: 835 });
  await expect(editor(page)).toHaveAttribute('data-blok-dragging', 'true');
  await finger.move({ x: 195, y: 838 }, 3);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await finger.up();

  await expect.poll(async () => (await order(page)).indexOf('Line 1')).toBeGreaterThan(15);
  expect(await order(page)).toHaveLength(60);
});

test('a swipe scrolls and moves nothing', async ({ page }) => {
  await openBlok(page, paragraphs(60));
  const before = await order(page);
  const finger = await Finger.down(page, { x: 100, y: 700 });

  await finger.move({ x: 100, y: 300 });
  await finger.up();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
  expect(await order(page)).toEqual(before);
});

for (const [how, stop] of [
  ['the system takes the touch', (finger: Finger): Promise<void> => finger.cancel()],
  ['a second finger lands', (finger: Finger): Promise<void> => finger.addSecond()],
] as const) {
  test(`a drag is cancelled when ${how}`, async ({ page }) => {
    await openBlok(page, paragraphs(6));
    const before = await order(page);
    const finger = await Finger.down(page, middleOf(await page.getByText('Line 1', { exact: true }).boundingBox()));

    await finger.hold();
    await finger.move(middleOf(await page.getByText('Line 4', { exact: true }).boundingBox()));
    await expect(editor(page)).toHaveAttribute('data-blok-dragging', 'true');
    await stop(finger);

    await expect(editor(page)).not.toHaveAttribute('data-blok-dragging', 'true');
    await expect(page.locator('[data-blok-testid="drag-preview"]')).toHaveCount(0);
    expect(await order(page)).toEqual(before);
  });
}

test('a held picture is moved, though a phone shows no handle beside it', async ({ page }) => {
  const [first, ...others] = paragraphs(4);

  await openBlok(page, [first, { id: 'picture', type: 'image', data: { url: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22120%22/%3E', alt: 'Harbour' } }, ...others]);
  const picture = page.locator('[data-blok-id="picture"]');

  await expect(picture.getByRole('img', { name: 'Harbour' })).toBeVisible();
  const under = await page.getByText('Line 3', { exact: true }).boundingBox();
  const finger = await Finger.down(page, middleOf(await picture.getByRole('img', { name: 'Harbour' }).boundingBox()));

  await finger.hold();
  await finger.move({ x: 195, y: (under?.y ?? 0) + (under?.height ?? 0) - 2 });
  await finger.up();
  await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ type }) => type)))
    .toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph', 'image']);
});
