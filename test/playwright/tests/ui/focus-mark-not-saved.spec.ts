// spec: the focus mark that follows focus never shows up as an edit, in saved data or on the clipboard
import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    changedBlocks?: string[];
  }
}

const HOLDER_ID = 'blok';
const MARK = 'data-blok-focus-mark';

const BLOCKS: OutputData['blocks'] = [
  { id: 'a', type: 'paragraph', data: { text: 'First line of text' } },
  { id: 'b', type: 'paragraph', data: { text: 'Second line of text' } },
  { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: [['A1', 'B1'], ['A2', 'B2']] } },
];

const createBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder, blocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    window.changedBlocks = [];

    const blok = new window.Blok({
      holder,
      data: { blocks },
      onChange: (_api: unknown, event: CustomEvent<unknown> | CustomEvent<unknown>[]) => {
        for (const change of Array.isArray(event) ? event : [ event ]) {
          const { detail } = change;
          const id = typeof detail === 'object' && detail !== null && 'target' in detail
            && typeof detail.target === 'object' && detail.target !== null && 'id' in detail.target
            ? String(detail.target.id)
            : '?';

          window.changedBlocks?.push(id);
        }
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS });
};

/** Dispatches a copy on `locator` and returns what Blok put on the clipboard. */
const copyFrom = (locator: Locator): Promise<string> =>
  locator.evaluate(element => new Promise<string>((resolve) => {
    const data = new DataTransfer();

    element.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
    setTimeout(() => resolve(data.types.map(type => data.getData(type)).join('\n')), 0);
  }));

/** Selects the first `length` characters of the focused editable. */
const selectStart = (locator: Locator, length: number): Promise<void> =>
  locator.evaluate((host, count) => {
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();

    if (text === null) {
      throw new Error('no text to select');
    }
    const range = document.createRange();

    range.setStart(text, 0);
    range.setEnd(text, count);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, length);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('Focus mark', () => {
  test('moving focus between blocks is not an edit and never reaches saved data', async ({ page }) => {
    await createBlok(page);
    const first = page.locator('[data-blok-id="a"] [contenteditable="true"]');
    const second = page.locator('[data-blok-id="b"] [contenteditable="true"]');
    const cell = page.locator('[data-blok-id="tbl"] [contenteditable="true"]').first();

    await first.click();
    await expect(first).toHaveAttribute(MARK, '');
    await second.click();
    await expect(second).toHaveAttribute(MARK, '');
    await page.keyboard.press('ArrowUp');
    await first.click();
    await second.click();
    // A real edit closes the batch, so a focus move reported as a change would be in it too.
    await page.keyboard.type('!');
    await expect.poll(() => page.evaluate(() => window.changedBlocks)).toContain('b');

    expect(new Set(await page.evaluate(() => window.changedBlocks))).toEqual(new Set([ 'b' ]));

    // A click in a table reports a table change of its own, so only saved data is checked here.
    // A click on a just-mounted table can time out waiting for it to settle; focus is what is tested.
    await cell.focus();
    await expect(cell).toHaveAttribute(MARK, '');
    const saved = await page.evaluate(async () => JSON.stringify(await window.blokInstance?.save()));

    expect(saved).toContain('A1');
    expect(saved).not.toContain(MARK);
  });

  test('copying from a focused block or table cell leaves the mark behind', async ({ page }) => {
    await createBlok(page);
    const paragraph = page.locator('[data-blok-id="a"] [contenteditable="true"]');
    const cell = page.locator('[data-blok-id="tbl"] [contenteditable="true"]').first();

    await paragraph.click();
    await expect(paragraph).toHaveAttribute(MARK, '');
    await selectStart(paragraph, 5);
    const part = await copyFrom(paragraph);

    expect(part).toContain('First');
    expect(part).not.toContain(MARK);

    // A click on a just-mounted table can time out waiting for it to settle; focus is what is tested.
    await cell.focus();
    await expect(cell).toHaveAttribute(MARK, '');
    await selectStart(cell, 2);
    const inCell = await copyFrom(cell);

    expect(inCell).toContain('A1');
    expect(inCell).not.toContain(MARK);
  });
});
