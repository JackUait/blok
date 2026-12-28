import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const ENGINE_CHUNK = /\/engine-[^/]*\.mjs/;

declare global {
  interface Window {
    blokInstance?: Blok;
    defaultBlockTools: Record<string, { class: unknown }>;
    changesSeen?: number;
  }
}

const PARAGRAPHS: OutputData['blocks'] = [
  { id: 'a', type: 'paragraph', data: { text: 'alpha one' } },
  { id: 'b', type: 'paragraph', data: { text: 'beta two' } },
  { id: 'z', type: 'paragraph', data: { text: 'zeta end' } },
  { id: 'q', type: 'paragraph', data: { text: 'last line' } },
];
const START = ['alpha one', 'beta two', 'zeta end', 'last line'];

/** Opens the page with the paste code held back until `release`. */
const bootWithoutPasteCode = async (page: Page): Promise<{ release: () => void }> => {
  const gate = { release: (): void => undefined };
  const released = new Promise<void>((resolve) => {
    gate.release = resolve;
  });

  await page.route(ENGINE_CHUNK, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  const asked = page.waitForRequest(ENGINE_CHUNK);

  await page.evaluate(async (list) => {
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.changesSeen = 0;
    window.blokInstance = new window.Blok({
      holder: 'blok',
      tools: window.defaultBlockTools,
      data: { blocks: list },
      onChange: () => {
        window.changesSeen = (window.changesSeen ?? 0) + 1;
      },
    });
    await window.blokInstance.isReady;
  }, PARAGRAPHS);
  // The idle warm-up asks for it, so the hold is on the right file.
  await asked;

  return { release: () => gate.release() };
};

/** The point right after the letter at `offset` of a paragraph. */
const pointIn = (page: Page, id: string, offset: number): Promise<{ x: number; y: number }> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).evaluate((field, end) => {
    const range = document.createRange();

    if (field.firstChild === null) {
      throw new Error('no text');
    }
    range.setStart(field.firstChild, 0);
    range.setEnd(field.firstChild, end);
    const { right, top, height } = range.getBoundingClientRect();

    return { x: right, y: top + height / 2 };
  }, offset);

/** Drags from after "al" to after "ze". */
const selectAcross = async (page: Page): Promise<void> => {
  const from = await pointIn(page, 'a', 2);
  const to = await pointIn(page, 'z', 2);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};

const paste = (page: Page, text: string): Promise<boolean> => page.evaluate((plain) => {
  const clipboardData = new DataTransfer();

  clipboardData.setData('text/plain', plain);
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });

  // Firefox gives a made event an empty clipboard.
  if (event.clipboardData?.getData('text/plain') !== plain) {
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  }
  (document.activeElement ?? document.body).dispatchEvent(event);

  return event.defaultPrevented;
}, text);

const texts = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-id] [contenteditable="true"]')).map(field => field.textContent ?? ''));

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('a paste over text selected across blocks while the paste code loads', () => {
  test('the text stays until the paste lands, and one undo takes both back', async ({ page, browserName }) => {
    // WebKit reports a Mac on every system, so the editor waits for Meta there.
    const undoKey = `${browserName === 'webkit' ? 'Meta' : MOD}+z`;
    const { release } = await bootWithoutPasteCode(page);

    await selectAcross(page);
    expect(await paste(page, 'new')).toBe(true);
    // Past the batch window of onChange.
    await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 600); }));
    expect(await texts(page)).toEqual(START);
    expect(await page.evaluate(() => window.changesSeen)).toBe(0);

    release();
    await expect.poll(() => texts(page)).toEqual(['alnewta end', 'last line']);
    await page.keyboard.press(undoKey);
    await expect.poll(() => texts(page)).toEqual(START);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });

  test('a letter typed over the selection meanwhile stays, after the paste', async ({ page }) => {
    const { release } = await bootWithoutPasteCode(page);

    await selectAcross(page);
    await paste(page, 'new');
    await page.keyboard.press('x');
    await expect.poll(() => texts(page)).toEqual(['alxta end', 'last line']);
    release();
    await expect.poll(() => texts(page)).toEqual(['alnewxta end', 'last line']);
  });

  test('a click and typing in another block meanwhile stay, and the paste lands where it was made', async ({ page }) => {
    const { release } = await bootWithoutPasteCode(page);

    await selectAcross(page);
    await paste(page, 'new');
    const { x, y } = await pointIn(page, 'q', 4);

    await page.mouse.click(x, y);
    await page.keyboard.type('ing');
    await expect.poll(() => texts(page)).toEqual(['alpha one', 'beta two', 'zeta end', 'lasting line']);
    release();
    await expect.poll(() => texts(page)).toEqual(['alnewta end', 'lasting line']);
  });

  test('two pastes land one after the other', async ({ page }) => {
    const { release } = await bootWithoutPasteCode(page);

    await selectAcross(page);
    await paste(page, 'one');
    await paste(page, 'two');
    release();
    await expect.poll(() => texts(page)).toEqual(['alonetwota end', 'last line']);
  });
});
