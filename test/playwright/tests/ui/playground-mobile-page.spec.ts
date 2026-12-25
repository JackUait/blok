import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

import { PHONE_PARTS } from '../../../../src/playground/mobile-gallery';

const ROOT = resolve(__dirname, '../../../..');

let vite: ViteDevServer | undefined;
let baseUrl: string;
let cacheDir: string | undefined;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  cacheDir = mkdtempSync(join(tmpdir(), 'blok-vite-'));
  // A private deps dir: another Vite in the shared one deletes the deps this one serves.
  vite = await createServer({ root: ROOT, logLevel: 'error', cacheDir, server: { host: '127.0.0.1', port: 0, open: false, hmr: false } });
  await vite.listen();
  const address = vite.httpServer?.address();

  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('Vite did not bind a port');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await vite?.close();
  if (cacheDir !== undefined) {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

const SHOWN: Record<typeof PHONE_PARTS[number]['part'], string> = {
  'page': '[data-blok-tool="header"]',
  'table': '[data-blok-table-cell]',
  'block-menu': '[data-blok-testid="block-tunes-popover"] [data-blok-item-name="delete"]',
  'insert-menu': '[data-blok-testid="toolbox-popover"] [data-blok-popover-item]',
};

for (const { part } of PHONE_PARTS) {
  test(`the phone frame shows its part: ${part}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(`${baseUrl}/src/playground/mobile-frame.html?part=${part}&theme=dark`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator(SHOWN[part]).first()).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('[data-blok-theme="dark"]').first()).toBeAttached();
  });
}
