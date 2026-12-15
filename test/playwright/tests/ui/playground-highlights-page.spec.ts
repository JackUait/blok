import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

import { HIGHLIGHT_SECTIONS } from '../../../../src/playground/highlight-gallery';

/**
 * The playground's Highlights page (/design-system/highlights) shows every highlight rule on real editors.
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

test('the Highlights page shows every section and measures real plates', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${baseUrl}/design-system/highlights?collab=off`, { waitUntil: 'domcontentloaded' });

  const gallery = page.getByTestId('highlight-gallery');

  await expect(gallery.getByRole('heading', { level: 1, name: 'Highlights' })).toBeVisible({ timeout: 60_000 });
  for (const title of HIGHLIGHT_SECTIONS) {
    await expect(gallery.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }

  const plateSection = gallery.getByRole('region', { name: 'Selection plate' });
  const selected = plateSection.locator('[data-blok-selected="true"]');

  await expect(plateSection.locator('[data-blok-id="s12a"]')).toBeVisible({ timeout: 30_000 });

  await plateSection.getByRole('button', { name: 'Select all' }).click();
  await expect(selected.first()).toBeAttached();
  const edges = plateSection.getByRole('table', { name: 'Plate edges' });

  // One row per painted plate, after the header row.
  await expect(edges.getByRole('row').filter({ hasText: 'paragraph' }).first()).toBeVisible();
  await expect(plateSection.getByRole('status')).toContainText('Color rgba');

  await plateSection.getByRole('button', { name: 'Clear' }).click();
  await expect(selected).toHaveCount(0);

  await plateSection.getByRole('button', { name: 'Select some' }).click();
  await expect(plateSection.locator('[data-blok-id="s3"][data-blok-selected="true"]')).toBeAttached();
  await expect(plateSection.locator('[data-blok-id="s6"][data-blok-selected="true"]')).toBeAttached();
  await expect(plateSection.locator('[data-blok-id="s1"][data-blok-selected="true"]')).toHaveCount(0);

  const tokens = gallery.getByRole('region', { name: 'Tokens' });

  await expect(tokens.getByRole('row').filter({ hasText: '--blok-blue-fill-text-selection-overlay' })).toBeVisible();
  await expect(tokens.getByRole('row').filter({ hasText: '--blok-blue-fill-text-selection-overlay' })).toContainText('#2383e247');
});
