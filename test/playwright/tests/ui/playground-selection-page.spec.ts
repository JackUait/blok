import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

import { SELECTION_KEYS, SELECTION_SECTIONS } from '../../../../src/playground/selection-gallery';

/**
 * The playground's Selection page (/design-system/selection) shows the block selection rules on a real editor.
 * Local mode only: `?collab=off`.
 */

const ROOT = resolve(__dirname, '../../../..');

let vite: ViteDevServer | undefined;
let baseUrl: string;
let cacheDir: string | undefined;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  cacheDir = mkdtempSync(join(tmpdir(), 'blok-vite-'));
  vite = await createServer({
    root: ROOT,
    logLevel: 'error',
    // A private deps dir: another Vite in the shared node_modules/.vite deletes the deps this one serves.
    cacheDir,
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

test('the Selection page selects real blocks and walks them with the keys', async ({ page }) => {
  // A cold Vite start compiles every tool first.
  test.setTimeout(180_000);
  await page.goto(`${baseUrl}/design-system/selection?collab=off`, { waitUntil: 'domcontentloaded' });

  const gallery = page.getByTestId('selection-gallery');

  await expect(gallery.getByRole('heading', { level: 1, name: 'Selection' })).toBeVisible({ timeout: 60_000 });
  for (const title of SELECTION_SECTIONS) {
    await expect(gallery.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }
  await expect(gallery.getByRole('table', { name: 'Keys on a selection' }).getByRole('row')).toHaveCount(SELECTION_KEYS.length + 1);

  const live = gallery.getByRole('region', { name: 'Try it' });
  const status = live.getByRole('status');

  await expect(live.locator('[data-blok-id="sl-h"]')).toBeVisible({ timeout: 30_000 });
  await expect(status).toHaveText('Nothing selected');

  await live.getByRole('button', { name: 'Select the heading' }).click();
  await expect(status).toHaveText('Selected: header (sl-h)');

  await page.keyboard.press('ArrowDown');
  await expect(status).toHaveText('Selected: paragraph (sl-p)');

  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Nothing selected');
});
