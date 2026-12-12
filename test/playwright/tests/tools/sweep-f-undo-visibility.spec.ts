import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

// Reads the DOM: the saved text is rich-text runs, and a hidden block still has its text.
const texts = async (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(
  Array.from(document.querySelectorAll('[data-blok-id]')).map(holder => {
    const own = Array.from(holder.querySelectorAll('[contenteditable="true"]')).find(element => element.closest('[data-blok-id]') === holder);

    return [holder.getAttribute('data-blok-id') ?? '', own?.textContent ?? ''];
  })
));

const p = (id: string, text: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

const TITLES: Array<{ name: string; title: OutputBlockData }> = [
  { name: 'toggle', title: { id: 'f-t', type: 'toggle', data: { text: 'Title' }, content: ['f-k1', 'f-k2'] } },
  { name: 'toggle heading', title: { id: 'f-t', type: 'header', data: { text: 'Title', level: 2, isToggleable: true }, content: ['f-k1', 'f-k2'] } },
];

test.describe('sweep F: Delete at the end of a collapsed title', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('control: End puts the caret at the end of the collapsed title', async ({ page }) => {
    await createBlok(page, [p('f-above', 'above'), TITLES[0].title, p('f-k1', 'kid one', 'f-t'), p('f-k2', 'kid two', 'f-t'), p('f-below', 'below')]);

    await page.locator('[data-blok-id="f-t"] [contenteditable="true"]').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('x');

    expect((await texts(page))['f-t']).toBe('Titlex');
  });

  for (const { name, title } of TITLES) {
    test(`${name}: Delete then typing never edits the hidden child`, async ({ page }) => {
      await createBlok(page, [p('f-above', 'above'), title, p('f-k1', 'kid one', 'f-t'), p('f-k2', 'kid two', 'f-t'), p('f-below', 'below')]);

      await expect(page.locator('[data-blok-id="f-k1"]')).toBeHidden();

      const input = page.locator('[data-blok-id="f-t"] [contenteditable="true"]').first();

      await input.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Delete');
      await page.keyboard.type('x');

      const after = await texts(page);

      expect(after['f-k1']).toBe('kid one');
      expect(after['f-k2']).toBe('kid two');
      await expect(page.locator('[data-blok-id="f-k1"]')).toBeHidden();
      // The line below joins the title; the caret stays at the join point.
      expect(after['f-t']).toBe('Titlexbelow');
      expect(after['f-below']).toBeUndefined();
    });
  }
});
