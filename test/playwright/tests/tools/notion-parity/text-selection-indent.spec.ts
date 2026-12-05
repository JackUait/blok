import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { INLINE_TOOLBAR_INTERFACE_SELECTOR } from '../../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { historyKeys } from '../../helpers/history-keys';
import { blocksAsHtml } from '../../helpers/saved-as-html';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { dragBetweenCharacters, readTextSelectionState } from '../../helpers/text-drag';

/**
 * Tab / Shift+Tab over a TEXT selection that spans blocks indents / outdents
 * those blocks, as in Notion. The text selection comes from a real mouse drag
 * or from Shift+Arrow starting mid-text; both leave no block marked selected,
 * and both open the inline toolbar, whose Flipper used to take the Tab.
 */

declare global {
  interface Window {
    d?: Blok;
  }
}

const HOLDER_ID = 'blok';
const BLOCK_SELECTOR = '[data-blok-testid="block-wrapper"]';
const INLINE_TOOLBAR = `${INLINE_TOOLBAR_INTERFACE_SELECTOR} [data-blok-testid="popover-container"]`;

type SeedBlock = OutputData['blocks'][number];

const boot = async (page: Page, blocks: SeedBlock[], readOnly = false): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder, seed, readOnlyMode }) => {
      if (window.d) {
        await window.d.destroy?.();
        window.d = undefined;
      }
      document.getElementById(holder)?.remove();
      const container = document.createElement('div');

      container.id = holder;
      container.setAttribute('data-blok-testid', holder);
      document.body.appendChild(container);

      const blok = new window.Blok({ holder, readOnly: readOnlyMode, data: { blocks: seed } });

      window.d = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, seed: blocks, readOnlyMode: readOnly }
  );
};

/** Each block as `text/root` or `text/<parent id>`, in saved order. */
const layout = async (page: Page): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => {
    if (!window.d) {
      throw new Error('Editor not found');
    }

    return (await window.d.save()).blocks;
  })).map((block) => {
    const data = block.data as { text?: string };

    return `${data.text ?? block.type}/${block.parent ?? 'root'}`;
  });

const editable = (page: Page, text: string): Locator =>
  page.locator(`${BLOCK_SELECTOR} [contenteditable="true"]`).filter({ hasText: new RegExp(`^${text}$`) });

const drag = async (page: Page, from: [string, number], to: [string, number]): Promise<void> => {
  await dragBetweenCharacters(
    page,
    { editable: editable(page, from[0]), offset: from[1] },
    { editable: editable(page, to[0]), offset: to[1] }
  );
};

/** The selected characters per block, and how many blocks carry a block selection. */
const selectionState = async (page: Page): Promise<{ blockTexts: string[]; selectedBlockCount: number }> => {
  const { blockTexts, selectedBlockCount } = await readTextSelectionState(page, BLOCK_SELECTOR);

  return { blockTexts, selectedBlockCount };
};

/** A drag made a text selection across blocks, and the inline toolbar is up. */
const expectTextSelectionAcross = async (page: Page, blockCount: number): Promise<void> => {
  await expect.poll(async () => (await selectionState(page)).blockTexts.length).toBe(blockCount);
  expect((await selectionState(page)).selectedBlockCount).toBe(0);
  await expect(page.locator(INLINE_TOOLBAR)).toBeVisible();
};

const item = (id: string, text: string, style = 'unordered', parent?: string): SeedBlock => ({
  id,
  type: 'list',
  data: { style, text, ...(parent === undefined ? {} : { depth: 1 }) },
  ...(parent === undefined ? {} : { parent }),
});

