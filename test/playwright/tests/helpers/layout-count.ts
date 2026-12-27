import type { Page } from '@playwright/test';

/** How often the page was laid out while `act` ran. Chromium only. */
export const layoutsOf = async (page: Page, act: () => Promise<void>): Promise<number> => {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Performance.enable');

  const read = async (): Promise<number> => {
    const { metrics } = await cdp.send('Performance.getMetrics');

    return metrics.find(({ name }) => name === 'LayoutCount')?.value ?? NaN;
  };
  const before = await read();

  await act();

  const after = await read();

  await cdp.detach();

  return after - before;
};
