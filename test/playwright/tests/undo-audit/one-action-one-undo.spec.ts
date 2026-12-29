import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

declare global {
  interface Window {
    blokInstance?: Blok;
    defaultBlockTools: Record<string, { class: unknown }>;
    clockJump?: number;
  }
}

/** While `clockJump` is set, each look at the clock finds it that much later: a slow machine. */
const boot = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    const skew = { ms: 0 };

    Date.now = (): number => {
      skew.ms += window.clockJump ?? 0;

      return now() + skew.ms;
    };
  });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (list) => {
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder: 'blok', tools: window.defaultBlockTools, data: { blocks: list } });
    await window.blokInstance.isReady;
  }, blocks);
};

const setClockJump = (page: Page, ms: number): Promise<void> => page.evaluate((jump) => {
  window.clockJump = jump;
}, ms);

/** Drag from after the second letter of the first paragraph to after the second letter of the last one. */
const selectAcross = async (page: Page): Promise<void> => {
  const pointIn = (id: string): Promise<{ x: number; y: number }> =>
    page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).evaluate((field) => {
      const range = document.createRange();

      if (field.firstChild === null) {
        throw new Error('no text to select');
      }
      range.setStart(field.firstChild, 0);
      range.setEnd(field.firstChild, 2);
      const { right, top, height } = range.getBoundingClientRect();

      return { x: right, y: top + height / 2 };
    });
  const from = await pointIn('a');
  const to = await pointIn('z');

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};

const texts = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-id] [contenteditable="true"]')).map(field => field.textContent ?? ''));

const PARAGRAPHS: OutputData['blocks'] = [
  { id: 'a', type: 'paragraph', data: { text: 'alpha one' } },
  { id: 'b', type: 'paragraph', data: { text: 'beta two' } },
  { id: 'z', type: 'paragraph', data: { text: 'zeta end' } },
];
const START = ['alpha one', 'beta two', 'zeta end'];

const ACTIONS: Array<[string, string, string[]]> = [
  ['Backspace', 'Backspace', ['alta end']],
  ['Delete', 'Delete', ['alta end']],
  ['a letter', 'x', ['alxta end']],
  ['Enter', 'Enter', ['al', 'ta end']],
  ['cut', `${MOD}+x`, ['alta end']],
];

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('one action is one undo step on a slow machine', () => {
  for (const [name, key, result] of ACTIONS) {
    test(`${name} over a selection of three paragraphs`, async ({ page, browserName }) => {
      // WebKit reports a Mac on every system, so the editor waits for Meta there.
      const undoKey = `${browserName === 'webkit' ? 'Meta' : MOD}+z`;

      await boot(page, PARAGRAPHS);
      await selectAcross(page);

      await setClockJump(page, 800);
      await page.keyboard.press(key);
      await expect.poll(() => texts(page)).toEqual(result);
      // Past the save of the last typed text.
      await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 600); }));
      await setClockJump(page, 0);

      await page.keyboard.press(undoKey);
      await expect.poll(() => texts(page)).toEqual(START);
      expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);

      await page.keyboard.press(undoKey.replace('+z', '+Shift+z'));
      await expect.poll(() => texts(page)).toEqual(result);
    });
  }
});
