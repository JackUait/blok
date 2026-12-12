import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * User decisions (lab 2) on Delete and Backspace, with real keys. Typing a
 * letter after the key shows where the browser put the caret.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

/** Toggle open state outlives a test on the shared page, so every test gets its own ids. */
const scope = (prefix: string, blocks: OutputBlockData[]): OutputBlockData[] => blocks.map(item => ({
  ...item,
  id: `${prefix}${item.id ?? ''}`,
  ...(item.parent === undefined ? {} : { parent: `${prefix}${item.parent}` }),
  ...(item.content === undefined ? {} : { content: item.content.map(id => `${prefix}${id}`) }),
}));

const createBlok = async (page: Page, prefix: string, raw: OutputBlockData[]): Promise<(id: string) => string> => {
  const blocks = scope(prefix, raw);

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

  return (id: string) => `${prefix}${id}`;
};

/** `id:type:text:parent` per saved block, ids without the test's prefix. */
const savedBlocks = async (page: Page, prefix: string): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(item => {
      const text: unknown = item.data.text ?? item.data.code;
      const strip = (id: string | undefined): string => (id ?? '').replace(prefix, '');

      return `${strip(item.id)}:${item.type}:${typeof text === 'string' ? text : ''}:${item.parent === undefined ? 'root' : strip(item.parent)}`;
    });

const savedData = async (page: Page, id: string): Promise<Record<string, unknown> | undefined> =>
  page.evaluate(async (blockId) => (await window.blokInstance?.save())?.blocks.find(item => item.id === blockId)?.data, id);

