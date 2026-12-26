/**
 * What a page downloads to be read, and what the switch to editing changes.
 * Editing code is one chunk, from src/components/modules/editing/kit.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const EDITING_KIT = /\/kit-[\w-]+\.mjs/;
/** Chunks named like the sheets a document of text has no use for. Code chunks can share the name. */
const SHEET_NAMES = /\/(?:database|media|block-preview)-[\w-]+\.mjs/;

const TEXT = 'A line of text that a reader can select.';
const documentOfText: OutputBlockData[] = [
  { id: 'open', type: 'toggle', data: { text: 'Open' }, content: ['inside-open'] },
  { id: 'inside-open', type: 'paragraph', data: { text: TEXT }, parent: 'open' },
  { id: 'closed', type: 'toggle', data: { text: 'Closed' }, content: ['inside-closed'] },
  { id: 'inside-closed', type: 'paragraph', data: { text: TEXT }, parent: 'closed' },
  ...Array.from({ length: 80 }, (_, index): OutputBlockData => ({ id: `p${index}`, type: 'paragraph', data: { text: `${index}. ${TEXT}` } })),
];

const open = async (page: Page, readOnly: boolean, blocks = documentOfText): Promise<string[]> => {
  const requests: string[] = [];

  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ readOnly: isReading, blocks: given }) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const blok = new window.Blok({ holder, readOnly: isReading, data: { blocks: given } });

    window.blokInstance = blok;
    await blok.isReady;
    // The idle work runs before this one.
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
  }, { readOnly, blocks });

  return requests;
};

const sheetsIn = async (page: Page, requests: string[]): Promise<string[]> => {
  const named = [...new Set(requests.filter((path) => SHEET_NAMES.test(path)))];
  const bodies = await Promise.all(named.map(async (path) => (await page.request.get(new URL(path, page.url()).href)).text()));

  return named.filter((_path, index) => bodies[index].includes('tailwindcss v'));
};

const setReadOnly = (page: Page, state: boolean): Promise<boolean | undefined> =>
  page.evaluate((next) => window.blokInstance?.readOnly.toggle(next), state);

const block = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

test.describe('A page that is only read', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('downloads no editing code and no unused sheet until editing turns on', async ({ page }) => {
    const requests = await open(page, true);

    expect(requests.filter((path) => EDITING_KIT.test(path))).toEqual([]);
    expect(await sheetsIn(page, requests)).toEqual([]);

    await setReadOnly(page, false);
    expect(requests.filter((path) => EDITING_KIT.test(path))).toHaveLength(1);
    await expect.poll(async () => (await sheetsIn(page, requests)).length).toBe(3);
  });

  test('a page that can be edited has its editing code when it is ready', async ({ page }) => {
    const requests = await open(page, false);

    expect(requests.filter((path) => EDITING_KIT.test(path))).toHaveLength(1);
    await block(page, 'p0').getByText(TEXT).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Typed.');
    await expect(block(page, 'p0')).toContainText('Typed.');
  });

  test('keeps its place, its toggles and its text over the switch to editing and back', async ({ page }) => {
    await open(page, true);
    const top = (): Promise<number> => block(page, 'p60').evaluate((node) => Math.round(node.getBoundingClientRect().top));

    // Open is personal, so a reader opens it.
    await block(page, 'open').getByRole('button').first().click();
    await expect(block(page, 'inside-open')).toBeVisible();
    await expect(block(page, 'inside-closed')).toBeHidden();
    await block(page, 'p60').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const before = await top();

    for (const state of [false, true, false]) {
      await setReadOnly(page, state);
      await expect.poll(top).toBe(before);
      expect(await block(page, 'inside-open').evaluate((node) => node.getClientRects().length > 0)).toBe(true);
      expect(await block(page, 'inside-closed').evaluate((node) => node.getClientRects().length > 0)).toBe(false);
    }

    await block(page, 'p60').getByText(TEXT).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' /');
    await expect(page.getByTestId('toolbox-popover').getByTestId('popover-container')).toBeVisible();
  });

  test('a reader still selects blocks with the keys and copies them', async ({ page }) => {
    await open(page, true);
    await block(page, 'p0').getByText(TEXT).selectText();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-selected="true"]').first()).toBeAttached();
    const copied = await page.evaluate(() => {
      const data = new DataTransfer();

      document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));

      return data.getData('text/plain');
    });

    expect(copied).toContain(TEXT);
    await page.keyboard.press('Backspace');
    expect(await page.evaluate(() => window.blokInstance?.blocks.getBlocksCount())).toBe(documentOfText.length);
  });

  test('stays readable when the download fails, and the next switch can edit', async ({ page }) => {
    const failures = { left: 1 };

    await page.route(EDITING_KIT, (route) => {
      failures.left -= 1;

      return failures.left >= 0 ? route.abort() : route.continue();
    });
    await open(page, true);

    expect(await setReadOnly(page, false)).toBe(true);
    await expect(block(page, 'p0')).toContainText(TEXT);
    expect(await setReadOnly(page, false)).toBe(false);
    await block(page, 'p0').getByText(TEXT).click();
    await page.keyboard.type('X');
    await expect(block(page, 'p0')).toContainText('X');
  });
});
