import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

declare global {
  interface Window {
    hintWait?: number;
  }
}

/** The wait of every hint is 180ms. A browser timer may read a few milliseconds early. */
export const LEAST_HINT_WAIT = 175;

/**
 * Milliseconds from the pointer's arrival on `control` to its hint, measured inside the page:
 * a look from the test comes too late on a busy machine.
 * @param control - the control with the hint; the pointer is not on it yet
 * @param move - moves the pointer onto it
 */
export const hintWait = async (control: Locator, move: () => Promise<void>): Promise<number> => {
  await control.evaluate((element) => {
    const arrival = { time: NaN };

    window.hintWait = undefined;
    element.addEventListener('mouseover', () => {
      arrival.time = performance.now();
    }, { once: true });
    new MutationObserver((_records, observer) => {
      if (Number.isNaN(arrival.time) || document.querySelector('[data-blok-testid="tooltip"][data-blok-shown="true"]') === null) {
        return;
      }
      window.hintWait = performance.now() - arrival.time;
      observer.disconnect();
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-blok-shown'] });
  });
  await move();
  await expect.poll(() => control.page().evaluate(() => window.hintWait ?? null)).not.toBeNull();

  return control.page().evaluate(() => window.hintWait ?? NaN);
};
