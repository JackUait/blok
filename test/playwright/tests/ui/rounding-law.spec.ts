/**
 * Rounding law: every rounded element in every menu, card, panel, toolbar and dialog follows the corner rules
 * (CLAUDE.md "Corner rules"). Each surface is checked at rest and with every hover, focus and selected style on.
 */
import type { Locator, Page } from '@playwright/test';

import { expectedRadius } from '../../fixtures/rounding-rules';
import type { RoundOptions } from '../../fixtures/rounding-check';
import { checkRounding, installHighlights, setHighlights } from '../../fixtures/rounding-check';
import type { RoundSurface } from '../../fixtures/rounding-surfaces';
import { ROUND_SURFACES } from '../../fixtures/rounding-surfaces';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Waits for every finite animation and transition, a second at most. Highlight attributes start transitions
 * (a bar fading in), and a mid-transition read would judge half-drawn chrome. Endless loops are skipped.
 * The limit runs in Node: a scenario may hold its state on a paused page clock, where page timers never fire.
 */
const settle = (page: Page): Promise<unknown> => Promise.race([
  page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished))),
  new Promise((resolve) => {
    setTimeout(resolve, 1000);
  }),
]);

/** Elements the corner rules do not judge. Each says why. */
const SKIP: { selector: string; reason: string }[] = [
  {
    selector: '[data-blok-assistant-keep]',
    reason: 'USER 2026-12-05: Keep in the Ask AI bar wears Blok\'s own shape (his body\'s corner, 8px at 26px), and shows his eyes on hover. Rule 2 would make it 4.',
  },
  {
    selector: '[data-blok-page-cover-hint], [data-blok-database-drawer-cover-hint]',
    reason: 'Notion\'s 180x25.2 cover reposition hint uses --blok-radius-control-sm (4px), enforced by cover-reposition-notion-css.test.ts.',
  },
];

/** The corners of a menu, panel or picker that comes from below on a phone, or null for any other surface. */
const sheetCorners = (card: Locator): Promise<string | null> => card.evaluate((el) => (
  el.matches('[data-blok-popover-sheet] > [data-blok-popover-container]') ? getComputedStyle(el).borderRadius : null
));

/** What the returned root is: a block state, a dialog, a hint, the inline toolbar's own card, or a card. */
const cardKind = async (surface: RoundSurface, card: Locator): Promise<RoundOptions['card']> => {
  if (surface.block === true) {
    return 'block';
  }
  if (surface.dialog === true || await sheetCorners(card) !== null) {
    return 'dialog';
  }
  if (surface.toolbar === true) {
    return 'toolbar';
  }
  if (surface.id === 'tooltip') {
    return 'hint';
  }

  return card.evaluate((el) => (el.matches('[data-blok-testid="inline-toolbar"] > [data-blok-popover-inline] > [data-blok-popover-container]') ? 'inline-card' : 'card'));
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof (window as unknown as { Blok?: unknown }).Blok === 'function');
  await page.evaluate(`window.__blokRoundRule = ${expectedRadius.toString()}`);
});

for (const surface of ROUND_SURFACES) {
  test(`${surface.id} follows the corner rules`, async ({ page }) => {
    const card = await surface.open(page);

    await expect(card).toBeVisible();
    await settle(page);
    // A sheet rests on the edge of the window, so only its top is round.
    expect([null, '12px 12px 0px 0px']).toContain(await sheetCorners(card));
    const options = { card: await cardKind(surface, card), skip: SKIP };
    const atRest = await card.evaluate(checkRounding, options);

    await page.evaluate(installHighlights);
    await card.evaluate(setHighlights, true);
    await settle(page);
    const highlighted = await card.evaluate(checkRounding, options);

    expect({ atRest, highlighted }).toEqual({ atRest: [], highlighted: [] });
  });
}
