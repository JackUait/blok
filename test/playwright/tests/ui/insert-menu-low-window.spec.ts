import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { openBlok, paragraphs } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

for (const [width, height] of [[844, 390], [1024, 420]] as const) {
  test(`the "/" menu stays in a window of ${width} by ${height}, and its last row can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openBlok(page, paragraphs(3));
    await page.getByText('Line 2', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const card = page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]').locator('[data-blok-popover-container]').first();

    await expect(card).toBeVisible();
    await card.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    const box = await card.boundingBox();

    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(height);
    const last = card.locator('[data-blok-popover-item]:not([data-blok-hidden])').last();

    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
  });
}