/** Puts the caret at the start or end of the block's own field. */
const placeCaret = async (page: Page, id: string, at: 'start' | 'end'): Promise<void> => {
  const field = page.locator(`[data-blok-id="${id}"] [contenteditable="true"], [data-blok-id="${id}"] [contenteditable="plaintext-only"]`).first();

  await field.click();
  await field.evaluate((element, toStart) => {
    const range = document.createRange();

    range.selectNodeContents(element);
    range.collapse(toStart);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, at === 'start');
};

const block = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const IMAGE = (id: string, parent: string): OutputBlockData =>
  ({ id, type: 'image', data: { url: PNG, caption: '' }, parent });

test.describe('Delete and Backspace (user decisions, lab 2)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('card 2: Delete on an empty first line of a callout removes it; typing lands at the next line start', async ({ page }) => {
    const id = await createBlok(page, 'l2a-', [
      { id: 'co', type: 'callout', data: { emoji: '' }, content: ['e', 'c'] }, P('e', '', 'co'), P('c', 'second', 'co'), P('z', 'after'),
    ]);

    await placeCaret(page, id('e'), 'start');
    await page.keyboard.press('Delete');
    await expect(block(page, id('e'))).toHaveCount(0);
    await page.keyboard.type('X');

    await expect.poll(() => savedBlocks(page, 'l2a-')).toEqual(['co:callout::root', 'c:paragraph:Xsecond:co', 'z:paragraph:after:root']);
  });

  test('card 3: Backspace at the start of code with an empty line above does nothing (kept)', async ({ page }) => {
    const id = await createBlok(page, 'l2b-', [P('a', 'above'), P('e', ''), { id: 'cd', type: 'code', data: { code: 'let a', language: 'plain' } }]);

    await placeCaret(page, id('cd'), 'start');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Q');

    await expect.poll(() => savedBlocks(page, 'l2b-')).toEqual(['a:paragraph:above:root', 'e:paragraph::root', 'cd:code:Qlet a:root']);
  });

  test('card 4: Backspace at the start of a collapsed toggle heading makes a plain heading; its child shows nested', async ({ page }) => {
    const id = await createBlok(page, 'l2c-', [
      P('x', 'Text'),
      { id: 'h', type: 'header', data: { text: 'Details', level: 3, isToggleable: true }, content: ['k'] },
      P('k', 'milk', 'h'),
      P('z', 'after'),
    ]);

    await expect(block(page, id('k'))).toBeHidden();

    await placeCaret(page, id('h'), 'start');
    await page.keyboard.press('Backspace');

    await expect(block(page, id('k'))).toBeVisible();
    await page.keyboard.type('Q');

    await expect.poll(() => savedBlocks(page, 'l2c-')).toEqual(['x:paragraph:Text:root', 'h:header:QDetails:root', 'k:paragraph:milk:h', 'z:paragraph:after:root']);
    const data = await savedData(page, id('h'));

    expect(data?.level).toBe(3);
    expect(data).not.toHaveProperty('isToggleable');
  });

  test('card 4: Backspace at the start of an open toggle heading joins the line above; its child nests there (kept)', async ({ page }) => {
    const id = await createBlok(page, 'l2g-', [
      P('x', 'Text'),
      { id: 'h', type: 'header', data: { text: 'Details', level: 3, isToggleable: true, isOpen: true }, content: ['k'] },
      P('k', 'milk', 'h'),
      P('z', 'after'),
    ]);

    await expect(block(page, id('k'))).toBeVisible();

    await placeCaret(page, id('h'), 'start');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Q');

    await expect.poll(() => savedBlocks(page, 'l2g-')).toEqual(['x:paragraph:TextQDetails:root', 'k:paragraph:milk:x', 'z:paragraph:after:root']);
    await expect(block(page, id('k'))).toBeVisible();
  });

  test('card 5:Backspace at the start of the first Tab-nested line outdents it; it takes the next line (kept)', async ({ page }) => {
    const id = await createBlok(page, 'l2d-', [
      { ...P('p', 'Parent'), content: ['n', 'm'] }, P('n', 'nested', 'p'), P('m', 'second', 'p'), P('z', 'after'),
    ]);

    await placeCaret(page, id('n'), 'start');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Q');

    await expect.poll(() => savedBlocks(page, 'l2d-')).toEqual([
      'p:paragraph:Parent:root', 'n:paragraph:Qnested:root', 'm:paragraph:second:n', 'z:paragraph:after:root',
    ]);
  });

  test('card 6: Backspace on an empty first line of an open toggle removes it; typing lands at the title end', async ({ page }) => {
    const id = await createBlok(page, 'l2e-', [
      { id: 't', type: 'toggle', data: { text: 'Details', isOpen: true }, content: ['e', 'm'] }, P('e', '', 't'), P('m', 'second', 't'), P('z', 'after'),
    ]);

    await placeCaret(page, id('e'), 'start');
    await page.keyboard.press('Backspace');
    await expect(block(page, id('e'))).toHaveCount(0);
    await page.keyboard.type('X');

    await expect.poll(() => savedBlocks(page, 'l2e-')).toEqual(['t:toggle:DetailsX:root', 'm:paragraph:second:t', 'z:paragraph:after:root']);
  });

  for (const [index, [name, parent]] of ([
    ['a line', { ...P('p', 'Parent'), content: ['im', 'k'] }],
    ['an open toggle title', { id: 'p', type: 'toggle', data: { text: 'Parent', isOpen: true }, content: ['im', 'k'] }],
  ] as Array<[string, OutputBlockData]>).entries()) {
    test(`card 7: Delete at the end of ${name} whose first child is an image selects the image`, async ({ page }) => {
      const prefix = `l2f${index}-`;
      const id = await createBlok(page, prefix, [parent, IMAGE('im', 'p'), P('k', 'kid', 'p'), P('z', 'after')]);
      const before = await savedBlocks(page, prefix);

      await placeCaret(page, id('p'), 'end');
      await page.keyboard.press('Delete');

      await expect(block(page, id('im'))).toHaveAttribute('data-blok-selected', 'true');
      await expect(block(page, id('im')).locator(':focus')).toHaveCount(0);
      expect(await savedBlocks(page, prefix)).toEqual(before);

      await page.keyboard.press('Backspace');

      await expect(block(page, id('im'))).toHaveCount(0);
      await page.keyboard.press(UNDO);
      await expect(block(page, id('im'))).toHaveCount(1);
    });
  }
});
