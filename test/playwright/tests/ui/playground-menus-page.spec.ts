import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

import { localeVariants } from '../../../../src/playground/menu-locale';
import { MENU_SURFACES } from '../../fixtures/menu-geometry-surfaces';

/**
 * The playground's Menus page (/design-system/menus) opens every registry menu live in a frame, through the
 * in-browser shim for the registry's Playwright openers. Local mode only: `?collab=off`.
 */

const ROOT = resolve(__dirname, '../../../..');
const dictionary = (code: string): Record<string, string> => JSON.parse(readFileSync(resolve(ROOT, `src/components/i18n/locales/${code}.json`), 'utf8')) as Record<string, string>;

let vite: ViteDevServer | undefined;
let baseUrl: string;
let cacheDir: string | undefined;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  cacheDir = mkdtempSync(join(tmpdir(), 'blok-vite-'));
  vite = await createServer({
    root: ROOT,
    logLevel: 'error',
    // A private deps dir: another Vite booting in the shared node_modules/.vite
    // deletes the deps this one serves (504 Outdated Optimize Dep).
    cacheDir,
    // No HMR: another session's edit in a shared checkout would reload the page mid-test.
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
  });
  await vite.listen();

  const address = vite.httpServer?.address();

  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('Playground Vite server did not bind a port');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await vite?.close();
  if (cacheDir !== undefined) {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

/** Opens a Menus page route; frames hold off the load event, so wait only for the DOM. */
const open = async (page: Page, path: string): Promise<void> => {
  await page.goto(`${baseUrl}${path}?collab=off`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-menu-card]').first()).toBeAttached({ timeout: 60_000 });
};

const card = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-menu-card][data-menu-id="${id}"]`);

/** One label per menu that its card must show, in English. */
const LABELS: Array<{ id: string; label: string }> = [
  { id: 'block-menu', label: 'Turn into' },
  { id: 'toolbox', label: 'Text' },
  { id: 'database-column-menu', label: 'Edit property' },
];

test.describe('playground Menus page', () => {
  test.setTimeout(240_000);

  test('shows a card for every registry menu', async ({ page }) => {
    // Each frame is a whole editor, which this Vite serves as thousands of module files. The cards do not need them.
    await page.route('**/menus-frame.html*', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html>' }));
    await open(page, '/design-system/menus');

    await expect(page.locator('[data-menu-card]')).toHaveCount(MENU_SURFACES.length);
    await expect(page.getByRole('tab', { name: 'Menus' })).toHaveAttribute('aria-selected', 'true');
  });

  for (const locale of ['en', 'ru']) {
    test(`opens the block menu, the "/" toolbox and a database menu in ${locale}`, async ({ page }) => {
      const translate = localeVariants(dictionary('en'), dictionary(locale));

      // One card on screen at a time: the page loads cards on screen first, so each card under
      // test is next in line once it is scrolled in, however many cards sit around it.
      await page.setViewportSize({ width: 360, height: 260 });
      await open(page, locale === 'en' ? '/design-system/menus' : `/design-system/menus/${locale}`);
      for (const { id, label } of LABELS) {
        const tile = card(page, id);

        await tile.scrollIntoViewIfNeeded();
        await expect(tile).toHaveAttribute('data-menu-state', 'open', { timeout: 90_000 });
        await expect(tile.locator('[data-menu-width]')).toHaveText(/^\d+px$/);
        const text = translate(label)[0];

        await expect(tile.frameLocator('iframe').getByText(text, { exact: true }).first()).toBeVisible();
      }
    });
  }
});
