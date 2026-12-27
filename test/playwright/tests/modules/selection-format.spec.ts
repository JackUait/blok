import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '../../../../types';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { modKey } from '../helpers/mod-key';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { countStyled } from '../helpers/style-trace';

const HOLDER_ID = 'blok';
const SELECTED = '[data-blok-selected="true"]';
const isMac = process.platform === 'darwin';
const MOD = isMac ? 'Meta' : 'Control';
const UNDO = `${MOD}+z`;

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const turnInto = (digit: number): string => isMac ? `Meta+Alt+Digit${digit}` : `Control+Shift+Digit${digit}`;

const createBlok = async (page: Page, blocks: Array<{ id?: string; type: string; data: Record<string, unknown>; content?: string[]; parent?: string }>): Promise<void> => {
  await page.evaluate(async ({ holder, blocks: initial }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initial } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks });
};

type Shape = { type: string } & Record<string, unknown>;

/** Type plus the data fields a test cares about, text as HTML. */
const shapes = async (page: Page, fields: string[] = ['text', 'level', 'style', 'backgroundColor', 'textColor']): Promise<Shape[]> => {
  const saved = await page.evaluate(async () => {
    const data: OutputData | undefined = await window.blokInstance?.save();

    return data?.blocks ?? [];
  });

  return blocksAsHtml(saved).map((block) => {
    const data: Record<string, unknown> = block.data;
    const picked: Shape = { type: block.type };

    for (const field of fields) {
      if (data[field] !== undefined) {
        picked[field] = data[field];
      }
    }

    return picked;
  });
};

/** Lets a key that wrongly converted or recoloured finish before the check. */
const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  setTimeout(resolve, 300);
}));

