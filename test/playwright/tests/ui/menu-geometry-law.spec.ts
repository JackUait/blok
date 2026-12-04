/**
 * Menu geometry law: every menu has the bones 4 · 12 · 40 · 28 (CLAUDE.md "Menu geometry mantra").
 * Plates 4px from the card, content on 12, labels on 40, rows 28 tall and 1px apart,
 * lines 12↔12, the search field 12 in and 28 tall with its text on 18.
 * Gap law: the space between a menu's parts follows CLAUDE.md "Menu gap rules" (menu-gap-check.ts).
 */
import type { Page } from '@playwright/test';

import { MENU_SURFACES } from '../../fixtures/menu-geometry-surfaces';
import { checkMenu } from '../../fixtures/menu-geometry-check';
import { checkGaps } from '../../fixtures/menu-gap-check';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const settle = (page: Page): Promise<unknown> => page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof (window as unknown as { Blok?: unknown }).Blok === 'function');
});

for (const surface of MENU_SURFACES) {
  test(`${surface.id} follows 4 · 12 · 40 · 28`, async ({ page }) => {
    test.fixme(surface.pending !== undefined, surface.pending ?? '');
    const card = await surface.open(page);

    await expect(card).toBeVisible();
    await settle(page);
    // checkMenu is self-contained, so Playwright can ship it into the page as is.
    const broken = await card.evaluate(checkMenu, surface.parts);

    expect(broken).toEqual([]);
  });
}

for (const surface of MENU_SURFACES) {
  test(`${surface.id} follows the gap rules`, async ({ page }) => {
    test.fixme(surface.pending !== undefined, surface.pending ?? '');
    const card = await surface.open(page);

    await expect(card).toBeVisible();
    await settle(page);
    const broken = await card.evaluate(checkGaps, { rows: surface.parts.rows, ...surface.gaps });

    expect(broken).toEqual([]);
  });
}
