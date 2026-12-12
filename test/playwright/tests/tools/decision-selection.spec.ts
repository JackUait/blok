import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { dragBetweenCharacters, readTextSelectionState } from '../helpers/text-drag';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Card 4: cutting a text range across a collapsed toggle takes its hidden line
 * out of the document, so a paste brings exactly one copy back.
 * Card 15: a drag or Shift+Arrow from a line inside a container to a line
 * outside it stays a text selection of exactly what was selected.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const BLOCK_WRAPPER = '[data-blok-testid="block-wrapper"]';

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
  await openFixtureToggles(page, { blocks });
};

/** `id:type:text:parent` per saved block. */
const saved = async (page: Page): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text;

      return `${String(block.id)}:${block.type}:${typeof text === 'string' ? text : ''}:${block.parent ?? 'root'}`;
    });

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const drag = (page: Page, from: [string, number], to: [string, number]): Promise<void> =>
  dragBetweenCharacters(
    page,
    { editable: editable(page, from[0]), offset: from[1] },
    { editable: editable(page, to[0]), offset: to[1] }
  );

const selectedBlocks = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-selected="true"]');

const p = (id: string, text: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

test.describe('decision: selections across containers (cards 4, 15)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('card 4: cut of a dragged range across a collapsed toggle, then paste, gives one copy of the hidden line', async ({ page }) => {
    await createBlok(page, [
      p('d4a', 'alpha'),
      { id: 'd4t', type: 'toggle', data: { text: 'Title' }, content: ['d4k'] },
      p('d4k', 'kid', 'd4t'),
      p('d4z', 'zed'),
    ]);
    await expect(page.locator('[data-blok-id="d4k"]')).toBeHidden();
    const before = await saved(page);

    await drag(page, ['d4a', 2], ['d4z', 1]);
    await expect(selectedBlocks(page)).toHaveCount(0);

    await page.evaluate(() => {
      window.addEventListener('cut', (event) => {
        const data = event.clipboardData;

        document.body.dataset.cutHtml = data?.getData('text/html') ?? '';
        document.body.dataset.cutPlain = data?.getData('text/plain') ?? '';
        document.body.dataset.cutBlok = data?.getData('application/x-blok') ?? '';
      }, { once: true });
    });
    await page.keyboard.press('ControlOrMeta+x');

    await expect.poll(() => saved(page)).toEqual(['d4a:paragraph:aled:root']);

    const { undo, redo } = await historyKeys(page);

    await page.keyboard.press(undo);
    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.locator('[data-blok-id="d4k"]')).toBeHidden();
    await expect(page.locator('[data-blok-id="d4t"] [data-blok-toggle-open]').first()).toHaveAttribute('data-blok-toggle-open', 'false');

    await page.keyboard.press(redo);
    await expect.poll(() => saved(page)).toEqual(['d4a:paragraph:aled:root']);
    await editable(page, 'd4a').click();
    await page.keyboard.press('End');

    await page.evaluate(() => {
      const transfer = new DataTransfer();

      transfer.setData('text/html', document.body.dataset.cutHtml ?? '');
      transfer.setData('text/plain', document.body.dataset.cutPlain ?? '');
      transfer.setData('application/x-blok', document.body.dataset.cutBlok ?? '');
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    });

    await expect.poll(async () => (await saved(page)).filter(entry => entry.includes(':kid:'))).toHaveLength(1);
  });

  test('card 15: drag from an open toggle line to the line below stays text; Backspace joins the ends; one undo', async ({ page }) => {
    await createBlok(page, [
      { id: 'o1t', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['o1k'] },
      p('o1k', 'kid', 'o1t'),
      p('o1z', 'zed'),
    ]);
    const before = await saved(page);

    await drag(page, ['o1k', 1], ['o1z', 1]);

    await expect(selectedBlocks(page)).toHaveCount(0);
    expect((await readTextSelectionState(page, BLOCK_WRAPPER)).blockTexts).toEqual(['id', 'z']);

    await page.keyboard.press('Backspace');
    await expect.poll(() => saved(page)).toEqual(['o1t:toggle:Title:root', 'o1k:paragraph:ked:o1t']);

    await page.keyboard.type('Q');
    await expect.poll(() => saved(page)).toEqual(['o1t:toggle:Title:root', 'o1k:paragraph:kQed:o1t']);

    const { undo } = await historyKeys(page);

    await page.keyboard.press(undo);
    await page.keyboard.press(undo);
    await expect.poll(() => saved(page)).toEqual(before);
  });

  test('card 15: drag from a callout line to the line below, a typed letter replaces just that text', async ({ page }) => {
    await createBlok(page, [
      { id: 'c1co', type: 'callout', data: {}, content: ['c1p1', 'c1p2'] },
      p('c1p1', 'one', 'c1co'),
      p('c1p2', 'two', 'c1co'),
      p('c1z', 'zed'),
    ]);

    await drag(page, ['c1p1', 1], ['c1z', 1]);

    await expect(selectedBlocks(page)).toHaveCount(0);
    expect((await readTextSelectionState(page, BLOCK_WRAPPER)).blockTexts).toEqual(['ne', 'two', 'z']);

    await page.keyboard.type('x');
    await expect.poll(() => saved(page)).toEqual(['c1co:callout::root', 'c1p1:paragraph:oxed:c1co']);
  });

  test('card 15: drag from the line above into a column line stays text; Backspace joins the ends', async ({ page }) => {
    await createBlok(page, [
      p('k1a', 'alpha'),
      { id: 'k1cl', type: 'column_list', data: {}, content: ['k1c1', 'k1c2'] },
      { id: 'k1c1', type: 'column', data: {}, parent: 'k1cl', content: ['k1ca', 'k1cb'] },
      p('k1ca', 'left', 'k1c1'),
      p('k1cb', 'left2', 'k1c1'),
      { id: 'k1c2', type: 'column', data: {}, parent: 'k1cl', content: ['k1cc'] },
      p('k1cc', 'right', 'k1c2'),
    ]);

    await drag(page, ['k1a', 2], ['k1ca', 2]);

    await expect(selectedBlocks(page)).toHaveCount(0);
    expect((await readTextSelectionState(page, BLOCK_WRAPPER)).blockTexts).toEqual(['pha', 'le']);

    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await saved(page))[0]).toBe('k1a:paragraph:alft:root');
    await expect.poll(async () => (await saved(page)).some(entry => entry.startsWith('k1ca:'))).toBe(false);
  });

  test('card 15: Shift+ArrowDown from an open toggle line to the line below stays text; Backspace joins the ends', async ({ page }) => {
    await createBlok(page, [
      { id: 's1t', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['s1k'] },
      p('s1k', 'kid', 's1t'),
      p('s1z', 'zed'),
    ]);

    await editable(page, 's1k').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowDown');

    await expect(selectedBlocks(page)).toHaveCount(0);
    const [fromKid, fromZed] = (await readTextSelectionState(page, BLOCK_WRAPPER)).blockTexts;

    expect(fromKid).toBe('kid');
    expect('zed'.startsWith(fromZed)).toBe(true);

    await page.keyboard.press('Backspace');
    await expect.poll(() => saved(page)).toEqual(['s1t:toggle:Title:root', `s1k:paragraph:${'zed'.slice(fromZed.length)}:s1t`]);
  });
});