/** Selects blocks `0..count-1` the keyboard way: caret in the first, Escape, then Shift+Down. */
const selectFirst = async (page: Page, count: number): Promise<void> => {
  const first = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-testid="block-wrapper"]`).first();

  await first.locator('[contenteditable="true"]').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator(SELECTED)).toHaveCount(1);

  for (let index = 1; index < count; index += 1) {
    await page.keyboard.press('Shift+ArrowDown');
  }

  await expect(page.locator(SELECTED)).toHaveCount(count);
};

test.describe('modules/selection-format: format shortcuts act on every selected block', () => {
  test.beforeAll(() => ensureBlokBundleBuilt());
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test.describe('turn into (Cmd+Alt+digit)', () => {
    const MIXED = [
      { type: 'paragraph', data: { text: 'One' } },
      { type: 'header', data: { text: 'Two', level: 2 } },
      { type: 'list', data: { text: 'Three', style: 'unordered' } },
    ];

    const cases: Array<{ digit: number; expected: (text: string) => Shape }> = [
      { digit: 0, expected: (text) => ({ type: 'paragraph', text }) },
      { digit: 1, expected: (text) => ({ type: 'header', text, level: 1 }) },
      { digit: 2, expected: (text) => ({ type: 'header', text, level: 2 }) },
      { digit: 3, expected: (text) => ({ type: 'header', text, level: 3 }) },
      // On Win/Linux, Ctrl+Shift+7 is the checklist shortcut and wins over toggle (selection-format.ts).
      { digit: 7, expected: (text) => (isMac ? { type: 'toggle', text } : { type: 'list', style: 'checklist', text }) },
    ];

    for (const { digit, expected } of cases) {
      test(`digit ${digit} turns all three mixed blocks, keeps them selected, and one undo restores`, async ({ page }) => {
        await createBlok(page, MIXED);
        const before = await shapes(page);

        await selectFirst(page, 3);
        await page.keyboard.press(turnInto(digit));

        await expect.poll(() => shapes(page)).toEqual(['One', 'Two', 'Three'].map(expected));
        await expect(page.locator(SELECTED)).toHaveCount(3);

        await page.keyboard.press(UNDO);

        await expect.poll(() => shapes(page)).toEqual(before);
        await expect(page.locator(SELECTED)).toHaveCount(3);
      });
    }

    test('many lines are styled once, not again for the selection put back on them', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'reads a Chromium trace');
      const LINES = 200;
      const turned = page.locator(`${SELECTED} [role="listitem"]`);

      await createBlok(page, Array.from({ length: LINES }, (_, at) => ({ type: 'paragraph', data: { text: `Line ${at}` } })));
      await selectFirst(page, 1);
      await page.keyboard.press(`${MOD}+a`);
      await expect(page.locator(SELECTED)).toHaveCount(LINES);

      const styled = await countStyled(page, async () => {
        await page.keyboard.press(isMac ? 'Meta+Shift+Digit5' : 'Control+Shift+Digit5');
        await expect(turned).toHaveCount(LINES);
        await settle(page);
      }, { atLeast: LINES * 2 });

      // One pass styles each line's 13 elements. A selection read before the frame adds a pass.
      expect(styled).toBeLessThan(LINES * 16);
    });

    test('a selection made with Cmd+A turns the same way', async ({ page }) => {
      await createBlok(page, MIXED);

      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      // Text, then the block, then every block.
      await page.keyboard.press(`${MOD}+a`);
      await page.keyboard.press(`${MOD}+a`);
      await page.keyboard.press(`${MOD}+a`);
      await expect(page.locator(SELECTED)).toHaveCount(3);

      await page.keyboard.press(turnInto(1));

      await expect.poll(async () => (await shapes(page)).map((block) => block.level)).toEqual([1, 1, 1]);
      await expect(page.locator(SELECTED)).toHaveCount(3);
    });

    test('at a caret, digit 7 turns the line into a toggle (Mac) or checklist (Win/Linux)', async ({ page }) => {
      await createBlok(page, [{ type: 'paragraph', data: { text: 'Line' } }]);

      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      await page.keyboard.press(turnInto(7));

      await expect.poll(() => shapes(page)).toEqual([
        isMac ? { type: 'toggle', text: 'Line' } : { type: 'list', style: 'checklist', text: 'Line' },
      ]);
    });

    test('at a caret, digit 9 does nothing while the page tool cannot take text', async ({ page }) => {
      await createBlok(page, [{ type: 'paragraph', data: { text: 'Line' } }]);

      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      await page.keyboard.press(turnInto(9));

      await settle(page);
      expect(await shapes(page)).toEqual([{ type: 'paragraph', text: 'Line' }]);
      await expect(page.locator('[data-blok-testid="notification-error"]')).toHaveCount(0);
    });

    test('an image in the set makes the key do nothing', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'image', data: { url: PIXEL } },
      ]);
      const before = await shapes(page, []);

      await selectFirst(page, 2);
      await page.keyboard.press(turnInto(1));

      await settle(page);
      expect(await shapes(page, [])).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(2);
    });

    test('Cmd/Ctrl+Shift+5/6/7 make lists on a selection, as they do at a caret', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'header', data: { text: 'Two', level: 2 } },
      ]);

      await selectFirst(page, 2);

      for (const [digit, style] of [[5, 'unordered'], [6, 'ordered'], [7, 'checklist']] as const) {
        await page.keyboard.press(`${MOD}+Shift+Digit${digit}`);

        await expect.poll(() => shapes(page, ['style'])).toEqual([{ type: 'list', style }, { type: 'list', style }]);
        await expect(page.locator(SELECTED)).toHaveCount(2);
      }
    });

    test('digit 8 turns two text blocks into code', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'alpha' } },
        { type: 'toggle', data: { text: 'beta' } },
      ]);

      await selectFirst(page, 2);
      await page.keyboard.press(turnInto(8));

      await expect.poll(async () => (await shapes(page, [])).map((block) => block.type)).toEqual(['code', 'code']);
      await expect(page.locator(SELECTED)).toHaveCount(2);
    });

    test('code turns into text, as in Notion', async ({ page }) => {
      await createBlok(page, [
        { type: 'quote', data: { text: 'Said' } },
        { type: 'code', data: { code: 'let a = 1' } },
      ]);

      await selectFirst(page, 2);
      await page.keyboard.press(turnInto(0));

      await expect.poll(async () => (await shapes(page, [])).map((block) => block.type)).toEqual(['paragraph', 'paragraph']);
      await expect(page.locator(SELECTED)).toHaveCount(2);
    });

    test('a block that cannot turn (divider) in the set makes the key do nothing', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'divider', data: {} },
        { type: 'paragraph', data: { text: 'Three' } },
      ]);
      const before = await shapes(page);

      await selectFirst(page, 3);
      await page.keyboard.press(turnInto(1));

      await settle(page);
      expect(await shapes(page)).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(3);
    });

    test('a callout in the set makes the key do nothing', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'callout', data: { text: 'Note' } },
      ]);
      const before = await shapes(page, []);

      await selectFirst(page, 2);
      await page.keyboard.press(turnInto(1));

      await settle(page);
      expect(await shapes(page, [])).toEqual(before);
    });
  });

  test.describe('Cmd+Shift+H (last used colour)', () => {
    test('colours every selected block, then clears it, each in one undo step', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'header', data: { text: 'Two', level: 2 } },
        { type: 'toggle', data: { text: 'Three' } },
      ]);
      const before = await shapes(page);

      await selectFirst(page, 3);
      await page.keyboard.press(`${MOD}+Shift+KeyH`);

      // Notion's default last used colour is the yellow background.
      await expect.poll(async () => (await shapes(page)).map((block) => block.backgroundColor)).toEqual(['yellow', 'yellow', 'yellow']);
      await expect(page.locator(SELECTED)).toHaveCount(3);

      await page.keyboard.press(`${MOD}+Shift+KeyH`);

      await expect.poll(() => shapes(page)).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(3);

      await page.keyboard.press(UNDO);

      await expect.poll(async () => (await shapes(page)).map((block) => block.backgroundColor)).toEqual(['yellow', 'yellow', 'yellow']);

      await page.keyboard.press(UNDO);

      await expect.poll(() => shapes(page)).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(3);
    });

    test('a block with no block colour (divider) in the set makes it do nothing', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'divider', data: {} },
      ]);
      const before = await shapes(page);

      await selectFirst(page, 2);
      await page.keyboard.press(`${MOD}+Shift+KeyH`);

      await settle(page);
      expect(await shapes(page)).toEqual(before);
    });
  });

  test.describe('marks over the whole text', () => {
    test('Cmd+B on two blocks, one already bold, bolds both; again unbolds both; one undo each', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'plain' } },
        { type: 'header', data: { text: '<strong>bold</strong>', level: 2 } },
      ]);
      const before = await shapes(page);

      await selectFirst(page, 2);
      await page.keyboard.press(`${MOD}+b`);

      await expect.poll(async () => (await shapes(page)).map((block) => block.text)).toEqual(['<strong>plain</strong>', '<strong>bold</strong>']);
      await expect(page.locator(SELECTED)).toHaveCount(2);

      await page.keyboard.press(`${MOD}+b`);

      await expect.poll(async () => (await shapes(page)).map((block) => block.text)).toEqual(['plain', 'bold']);
      await expect(page.locator(SELECTED)).toHaveCount(2);

      await page.keyboard.press(UNDO);

      await expect.poll(async () => (await shapes(page)).map((block) => block.text)).toEqual(['<strong>plain</strong>', '<strong>bold</strong>']);

      await page.keyboard.press(UNDO);

      await expect.poll(() => shapes(page)).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(2);
    });

    const MARKS: Array<{ key: string; tag: string }> = [
      { key: `${MOD}+i`, tag: 'i' },
      { key: `${MOD}+u`, tag: 'u' },
      { key: `${MOD}+Shift+s`, tag: 's' },
    ];

    for (const { key, tag } of MARKS) {
      test(`${key} marks the whole text of three mixed blocks, and one undo restores`, async ({ page }) => {
        await createBlok(page, [
          { type: 'paragraph', data: { text: 'One <strong>two</strong>' } },
          { type: 'list', data: { text: 'Three', style: 'unordered' } },
          { type: 'toggle', data: { text: 'Four' } },
        ]);
        const before = await shapes(page);

        await selectFirst(page, 3);
        await page.keyboard.press(key);

        await expect.poll(async () => (await shapes(page)).map((block) => block.text)).toEqual([
          // Saved rich text puts the bold outside the new mark.
          `<${tag}>One </${tag}><strong><${tag}>two</${tag}></strong>`,
          `<${tag}>Three</${tag}>`,
          `<${tag}>Four</${tag}>`,
        ]);
        await expect(page.locator(SELECTED)).toHaveCount(3);

        await page.keyboard.press(UNDO);

        await expect.poll(() => shapes(page)).toEqual(before);
        await expect(page.locator(SELECTED)).toHaveCount(3);
      });
    }

    test('Cmd+B on a selected toggle marks its own text, not its child', async ({ page }) => {
      await createBlok(page, [
        { id: 'tgl', type: 'toggle', data: { text: 'Parent', isOpen: true }, content: ['kid'] },
        { id: 'kid', type: 'paragraph', data: { text: 'Child' }, parent: 'tgl' },
      ]);

      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`, { hasText: 'Parent' }).click();
      await page.keyboard.press('Escape');
      await expect(page.locator(SELECTED).first()).toBeVisible();

      await page.keyboard.press(`${MOD}+b`);

      await expect.poll(async () => (await shapes(page, ['text'])).map((block) => block.text)).toEqual(['<strong>Parent</strong>', 'Child']);
    });

    test('a block with no text (divider) in the set makes Cmd+B do nothing', async ({ page }) => {
      await createBlok(page, [
        { type: 'paragraph', data: { text: 'One' } },
        { type: 'divider', data: {} },
      ]);
      const before = await shapes(page);

      await selectFirst(page, 2);
      await page.keyboard.press(`${MOD}+b`);

      await settle(page);
      expect(await shapes(page)).toEqual(before);
      await expect(page.locator(SELECTED)).toHaveCount(2);
    });
  });

  test.describe('a key with no text to act on stays free for the page', () => {
    const LINK_INPUT = '[data-blok-link-tool-input-opened="true"]';
    const TEXTS = [
      { type: 'paragraph', data: { text: 'One' } },
      { type: 'paragraph', data: { text: 'Two' } },
    ];

    /** Presses Cmd or Ctrl with a key and tells whether Blok took it from the page. */
    const isTaken = async (page: Page, key: string): Promise<boolean> => {
      await page.evaluate(() => {
        document.documentElement.removeAttribute('data-key-taken');
        window.addEventListener('keydown', function onKey(event) {
          if (['Meta', 'Control', 'Shift'].includes(event.key)) {
            return;
          }
          window.removeEventListener('keydown', onKey);
          document.documentElement.setAttribute('data-key-taken', String(event.defaultPrevented));
        });
      });
      await page.keyboard.press(`${await modKey(page)}+${key}`);

      return await page.evaluate(() => document.documentElement.getAttribute('data-key-taken')) === 'true';
    };

    test('Cmd+K with whole blocks selected', async ({ page }) => {
      await createBlok(page, TEXTS);
      const before = await shapes(page);

      await selectFirst(page, 2);

      expect(await isTaken(page, 'k')).toBe(false);
      await settle(page);
      await expect(page.locator(LINK_INPUT)).toHaveCount(0);
      await expect(page.locator(SELECTED)).toHaveCount(2);
      expect(await shapes(page)).toEqual(before);
    });

    test('a mark key when a selected block has no text', async ({ page }) => {
      await createBlok(page, [TEXTS[0], { type: 'divider', data: {} }]);
      const before = await shapes(page);

      await selectFirst(page, 2);

      expect(await isTaken(page, 'e')).toBe(false);
      await settle(page);
      expect(await shapes(page)).toEqual(before);
    });

    test('Cmd+K after the selected block was deleted', async ({ page }) => {
      await createBlok(page, TEXTS);
      await selectFirst(page, 1);
      await page.keyboard.press('Backspace');
      await expect(page.locator(SELECTED)).toHaveCount(0);
      expect(await page.evaluate(() => window.getSelection()?.rangeCount)).toBe(0);

      expect(await isTaken(page, 'k')).toBe(false);
      await expect(page.locator(LINK_INPUT)).toHaveCount(0);
    });

    test('Cmd+K in a field of the page, after a click in the text', async ({ page }) => {
      await createBlok(page, TEXTS);
      await page.evaluate(() => {
        const field = document.createElement('input');

        field.setAttribute('aria-label', 'Outside');
        document.getElementById('blok')?.after(field);
      });
      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      await page.getByLabel('Outside').click();

      expect(await isTaken(page, 'k')).toBe(false);
      await expect(page.locator(LINK_INPUT)).toHaveCount(0);
    });

    for (const key of ['k', 'Shift+h']) {
      test(`Cmd+${key} at a plain caret, where its tool cannot act`, async ({ page }) => {
        await createBlok(page, TEXTS);
        const before = await shapes(page);

        await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();

        expect(await isTaken(page, key)).toBe(false);
        await settle(page);
        await expect(page.locator(LINK_INPUT)).toHaveCount(0);
        expect(await shapes(page)).toEqual(before);
      });
    }

    test('Cmd+K at a caret inside a link, which its tool cannot open there', async ({ page }) => {
      await createBlok(page, [{ type: 'paragraph', data: { text: '<a href="https://inside.example">inside</a>' } }]);
      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');

      expect(await isTaken(page, 'k')).toBe(false);
      await expect(page.locator(LINK_INPUT)).toHaveCount(0);
    });

    for (const [key, tag] of [['u', 'u'], ['e', 'code']]) {
      test(`Cmd+${key} at a plain caret still marks the next letters`, async ({ page }) => {
        await createBlok(page, TEXTS);
        const text = page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first();

        await text.click();
        await page.keyboard.press('End');

        expect(await isTaken(page, key)).toBe(true);
        await page.keyboard.type('x');
        expect(await text.innerHTML()).toMatch(new RegExp(`<${tag}[^>]*>[^<]*x`));
      });
    }

    test('Cmd+K on selected text still opens the link menu', async ({ page }) => {
      await createBlok(page, TEXTS);
      await page.locator(`${BLOK_INTERFACE_SELECTOR} [contenteditable="true"]`).first().click();
      await page.keyboard.press('Shift+Home');
      await expect(page.getByTestId('inline-toolbar')).toBeVisible();

      expect(await isTaken(page, 'k')).toBe(true);
      await expect(page.locator(LINK_INPUT)).toBeVisible();
    });
  });

  test('Cmd+Alt+T opens every toggle while blocks are selected, and the selection stays', async ({ page }) => {
    await createBlok(page, [
      { type: 'paragraph', data: { text: 'One' } },
      { type: 'toggle', data: { text: 'Closed toggle' } },
      { type: 'paragraph', data: { text: 'Three' } },
    ]);

    const toggle = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-toggle-open]`).first();

    await expect(toggle).toHaveAttribute('data-blok-toggle-open', 'false');

    await selectFirst(page, 2);
    await page.keyboard.press(isMac ? 'Meta+Alt+KeyT' : 'Control+Alt+KeyT');

    await expect(toggle).toHaveAttribute('data-blok-toggle-open', 'true');
    await expect(page.locator(SELECTED)).toHaveCount(2);

    await page.keyboard.press(isMac ? 'Meta+Alt+KeyT' : 'Control+Alt+KeyT');

    await expect(toggle).toHaveAttribute('data-blok-toggle-open', 'false');
    await expect(page.locator(SELECTED)).toHaveCount(2);
  });
});