const para = (id: string, text: string, parent?: string): SeedBlock => ({
  id,
  type: 'paragraph',
  data: { text },
  ...(parent === undefined ? {} : { parent }),
});

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('Tab over a text selection across blocks (Notion)', () => {
  test.describe('Tab indents', () => {
    test('bullet items: drag mid-text across two items, Tab nests both', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie')]);

      await drag(page, ['bravo', 2], ['charlie', 3]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);
    });

    test('numbered items: drag across three items, Tab nests all three', async ({ page }) => {
      await boot(page, [
        item('a', 'alpha', 'ordered'),
        item('b', 'bravo', 'ordered'),
        item('c', 'charlie', 'ordered'),
        item('d', 'delta', 'ordered'),
      ]);

      await drag(page, ['bravo', 1], ['delta', 2]);
      await expectTextSelectionAcross(page, 3);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a', 'delta/a']);
    });

    test('checklist items: drag across two items, Tab nests both', async ({ page }) => {
      await boot(page, [
        item('a', 'alpha', 'checklist'),
        item('b', 'bravo', 'checklist'),
        item('c', 'charlie', 'checklist'),
      ]);

      await drag(page, ['bravo', 2], ['charlie', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);
    });

    test('paragraphs: drag across three, Tab nests them under the paragraph above', async ({ page }) => {
      await boot(page, [para('p0', 'zero'), para('p1', 'one'), para('p2', 'two'), para('p3', 'three')]);

      await drag(page, ['one', 1], ['three', 2]);
      await expectTextSelectionAcross(page, 3);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['zero/root', 'one/p0', 'two/p0', 'three/p0']);
    });

    test('mixed blocks: paragraph, list item and heading all nest', async ({ page }) => {
      await boot(page, [
        para('top', 'top'),
        para('p', 'para'),
        item('i', 'item'),
        { id: 'h', type: 'header', data: { text: 'head', level: 2 } },
      ]);

      await drag(page, ['para', 1], ['head', 2]);
      await expectTextSelectionAcross(page, 3);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['top/root', 'para/top', 'item/top', 'head/top']);
    });

    test('a selection from the very start of one block to the very end of another', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie')]);

      await page.evaluate(() => {
        const host = (text: string): Element => {
          const found = Array.from(document.querySelectorAll('[contenteditable="true"]')).find((el) => el.textContent === text);

          if (found === undefined) {
            throw new Error(`no ${text}`);
          }

          return found;
        };
        const range = document.createRange();

        range.setStart(host('bravo'), 0);
        range.setEnd(host('charlie'), host('charlie').childNodes.length);
        (host('bravo') as HTMLElement).focus();
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
      });
      await expect.poll(async () => (await selectionState(page)).blockTexts).toEqual(['bravo', 'charlie']);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);
    });

    test('a selection that starts in the first item nests the rest under it', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie')]);

      await drag(page, ['alpha', 2], ['charlie', 2]);
      await expectTextSelectionAcross(page, 3);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);
    });

    test('already-nested items go one level deeper', async ({ page }) => {
      await boot(page, [
        item('p', 'parent'),
        item('x', 'xray', 'unordered', 'p'),
        item('y', 'yankee', 'unordered', 'p'),
        item('z', 'zulu', 'unordered', 'p'),
      ]);

      await drag(page, ['yankee', 1], ['zulu', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['parent/root', 'xray/p', 'yankee/x', 'zulu/x']);
    });

    test('Shift+ArrowDown from mid-text, then Tab, nests both items', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie')]);

      await editable(page, 'bravo').click();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      await expect.poll(async () => (await selectionState(page)).blockTexts.length).toBe(2);
      await page.keyboard.press('Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);
    });

    test('the nesting survives a save and reload', async ({ page }) => {
      await boot(page, [para('p0', 'zero'), para('p1', 'one'), para('p2', 'two')]);

      await drag(page, ['one', 1], ['two', 1]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');
      await expect.poll(() => layout(page)).toEqual(['zero/root', 'one/p0', 'two/p0']);

      const saved = await page.evaluate(async () => {
        if (!window.d) {
          throw new Error('Editor not found');
        }

        return (await window.d.save()).blocks;
      });

      await boot(page, saved);
      await expect.poll(() => layout(page)).toEqual(['zero/root', 'one/p0', 'two/p0']);
    });
  });

  test.describe('Shift+Tab outdents', () => {
    test('nested items move back to the root', async ({ page }) => {
      await boot(page, [
        item('a', 'alpha'),
        item('b', 'bravo', 'unordered', 'a'),
        item('c', 'charlie', 'unordered', 'a'),
      ]);

      await drag(page, ['bravo', 2], ['charlie', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Shift+Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/root', 'charlie/root']);
    });

    test('Shift+ArrowUp from mid-text, then Shift+Tab, lifts both nested items', async ({ page }) => {
      await boot(page, [
        item('a', 'alpha'),
        item('b', 'bravo', 'unordered', 'a'),
        item('c', 'charlie', 'unordered', 'a'),
      ]);

      await editable(page, 'charlie').click();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Shift+ArrowUp');
      await expect.poll(async () => (await selectionState(page)).blockTexts.length).toBe(2);
      await page.keyboard.press('Shift+Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/root', 'charlie/root']);
    });

    test('nested paragraphs move to their grandparent', async ({ page }) => {
      await boot(page, [para('p', 'parent'), para('x', 'xray', 'p'), para('y', 'yankee', 'p')]);

      await drag(page, ['xray', 1], ['yankee', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Shift+Tab');

      await expect.poll(() => layout(page)).toEqual(['parent/root', 'xray/root', 'yankee/root']);
    });

    test('at the top level nothing moves and focus stays in the editor', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo')]);

      await drag(page, ['alpha', 1], ['bravo', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Shift+Tab');

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/root']);
      const focusInEditor = await page.evaluate(
        (holder) => document.getElementById(holder)?.contains(document.activeElement) ?? false,
        HOLDER_ID
      );

      expect(focusInEditor).toBe(true);
    });
  });

  test.describe('after the move', () => {
    test('the same characters stay selected, as text', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie')]);

      await drag(page, ['bravo', 2], ['charlie', 3]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');
      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a']);

      await expect.poll(() => selectionState(page)).toEqual({ blockTexts: ['avo', 'cha'], selectedBlockCount: 0 });
    });

    test('Shift+Tab right after Tab moves the same blocks back', async ({ page }) => {
      await boot(page, [para('p0', 'zero'), para('p1', 'one'), para('p2', 'two'), para('p3', 'three')]);

      await drag(page, ['two', 1], ['three', 2]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');
      await expect.poll(() => layout(page)).toEqual(['zero/root', 'one/root', 'two/p1', 'three/p1']);
      await page.keyboard.press('Shift+Tab');

      await expect.poll(() => layout(page)).toEqual(['zero/root', 'one/root', 'two/root', 'three/root']);
    });

    test('one undo puts every block back', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo'), item('c', 'charlie'), item('d', 'delta')]);
      const { undo } = await historyKeys(page);

      await drag(page, ['bravo', 1], ['delta', 2]);
      await expectTextSelectionAcross(page, 3);
      await page.keyboard.press('Tab');
      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/a', 'charlie/a', 'delta/a']);

      await page.keyboard.press(undo);

      await expect.poll(() => layout(page)).toEqual(['alpha/root', 'bravo/root', 'charlie/root', 'delta/root']);
    });
  });

  test.describe('where Tab must not nest', () => {
    test('blocks below a table do not go into the table', async ({ page }) => {
      await boot(page, [
        { id: 't', type: 'table', data: { withHeadings: false, content: [['cell', 'cell']] } },
        para('p1', 'one'),
        para('p2', 'two'),
      ]);

      await drag(page, ['one', 1], ['two', 1]);
      await expectTextSelectionAcross(page, 2);
      await page.keyboard.press('Tab');

      // The table owns its children, so the run nests under its own first block.
      await expect.poll(async () => (await layout(page)).filter((line) => line.startsWith('one') || line.startsWith('two')))
        .toEqual(['one/root', 'two/p1']);
    });

    test('a selection inside one block keeps Tab for the inline toolbar', async ({ page }) => {
      await boot(page, [item('a', 'alpha'), item('b', 'bravo charlie')]);

      await dragBetweenCharacters(
        page,
        { editable: editable(page, 'bravo charlie'), offset: 1 },
        { editable: editable(page, 'bravo charlie'), offset: 8 }
      );
      await expect(page.locator(INLINE_TOOLBAR)).toBeVisible();
      await page.keyboard.press('Tab');

      const firstItem = page.locator(`${INLINE_TOOLBAR_INTERFACE_SELECTOR} [data-blok-testid="popover-item"]:not([data-blok-hidden="true"])`).first();

      await expect(firstItem).toHaveAttribute('data-blok-focused', 'true');
      expect(await layout(page)).toEqual(['alpha/root', 'bravo charlie/root']);
    });

    test('read-only: Tab moves nothing', async ({ page }) => {
      await boot(page, [para('p0', 'zero'), para('p1', 'one'), para('p2', 'two')], true);
      await page.evaluate(() => {
        const node = (text: string): Node => {
          const found = Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"]')).find((el) => el.textContent === text);
          const textNode = found === undefined ? null : document.createTreeWalker(found, NodeFilter.SHOW_TEXT).nextNode();

          if (textNode === null) {
            throw new Error(`no ${text}`);
          }

          return textNode;
        };
        const range = document.createRange();

        range.setStart(node('one'), 1);
        range.setEnd(node('two'), 1);
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
      });
      await page.keyboard.press('Tab');
      // save() refuses in read-only mode.
      await page.evaluate(async () => {
        await window.d?.readOnly.toggle(false);
      });

      expect(await layout(page)).toEqual(['zero/root', 'one/root', 'two/root']);
    });
  });
});
