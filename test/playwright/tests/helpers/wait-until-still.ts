import type { Locator } from '@playwright/test';

/**
 * Waits for the motion in `locator` to end. A click on a moving menu makes
 * Playwright scroll the page before it tries again, and the menu then moves
 * away from the click. Endless motion does not count.
 */
export const waitUntilStill = async (locator: Locator): Promise<void> => {
  await locator.evaluate(async (element) => {
    const ending = element.getAnimations({ subtree: true }).filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);

    await Promise.allSettled(ending.map((animation) => animation.finished));
  });
};
