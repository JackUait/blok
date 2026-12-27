import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const PICTURE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22400%22%3E%3Crect width=%22600%22 height=%22400%22 fill=%22%23789%22/%3E%3C/svg%3E';
const SAMPLE = '/test/playwright/fixtures/video/clip.webm';

const BLOCKS: Array<[string, OutputData['blocks'][number]]> = [
  ['picture', { id: 'one', type: 'image', data: { url: PICTURE } }],
  ['video', { id: 'one', type: 'video', data: { url: SAMPLE } }],
  ['audio', { id: 'one', type: 'audio', data: { url: SAMPLE, title: 'Harbour at night' } }],
  ['file', { id: 'one', type: 'file', data: { url: SAMPLE, fileName: 'plan.webm', size: 2048 } }],
  ['bookmark', { id: 'one', type: 'bookmark', data: { url: 'https://example.test/a', meta: { title: 'A page about boats', description: 'All of them.' } } }],
  ['embed', { id: 'one', type: 'embed', data: { service: 'codepen', source: 'https://codepen.io/team/pen/abc123', embed: 'https://codepen.io/abc123?default-tab=result' } }],
  ['empty picture', { id: 'one', type: 'image', data: {} }],
  ['empty file', { id: 'one', type: 'file', data: {} }],
];

const open = async (page: Page, block: OutputData['blocks'][number]): Promise<void> => {
  await page.route('https://codepen.io/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>pen</p>' }));
  await openBlok(page, [{ id: 'before', type: 'paragraph', data: { text: 'Before' } }, block, { id: 'after', type: 'paragraph', data: { text: 'After' } }]);
};
const menuButton = (page: Page): ReturnType<Page['getByRole']> =>
  page.locator('[data-blok-id="one"]').getByRole('button', { name: 'More options', exact: true });

for (const [name, block] of BLOCKS) {
  test(`one tap on the button of a block with no text opens its menu: ${name}`, async ({ page }) => {
    await open(page, block);
    await expect(menuButton(page)).toHaveCount(1);
    const box = await menuButton(page).boundingBox();
    const whole = await page.locator('[data-blok-id="one"] [data-blok-element-content]').first().boundingBox();

    expect([box?.width, box?.height]).toEqual([28, 28]);
    expect((whole?.x ?? 0) + (whole?.width ?? 0) - (box?.x ?? 0) - 28).toBeLessThanOrEqual(16);
    expect((box?.y ?? 0) - (whole?.y ?? 0)).toBeLessThanOrEqual(19);

    // The area for the finger is larger than the button.
    await page.touchscreen.tap((box?.x ?? 0) - 6, (box?.y ?? 0) + 34);
    await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
  });
}

test('a tap on a divider opens its menu at once', async ({ page }) => {
  await open(page, { id: 'one', type: 'divider', data: {} });
  await page.locator('[data-blok-id="one"]').tap();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
});

test('a block with text has no such button', async ({ page }) => {
  await open(page, { id: 'one', type: 'quote', data: { text: 'Said' } });
  await expect(menuButton(page)).toHaveCount(0);
});

test('a picture still opens on a tap', async ({ page }) => {
  await open(page, { id: 'one', type: 'image', data: { url: PICTURE } });
  await page.locator('[data-blok-id="one"] img').tap();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test.describe('in a wide window', () => {
  test.use({ viewport: { width: 1200, height: 800 }, hasTouch: false, isMobile: false });

  test('there is no button, and a click on a divider opens nothing', async ({ page }) => {
    await open(page, { id: 'one', type: 'divider', data: {} });
    await page.locator('[data-blok-id="one"]').click();
    await expect(page.getByRole('menuitem', { name: /Delete/ })).toHaveCount(0);
    await expect(page.locator('[data-blok-phone-block-menu]')).toHaveCount(0);
  });
});

test('the words of a page row and of an empty embed end before the button', async ({ page }) => {
  await open(page, { id: 'one', type: 'embed', data: {} });
  const field = await page.locator('[data-role="embed-url-form"] input').boundingBox();
  const button = await menuButton(page).boundingBox();

  expect((field?.x ?? 0) + (field?.width ?? 999)).toBeLessThanOrEqual(button?.x ?? 0);
});
