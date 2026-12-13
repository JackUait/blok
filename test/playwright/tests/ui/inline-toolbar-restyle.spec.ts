// spec: opening the inline toolbar on a double-clicked word restyles its card few times
import type { CDPSession, Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PARAGRAPH_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`;
const TOOLBAR_SELECTOR = '[data-blok-testid="inline-toolbar"] [data-blok-popover]';

const createEditor = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: [{ type: 'paragraph', data: { text: 'Pick one word here' } }] } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** Element counts of every style recalc in a trace. */
const recalcs = async (cdp: CDPSession, action: () => Promise<void>): Promise<number[]> => {
  const events: Array<{ name?: string; args?: { elementCount?: number } }> = [];

  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value));
  const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));

  await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await action();
  await cdp.send('Tracing.end');
  await done;

  return events.filter(event => event.name === 'UpdateLayoutTree').map(event => event.args?.elementCount ?? 0);
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('inline toolbar restyle', () => {
  test('a double-click restyles the toolbar card at most twice', async ({ page }) => {
    await createEditor(page);
    const paragraph = page.locator(PARAGRAPH_SELECTOR);
    const box = await paragraph.boundingBox();

    if (box === null) throw new Error('no paragraph box');
    // Warm up: the first open loads fonts and lazy code.
    await page.mouse.dblclick(box.x + 10, box.y + box.height / 2);
    await expect(page.locator(TOOLBAR_SELECTOR)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
    await settle(page);

    const cdp = await page.context().newCDPSession(page);
    const counts = await recalcs(cdp, async () => {
      await page.mouse.dblclick(box.x + 10, box.y + box.height / 2);
      await expect(page.locator(TOOLBAR_SELECTOR)).toBeVisible();
      await settle(page);
    });
    const size = await page.locator(TOOLBAR_SELECTOR).evaluate(card => card.querySelectorAll('*').length + 1);
    const passes = counts.filter(count => count >= size * 0.8);

    await cdp.detach();

    expect(size).toBeGreaterThan(40);
    // The size clone and the placement read each restyle the card. An inherited
    // value (pointer-events, a custom property) changed on the card after that
    // read restyles every row a third time.
    expect(passes.length, `recalcs: ${counts.join(',')}, card ${size}`).toBeLessThanOrEqual(2);
  });

  test('Escape restyles the card once, for its fading copy', async ({ page }) => {
    await createEditor(page);
    const paragraph = page.locator(PARAGRAPH_SELECTOR);
    const box = await paragraph.boundingBox();

    if (box === null) throw new Error('no paragraph box');
    // Warm up: the first open loads fonts and lazy code.
    await page.mouse.dblclick(box.x + 10, box.y + box.height / 2);
    await expect(page.locator(TOOLBAR_SELECTOR)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
    await page.mouse.dblclick(box.x + 10, box.y + box.height / 2);
    await expect(page.locator(TOOLBAR_SELECTOR)).toBeVisible();
    await settle(page);

    const size = await page.locator(TOOLBAR_SELECTOR).evaluate(card => card.querySelectorAll('*').length + 1);
    const cdp = await page.context().newCDPSession(page);
    const counts = await recalcs(cdp, async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator(TOOLBAR_SELECTOR)).toHaveCount(0);
      await settle(page);
    });
    const passes = counts.filter(count => count >= size * 0.8);

    await cdp.detach();

    expect(size).toBeGreaterThan(40);
    // The fading copy is new, so it is styled once. The closing card is gone
    // in the same task, so restyling it for an exit motion is waste.
    expect(passes.length, `recalcs: ${counts.join(',')}, card ${size}`).toBeLessThanOrEqual(1);
  });
});
