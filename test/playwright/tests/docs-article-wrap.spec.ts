import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** The narrowest phone: the chain below fits on a wider one without wrapping. */
const PHONE = { width: 320, height: 800 };
const DOCS_CSS = readFileSync(path.resolve('docs/src/styles/blocks-docs.css'), 'utf8');

/** The longest run without a space on /docs/blok-editor. */
const METHOD_CHAIN = 'handle.focus()/save()/clear()/render()/setReadOnly()';

const openArticle = (page: Page, style = ''): Promise<void> => page.setContent(`
  <!doctype html>
  <style>:root { --text: Arial; --mono: monospace; } body { margin: 0 16px; } ${DOCS_CSS}</style>
  <div class="d-grid"><div class="d-main"><article class="d-art" style="${style}">
    <div class="d-table wide"><table><tbody><tr>
      <td><code>ref</code></td>
      <td>Call ${METHOD_CHAIN} directly.</td>
    </tr></tbody></table></div>
  </article></div></div>
`);

const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);

test.describe('Docs article at phone width', () => {
  test.use({ viewport: PHONE });

  test('a long chain of method names wraps and the page does not scroll sideways', async ({ page }) => {
    await openArticle(page);

    expect(await pageWidth(page)).toBe(PHONE.width);
  });

  test('the same chain is too long for the page when it cannot wrap', async ({ page }) => {
    await openArticle(page, 'overflow-wrap: normal');

    expect(await pageWidth(page)).toBeGreaterThan(PHONE.width);
  });
});
