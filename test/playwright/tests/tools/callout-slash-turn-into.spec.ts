// test/playwright/tests/tools/callout-slash-turn-into.spec.ts
//
// Notion's "/callout" lists two rows (seen live 2026-12-10): "Callout" puts a
// new callout below the line, "Callout · Turn into" makes the line itself one.

import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const PARAGRAPH = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`;
const PLAIN_ROW = '[data-blok-item-name="callout"]';
const TURN_INTO_ROW = '[data-blok-item-name="callout-turn-into"]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createBlok = async (page: Page, data?: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, ...(initialData ? { data: initialData } : {}) });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data ?? null });
};

const saved = async (page: Page): Promise<Array<{ type: string; parent?: string; text: string }>> => page.evaluate(async () => {
  const output = await window.blokInstance?.save();

  // Text saves as rich-text segments.
  const plain = (text: unknown): string => {
    if (Array.isArray(text)) {
      return text.map((segment: { text?: unknown }) => (typeof segment.text === 'string' ? segment.text : '')).join('');
    }

    return typeof text === 'string' ? text : '';
  };

  return (output?.blocks ?? []).map((block) => ({
    type: block.type,
    parent: block.parent,
    text: plain(block.data.text),
  }));
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('"/callout" lists Callout and then "Callout · Turn into"', async ({ page }) => {
  await createBlok(page);
  await page.locator(PARAGRAPH).first().click();
  await page.keyboard.type('/callout', { delay: 30 });

  await expect(page.locator(PLAIN_ROW)).toBeVisible();
  await expect(page.locator(TURN_INTO_ROW)).toBeVisible();
  await expect(page.locator(TURN_INTO_ROW)).toContainText('Callout');
  await expect(page.locator(TURN_INTO_ROW)).toContainText('Turn into');

  const order = await page.locator(`${PLAIN_ROW}, ${TURN_INTO_ROW}`).evaluateAll((rows) => rows.map((row) => row.getAttribute('data-blok-item-name')));

  expect(order).toEqual(['callout', 'callout-turn-into']);
});

test('a bare "/" does not list the Turn into row', async ({ page }) => {
  await createBlok(page);
  await page.locator(PARAGRAPH).first().click();
  await page.keyboard.type('/', { delay: 30 });

  await expect(page.locator(PLAIN_ROW)).toBeVisible();
  await expect(page.locator(TURN_INTO_ROW)).toBeHidden();
});

test('with text on the line, Callout keeps the text and puts a new callout below', async ({ page }) => {
  await createBlok(page, { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'hello' } }] });
  await page.locator(PARAGRAPH).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' /callout', { delay: 30 });
  await page.locator(PLAIN_ROW).click();

  const blocks = await saved(page);

  expect(blocks[0].type).toBe('paragraph');
  expect(blocks[0].text.trim()).toBe('hello');
  expect(blocks[1].type).toBe('callout');
  await expect(page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-tool="callout"] [contenteditable]`).first()).toBeFocused();
});

test('Callout · Turn into makes the line a callout that keeps its text, and selects it', async ({ page }) => {
  await createBlok(page, { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'hello' } }] });
  await page.locator(PARAGRAPH).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' /callout', { delay: 30 });
  await page.locator(TURN_INTO_ROW).click();

  const blocks = await saved(page);

  expect(blocks.map((block) => block.type)).toEqual(['callout', 'paragraph']);
  expect(blocks[1].parent).toBeDefined();
  expect(blocks[1].text.trim()).toBe('hello');
  await expect(page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-selected="true"] [data-blok-tool="callout"]`)).toBeVisible();
});
