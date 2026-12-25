import type { Page } from '@playwright/test';

/**
 * The key Blok's own shortcuts take in this browser: Command on a Mac, Ctrl elsewhere.
 * Blok reads the user agent, and Playwright's WebKit reports a Mac on every host, Linux CI included.
 * For a key the browser itself handles, such as select all in a text, press ControlOrMeta: it follows the host.
 */
export const modKey = async (page: Page): Promise<'Meta' | 'Control'> =>
  await page.evaluate(() => navigator.userAgent.toLowerCase().includes('mac')) ? 'Meta' : 'Control';
