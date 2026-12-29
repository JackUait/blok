/**
 * A tool can say that its block acts read-only while the page stays editable
 * (BlockTool.isReadOnly). Its text can be read, selected and copied, and
 * nothing over it may change it.
 */
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import type { BlockToolConstructable, InlineToolConstructable } from '@/types/tools';
import { BLOK_INTERFACE_SELECTOR, INLINE_TOOLBAR_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const RICH = 'Read <a href="https://example.com/">the link</a>, <span data-blok-annotation="Why it is so.">the hint</span> and <span data-latex="x^2" contenteditable="false">x</span>.';

const mount = async (page: Page, closedText: string): Promise<void> => {
  await page.evaluate(async ({ holder, text }) => {
    await window.blokInstance?.destroy?.();
    window.blokInstance = undefined;
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.style.margin = '160px 40px';
    document.body.appendChild(container);

    const own = window as unknown as { BlokParagraph: new (...options: unknown[]) => Record<string, unknown>; BlokAnnotation: unknown };

    class ClosedParagraph extends own.BlokParagraph {
      public isReadOnly(): boolean {
        return true;
      }
    }

    class Note {
      public static isInline = true;
      public static isReadOnlySupported = true;

      public render(): Record<string, unknown> {
        return { name: 'note', title: 'Note', onActivate: (): void => undefined };
      }
    }

    const blok = new window.Blok({
      holder,
      tools: {
        closed: { class: ClosedParagraph as unknown as BlockToolConstructable, inlineToolbar: true },
        annotation: { class: own.BlokAnnotation as InlineToolConstructable },
        note: { class: Note as unknown as InlineToolConstructable },
      },
      data: { blocks: [
        { id: 'open', type: 'paragraph', data: { text: 'An open line' } },
        { id: 'closed', type: 'closed', data: { text } },
        { id: 'last', type: 'paragraph', data: { text: 'The last line' } },
      ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, text: closedText });
};

const block = (page: Page, id: string): Locator => page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-id="${id}"]`);
const item = (page: Page, name: string): Locator => page.locator(`${INLINE_TOOLBAR_INTERFACE_SELECTOR} [data-blok-item-name="${name}"]`);
const itemNames = (page: Page): Promise<(string | null)[]> =>
  page.locator(`${INLINE_TOOLBAR_INTERFACE_SELECTOR} [data-blok-item-name]`).evaluateAll((all) => all.map((one) => one.getAttribute('data-blok-item-name')));

const selectFrom = async (from: Locator, to: Locator = from): Promise<void> => {
  const end = await to.getAttribute('data-blok-id');

  await from.locator('[contenteditable]').first().evaluate((element, endId) => {
    const last = document.querySelector(`[data-blok-id="${endId ?? ''}"] [contenteditable]`);

    if (last === null) {
      throw new Error('no text to select');
    }
    const range = document.createRange();

    range.setStart(element, 0);
    range.setEnd(last, last.childNodes.length);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, end);
};

const savedText = (page: Page, id: string): Promise<unknown> => page.evaluate(async (blockId) => {
  const data = await window.blokInstance?.save() as OutputData;

  return data.blocks.find((one) => one.id === blockId)?.data.text;
}, id);

test.describe('text of a block that acts read-only', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('gets only the tools that work while reading', async ({ page }) => {
    await mount(page, 'A closed line');

    await selectFrom(block(page, 'closed'));
    await expect(item(page, 'note')).toBeVisible();
    expect(await itemNames(page)).toEqual([ 'note' ]);
  });

  test('keeps every tool on the open line beside it', async ({ page }) => {
    await mount(page, 'A closed line');

    await selectFrom(block(page, 'open'));
    await expect(item(page, 'bold')).toBeVisible();
    await expect(item(page, 'note')).toBeVisible();
  });

  for (const [from, to] of [[ 'open', 'closed' ], [ 'closed', 'last' ], [ 'open', 'last' ]]) {
    test(`gets only those tools in a selection from "${from}" to "${to}"`, async ({ page }) => {
      await mount(page, 'A closed line');

      await selectFrom(block(page, from), block(page, to));
      await expect(item(page, 'note')).toBeVisible();
      expect(await itemNames(page)).toEqual([ 'note' ]);
    });
  }

  for (const [name, key] of [[ 'bold', 'b' ], [ 'highlight', 'Shift+h' ], [ 'code', 'e' ], [ 'superscript', '.' ]]) {
    test(`stays as it is when the key for ${name} is pressed`, async ({ page }) => {
      await mount(page, 'A closed line');
      const text = block(page, 'closed').locator('[contenteditable]').first();
      const before = await text.innerHTML();
      const saved = await savedText(page, 'closed');

      await selectFrom(block(page, 'closed'));
      await expect(item(page, 'note')).toBeVisible();
      await page.keyboard.press(`ControlOrMeta+${key}`);

      // The same way works on the open line, so the key above had its time.
      await selectFrom(block(page, 'open'));
      await expect(item(page, 'bold')).toBeVisible();
      await page.keyboard.press('ControlOrMeta+b');
      await expect(block(page, 'open').getByRole('strong')).toHaveText('An open line');

      expect(await text.innerHTML()).toBe(before);
      expect(await savedText(page, 'closed')).toEqual(saved);
    });
  }

  test('gets the tools of the open line when that is selected next', async ({ page }) => {
    await mount(page, 'A closed line');

    await selectFrom(block(page, 'closed'));
    await expect(item(page, 'note')).toBeVisible();

    await selectFrom(block(page, 'open'));
    await expect(item(page, 'bold')).toBeVisible();
  });

  for (const from of [ 'closed', 'open' ]) {
    test(`loses the tools of the open line when the next selection starts in "${from}" and ends in "closed"`, async ({ page }) => {
      await mount(page, 'A closed line');

      await selectFrom(block(page, 'open'));
      await expect(item(page, 'bold')).toBeVisible();

      await selectFrom(block(page, from), block(page, 'closed'));
      await expect(item(page, 'bold')).toHaveCount(0);
      await expect(item(page, 'note')).toBeVisible();
      expect(await itemNames(page)).toEqual([ 'note' ]);
    });
  }

  test('offers to copy a link and not to edit it', async ({ page }) => {
    await mount(page, RICH);

    await block(page, 'closed').getByRole('link').hover();
    await expect(page.getByTestId('link-hover-card-copy')).toBeVisible();
    await expect(page.getByTestId('link-hover-card-edit')).toBeHidden();
  });

  test('shows a hint to read and not to write', async ({ page }) => {
    await mount(page, RICH);

    await block(page, 'closed').locator('[data-blok-annotation]').click();
    await expect(page.getByTestId('annotation-card')).toBeVisible();
    await expect(page.getByTestId('inline-annotation-text')).toHaveCount(0);
  });

  test('opens no editor for an equation', async ({ page }) => {
    await mount(page, RICH);

    await block(page, 'closed').locator('[data-latex]').click();
    // The card of the link comes later than an editor would.
    await block(page, 'closed').getByRole('link').hover();
    await expect(page.getByTestId('link-hover-card-copy')).toBeVisible();
    await expect(page.getByTestId('inline-equation-input')).toHaveCount(0);
  });

  test('keeps its tools when the key for a link is pressed', async ({ page }) => {
    await mount(page, 'A closed line');

    await selectFrom(block(page, 'closed'));
    await expect(item(page, 'note')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    // The menu of the link takes the place of the tools at once.
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    expect(await itemNames(page)).toEqual([ 'note' ]);
  });
});
