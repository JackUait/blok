import type { Page } from '@playwright/test';

/**
 * How much work the page's scripts do while `action` runs: how many times each
 * function and each loop body runs, added up. Unlike a time, it is the same on
 * a busy machine, so a test can compare it between two document sizes. Work
 * inside the browser (layout, `indexOf`) is not counted. Chromium only.
 * @param page - the page
 * @param action - what to measure; it must wait until its effect is on screen
 */
export const countWork = async (page: Page, action: () => Promise<void>): Promise<number> => {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  // The first take resets the counters.
  await cdp.send('Profiler.takePreciseCoverage');
  await action();

  const { result } = await cdp.send('Profiler.takePreciseCoverage');

  await cdp.send('Profiler.stopPreciseCoverage');
  await cdp.detach();

  return result
    .filter(({ url }) => url.includes('/dist/'))
    .flatMap(({ functions }) => functions.flatMap(({ ranges }) => ranges))
    .reduce((total, { count }) => total + count, 0);
};
