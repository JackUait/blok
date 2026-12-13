// spec: switching between keyboard and mouse restyles only the focused element, not every control
import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PARAGRAPHS = 150;
const HOST_CONTROLS = 300;

/**
 * Paragraphs that each hold a link, beside a host toolbar of buttons and
 * [tabindex] nodes: the kinds the focus rules name, in playground numbers.
 */
const createControlHeavyPage = async (page: Page): Promise<void> => {
  const data: OutputData = {
    blocks: Array.from({ length: PARAGRAPHS }, (_, i) => ({
      id: `p${i}`,
      type: 'paragraph',
      data: { text: `Line ${i} with <a href="https://example.com/${i}">a link</a> in it` },
    })),
  };

  await page.setViewportSize({ width: 1400, height: 800 });
  await page.evaluate(async ({ holder, blocks, controls }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    document.getElementById('host-toolbar')?.remove();

    const toolbar = document.createElement('div');

    toolbar.id = 'host-toolbar';
    for (let i = 0; i < controls; i++) {
      const button = document.createElement('button');
      const chip = document.createElement('span');

      button.textContent = `b${i}`;
      chip.tabIndex = 0;
      chip.textContent = `c${i}`;
      toolbar.append(button, chip);
    }
    document.body.appendChild(toolbar);

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: blocks });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: data, controls: HOST_CONTROLS });
  await expect(page.locator('[data-blok-element]')).toHaveCount(PARAGRAPHS);
};

/** The modality input-modality.ts last wrote on <html>. */
const modality = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.documentElement.dataset.blokModality);

/** Waits two frames, so the style recalc a gesture scheduled has run. */
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

/**
 * A switch may restyle the focused element and a few others. A rule whose
 * subject names a tag, class or attribute next to :focus-visible restyles
 * every element carrying it instead: 1,000+ here.
 */
const SWITCH_BUDGET = 50;

test.describe('Keyboard and mouse switch', () => {
  test('a key after a click restyles only a handful of elements', async ({ page }) => {
    await createControlHeavyPage(page);
    const line = page.locator('[data-blok-element] [contenteditable]').nth(31);

    await line.click();
    await settle(page);
    await expect.poll(() => modality(page)).toBe('pointer');

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Shift');
      await settle(page);
    });

    await expect.poll(() => modality(page)).toBe('keyboard');
    expect(styled).toBeLessThan(SWITCH_BUDGET);
  });

  test('Enter right after a click restyles a few blocks, not the page', async ({ page }) => {
    await createControlHeavyPage(page);
    const line = page.locator('[data-blok-element] [contenteditable]').nth(31);

    await line.click();
    await page.keyboard.press('End');
    await line.click();
    await settle(page);
    await expect.poll(() => modality(page)).toBe('pointer');
    const elements = await page.evaluate(() => document.querySelectorAll('*').length);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Enter');
      await settle(page);
    });

    await expect(page.locator('[data-blok-element]')).toHaveCount(PARAGRAPHS + 1);
    expect(styled).toBeLessThan(elements / 10);
  });

  test('a click after a key restyles only a handful of elements', async ({ page }) => {
    await createControlHeavyPage(page);
    const line = page.locator('[data-blok-element] [contenteditable]').nth(31);

    await line.click();
    await page.keyboard.press('Shift');
    await settle(page);
    await expect.poll(() => modality(page)).toBe('keyboard');

    const styled = await countStyled(page, async () => {
      await line.click();
      await settle(page);
    });

    await expect.poll(() => modality(page)).toBe('pointer');
    expect(styled).toBeLessThan(SWITCH_BUDGET);
  });

  test('a key with the toolbox open restyles only a handful of elements', async ({ page }) => {
    await createControlHeavyPage(page);
    const line = page.locator('[data-blok-element] [contenteditable]').nth(31);

    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(page.locator('[data-blok-popover-opened="true"] [data-blok-popover-item]').first()).toBeVisible();
    // The opening motion restyles the menu each frame; let it land first.
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    // A real pointer gesture would close the menu, so only the attribute flips.
    await page.evaluate(() => document.documentElement.setAttribute('data-blok-modality', 'pointer'));
    await settle(page);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Shift');
      await settle(page);
    });

    await expect.poll(() => modality(page)).toBe('keyboard');
    expect(styled).toBeLessThan(SWITCH_BUDGET);
  });
});
