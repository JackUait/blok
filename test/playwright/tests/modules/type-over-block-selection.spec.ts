import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '../../../../types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { htmlOf } from '../helpers/saved-as-html';

const HOLDER_ID = 'blok';
const PARAGRAPH_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="block-wrapper"][data-blok-component="paragraph"]`;

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const getParagraphByIndex = (page: Page, index: number): Locator =>
  page.locator(`:nth-match(${PARAGRAPH_SELECTOR}, ${index + 1})`);

const createBlok = async (page: Page, texts: string[]): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });

  await page.evaluate(async ({ holder, texts: t }) => {
    const blok = new window.Blok({
      holder,
      data: { blocks: t.map((text) => ({ type: 'paragraph', data: { text } })) },
    });
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, texts });
};

const dumpTexts = async (page: Page): Promise<Array<unknown>> =>
  page.evaluate(async () => {
    const instance = window.blokInstance;

    if (!instance) {
      return [];
    }
    const data: OutputData = await instance.save();

    return data.blocks.map((b) => b.data.text);
  }).then((texts) => texts.map((text) => htmlOf(text)));

const selectBlockRange = async (page: Page, fromIndex: number, toIndex: number): Promise<void> => {
  await getParagraphByIndex(page, fromIndex).click();

  for (let index = fromIndex; index < toIndex; index += 1) {
    await page.keyboard.press('Shift+ArrowDown');
  }
};

test.describe('modules/type-over-block-selection', () => {
  test.beforeAll(() => ensureBlokBundleBuilt());
  test.beforeEach(async ({ page }) => { await gotoTestPage(page); });

  // RULES K2 (Notion, measured on 29 kinds): a letter on a block selection does nothing.
  test('typing over a cross-block selection changes nothing and keeps every block selected', async ({ page }) => {
    await createBlok(page, ['Hello world', 'Second block', 'Foobar tail']);

    await selectBlockRange(page, 0, 2);
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);

    await page.keyboard.type('X');

    await expect.poll(() => dumpTexts(page)).toEqual(['Hello world', 'Second block', 'Foobar tail']);
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);
  });

  test('typing over a subset selection changes nothing and keeps the subset selected', async ({ page }) => {
    await createBlok(page, ['One', 'Two', 'Three', 'Four']);

    await selectBlockRange(page, 0, 2);
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);

    await page.keyboard.type('Z');

    await expect.poll(() => dumpTexts(page)).toEqual(['One', 'Two', 'Three', 'Four']);
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);
  });
});
