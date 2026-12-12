import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';

/**
 * Forward Delete at the end of a line where jsdom cannot show the result:
 * native editing of a field the caret wrongly landed in, and block selection.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

const savedBlocks = async (page: Page): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text;

      return `${block.id ?? ''}:${block.type}:${typeof text === 'string' ? text : ''}:${block.parent ?? 'root'}`;
    });

const placeCaretAtEnd = async (page: Page, id: string): Promise<void> => {
  const input = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await input.click();
  await input.evaluate((element) => {
    const range = document.createRange();

    range.selectNodeContents(element);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
};

/** The block holding the caret and the text before the caret in that block's own field. */
const caretSpot = (page: Page): Promise<string> => page.evaluate(() => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const field = element?.closest<HTMLElement>('[contenteditable="true"]') ?? null;
  const holder = element?.closest<HTMLElement>('[data-blok-id]') ?? null;

  if (field === null || holder === null || anchor === null) {
    return 'none';
  }
  const range = document.createRange();

  range.selectNodeContents(field);
  range.setEnd(anchor, selection?.anchorOffset ?? 0);

  return `${holder.getAttribute('data-blok-id') ?? ''}|${range.toString()}`;
});

const COLLAPSED_TITLES: Array<[string, string, OutputBlockData]> = [
  ['toggle', 'sbt-', { id: 'sbt-t', type: 'toggle', data: { text: 'Title' }, content: ['sbt-k'] }],
  ['toggleable heading', 'sbh-', { id: 'sbh-t', type: 'header', data: { text: 'Head', level: 2, isToggleable: true }, content: ['sbh-k'] }],
];

test.describe('Delete at the end of a line (sweep B)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const [name, prefix, title] of COLLAPSED_TITLES) {
    test(`collapsed ${name} with nothing after it: Delete at the end of the title changes nothing, twice`, async ({ page }) => {
      const blocks: OutputBlockData[] = [
        title,
        { id: `${prefix}k`, type: 'paragraph', data: { text: 'kid' }, parent: `${prefix}t` },
      ];

      await createBlok(page, blocks);
      await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
      const before = await savedBlocks(page);

      await placeCaretAtEnd(page, `${prefix}t`);
      await page.keyboard.press('Delete');

      const text = String(title.data.text);

      await expect.poll(() => caretSpot(page)).toBe(`${prefix}t|${text}`);

      await page.keyboard.press('Delete');

      await expect.poll(() => savedBlocks(page)).toEqual(before);
      await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
    });
  }

  test('an empty line before an image goes and the image is selected', async ({ page }) => {
    await createBlok(page, [
      { id: 'sbi-cur', type: 'paragraph', data: { text: '' } },
      { id: 'sbi-im', type: 'image', data: { url: PIXEL } },
      { id: 'sbi-z', type: 'paragraph', data: { text: 'after' } },
    ]);

    await placeCaretAtEnd(page, 'sbi-cur');
    await page.keyboard.press('Delete');

    await expect(page.locator('[data-blok-id="sbi-cur"]')).toHaveCount(0);
    await expect(page.locator('[data-blok-id="sbi-im"]')).toHaveAttribute('data-blok-selected', 'true');
  });
});
