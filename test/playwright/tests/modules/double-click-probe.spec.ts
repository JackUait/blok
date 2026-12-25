import type { Page } from '@playwright/test';
import type { Blok } from '../../../../types';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const create = (page: Page, texts: string[]): Promise<void> => page.evaluate(async (values) => {
  await window.blokInstance?.destroy?.();
  document.getElementById('blok')?.remove();
  const holder = document.createElement('div');

  holder.id = 'blok';
  document.body.appendChild(holder);
  window.blokInstance = new window.Blok({
    holder: 'blok',
    data: { blocks: values.map((text) => ({ type: 'paragraph', data: { text } })) },
  });
  await window.blokInstance.isReady;
  for (const type of ['pointerdown', 'pointerup', 'dblclick', 'keydown']) {
    window.addEventListener(type, () => console.log(`TRACE ${performance.now().toFixed(1)} EVENT ${type}`), true);
  }
}, texts);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

/** `word` hits the text, `space` the empty rest of the line, where a click without a position lands. */
for (const place of ['word', 'space']) {
  const text = 'One';

  for (const wait of [0, 20, 60, 120, 200, 400]) {
    for (const round of [1, 2, 3]) {
      test(`${place} wait ${wait} round ${round}`, async ({ page }) => {
        await gotoTestPage(page);
        const lines: string[] = [];
        const listen = (message: { text: () => string }): void => {
          if (message.text().startsWith('TRACE')) {
            lines.push(message.text());
          }
        };

        page.on('console', listen);
        await create(page, [text, 'Two']);
        await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().dblclick(place === 'word' ? { position: { x: 8, y: 12 } } : {});
        const selectedAtKey = await page.evaluate(() => `"${window.getSelection()?.toString()}" type=${window.getSelection()?.type}`);
        if (wait > 0) {
          await page.waitForTimeout(wait);
        }
        await page.keyboard.press('Control+k');
        await page.waitForTimeout(700);
        const state = await page.evaluate(() => ({
          link: document.querySelectorAll('[data-blok-link-tool-input-opened="true"]').length,
          bold: document.querySelectorAll('[data-blok-item-name="bold"]').length,
          selected: window.getSelection()?.toString(),
          focus: document.activeElement?.tagName,
        }));

        page.off('console', listen);
        console.log(`RESULT ${place} before=${selectedAtKey} wait=${wait} round=${round} ${JSON.stringify(state)}\n${lines.join('\n')}`);
      });
    }
  }
}
