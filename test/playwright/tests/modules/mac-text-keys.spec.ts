import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { blocksAsHtml } from '../helpers/saved-as-html';

// Blok picks its keys from the user agent, so each describe pins one.
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const TEXT = 'one two three';
/** After "one ". */
const CARET = 4;

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

interface FieldState {
  text: string;
  start: number;
  end: number;
}

const block = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"]`);
const textOf = (page: Page, id: string): Locator => block(page, id).getByRole('textbox');
const code = (page: Page): Locator => textOf(page, 'a').locator('code');
const findBar = (page: Page): Locator => page.getByTestId('find-bar');

/** Puts the caret inside the text, as a click between two letters does. */
const caretInside = async (field: Locator): Promise<void> => {
  await field.click();
  await field.evaluate((element, offset) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();

    window.getSelection()?.collapse(text, offset);
  }, CARET);
};

/** The text and the selection, counted in letters. A space at an edge is saved as a no-break space. */
const stateOf = (field: Locator): Promise<FieldState> => field.evaluate((element) => {
  const selection = window.getSelection();
  const letters = (node: Node | null, offset: number): number => {
    const range = document.createRange();

    range.setStart(element, 0);
    if (node !== null) {
      range.setEnd(node, offset);
    }

    return range.toString().length;
  };

  return {
    text: (element.textContent ?? '').replaceAll('\u00a0', ' '),
    start: letters(selection?.anchorNode ?? null, selection?.anchorOffset ?? 0),
    end: letters(selection?.focusNode ?? null, selection?.focusOffset ?? 0),
  };
});

const mount = async (page: Page): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (text) => {
    document.getElementById('blok')?.remove();
    const plain = document.createElement('div');
    const holder = document.createElement('div');

    plain.contentEditable = 'true';
    plain.setAttribute('data-blok-testid', 'plain-field');
    plain.textContent = text;
    holder.id = 'blok';
    document.body.append(plain, holder);
    const blok = new window.Blok({
      holder: 'blok',
      data: { blocks: [
        { id: 'a', type: 'paragraph', data: { text } },
        { id: 'b', type: 'paragraph', data: { text: 'next' } },
      ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, TEXT);
  await caretInside(textOf(page, 'a'));
};

const LIST_KEYS = [[5, 'unordered'], [6, 'ordered'], [7, 'checklist']] as const;

const selectBothBlocks = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('[data-blok-id][data-blok-selected="true"]')).toHaveCount(2);
};

const savedStyles = (page: Page): Promise<unknown> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks
  .map(({ type, data }) => [type, (data as { style?: string }).style]));

const savedTexts = async (page: Page): Promise<string[]> => {
  const blocks = blocksAsHtml(await page.evaluate(async () => {
    if (!window.blokInstance) {
      throw new Error('no editor');
    }

    return (await window.blokInstance.save()).blocks;
  }));

  return blocks.map((saved) => String((saved.data as { text?: unknown }).text).replaceAll('&nbsp;', ' ').replaceAll('\u00a0', ' '));
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('Control on a Mac belongs to the text', () => {
  test.use({ userAgent: MAC_UA });

  test.describe('what macOS does with the key', () => {
    // Only a browser on a Mac has these keys.
    test.skip(process.platform !== 'darwin', 'needs macOS');

    test('Control+D deletes one letter and doubles no block', async ({ page }) => {
      await mount(page);
      await page.keyboard.press('Control+d');

      expect(await stateOf(textOf(page, 'a'))).toEqual({ text: 'one wo three', start: 4, end: 4 });
      await expect.poll(() => savedTexts(page)).toEqual(['one wo three', 'next']);
    });

    test('Control+E goes to the end of the line and starts no code', async ({ page }) => {
      await mount(page);
      await page.keyboard.press('Control+e');

      expect(await stateOf(textOf(page, 'a'))).toEqual({ text: TEXT, start: 13, end: 13 });
      await expect(code(page)).toHaveCount(0);
    });

    test('Control+K deletes to the end of the line, Command+Z brings it back', async ({ page }) => {
      await mount(page);
      await page.keyboard.press('Control+k');

      expect(await stateOf(textOf(page, 'a'))).toEqual({ text: 'one ', start: 4, end: 4 });
      await expect.poll(() => savedTexts(page)).toEqual(['one ', 'next']);

      await page.keyboard.press('Meta+z');

      await expect.poll(() => savedTexts(page)).toEqual([TEXT, 'next']);
    });

    test('Control+Y puts back what Control+K cut', async ({ page }) => {
      await mount(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+y');

      expect((await stateOf(textOf(page, 'a'))).text).toBe('two threeone ');
      await expect.poll(() => savedTexts(page)).toEqual(['two threeone ', 'next']);
    });

    // The plain field on the same page is the measure.
    for (const key of ['a', 'e', 'b', 'f', 'n', 'p', 'd', 'h', 'k', 't', 'o', 'v', 'l', 'Shift+a', 'Shift+e', 'Shift+b', 'Shift+f', 'Alt+b', 'Alt+f']) {
      test(`Control+${key} does in a block what it does in a plain field`, async ({ page }) => {
        await mount(page);
        const plain = page.getByTestId('plain-field');

        await caretInside(plain);
        await page.keyboard.press(`Control+${key}`);
        const expected = await stateOf(plain);

        await caretInside(textOf(page, 'a'));
        await page.keyboard.press(`Control+${key}`);

        expect(await stateOf(textOf(page, 'a'))).toEqual(expected);
        await expect(textOf(page, 'a')).toBeFocused();
        await expect(findBar(page)).toBeHidden();
        expect(await savedTexts(page)).toEqual([expected.text, 'next']);
      });
    }
  });

  test('Control runs no shortcut of Blok', async ({ page }) => {
    await mount(page);
    for (const key of ['Control+d', 'Control+e', 'Control+f', 'Control+Shift+Digit5', 'Control+Slash']) {
      await page.keyboard.press(key);
    }

    await expect(page.locator('[data-blok-id]')).toHaveCount(2);
    await expect(code(page)).toHaveCount(0);
    await expect(findBar(page)).toBeHidden();
    expect(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ type }) => type))).toEqual(['paragraph', 'paragraph']);
    await expect(page.locator('[data-blok-popover-opened]')).toHaveCount(0);
  });

  test('Control with a selected block edits nothing and selects no more', async ({ page }) => {
    await mount(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id][data-blok-selected="true"]')).toHaveCount(1);

    for (const key of ['a', 'd', 'e', 'h', 'k', 'Enter']) {
      await page.keyboard.press(`Control+${key}`);
    }

    await expect(page.locator('[data-blok-id][data-blok-selected="true"]')).toHaveCount(1);
    expect(await savedTexts(page)).toEqual([TEXT, 'next']);
  });

  test('Command+D doubles the block', async ({ page }) => {
    await mount(page);
    await page.keyboard.press('Meta+d');

    await expect.poll(() => savedTexts(page)).toEqual([TEXT, TEXT, 'next']);
  });

  test('Command+Shift+5/6/7 make lists of the selected blocks', async ({ page }) => {
    await mount(page);
    await selectBothBlocks(page);
    for (const [digit, style] of LIST_KEYS) {
      await page.keyboard.press(`Meta+Shift+Digit${digit}`);

      await expect.poll(() => savedStyles(page)).toEqual([['list', style], ['list', style]]);
    }
  });

  test('Command+E starts inline code', async ({ page }) => {
    await mount(page);
    await page.keyboard.press('Meta+e');

    await expect(code(page)).toHaveCount(1);
  });
});

test.describe('Windows and Linux keep Ctrl', () => {
  test.use({ userAgent: WINDOWS_UA });

  test('Ctrl+D doubles the block', async ({ page }) => {
    await mount(page);
    await page.keyboard.press('Control+d');

    await expect.poll(() => savedTexts(page)).toEqual([TEXT, TEXT, 'next']);
  });

  test('Ctrl+E starts inline code, AltGr+E does not', async ({ page }) => {
    await mount(page);
    // AltGr reports Ctrl and Alt held.
    await page.keyboard.press('Control+Alt+e');
    await expect(code(page)).toHaveCount(0);

    await page.keyboard.press('Control+e');
    await expect(code(page)).toHaveCount(1);
  });

  test('Ctrl+Shift+5/6/7 make lists of the selected blocks', async ({ page }) => {
    await mount(page);
    await selectBothBlocks(page);
    for (const [digit, style] of LIST_KEYS) {
      await page.keyboard.press(`Control+Shift+Digit${digit}`);

      await expect.poll(() => savedStyles(page)).toEqual([['list', style], ['list', style]]);
    }
  });

  test('Ctrl+F opens the find bar', async ({ page }) => {
    await mount(page);
    await page.keyboard.press('Control+f');

    await expect(findBar(page)).toBeVisible();
  });
});
