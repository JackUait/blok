import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * User decisions on Delete and Backspace next to toggles and code, with real keys:
 * - Delete before a collapsed toggle joins its title; its children stay outside, visible.
 * - Delete on an empty line before a toggle removes the line; the caret is at the title start.
 * - Backspace at the start of a code block, or Delete before one, does nothing.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

/** Toggle open state outlives a test on the shared page, so every test gets its own ids. */
const scope = (prefix: string, blocks: OutputBlockData[]): OutputBlockData[] => blocks.map(item => ({
  ...item,
  id: `${prefix}${item.id ?? ''}`,
  ...(item.parent === undefined ? {} : { parent: `${prefix}${item.parent}` }),
  ...(item.content === undefined ? {} : { content: item.content.map(id => `${prefix}${id}`) }),
}));

/** Loads `blocks` with every id prefixed, opening the ones marked `isOpen`; returns the id maker. */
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

const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const REDO = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const CODE = (parent?: string): OutputBlockData =>
  ({ id: 'cd', type: 'code', data: { code: 'let a', language: 'plain' }, ...(parent === undefined ? {} : { parent }) });

test.describe('Delete and Backspace next to toggles and code (user decisions)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('Delete before a collapsed toggle joins its title; its children show outside, one undo hides them again', async ({ page }) => {
    const id = await createBlok(page, 'dba1-', [
      P('cur', 'para'),
      { id: 't', type: 'toggle', data: { text: 'Title' }, content: ['k1', 'k2'] },
      { ...P('k1', 'one', 't'), content: ['k1k'] },
      P('k1k', 'deep', 'k1'),
      P('k2', 'two', 't'),
      P('z', 'after'),
    ]);

    await expect(block(page, id('k1'))).toBeHidden();

    await placeCaret(page, id('cur'), 'end');
    await page.keyboard.press('Delete');

    await expect.poll(() => savedBlocks(page, 'dba1-')).toEqual([
      'cur:paragraph:paraTitle:root', 'k1:paragraph:one:root', 'k1k:paragraph:deep:k1', 'k2:paragraph:two:root', 'z:paragraph:after:root',
    ]);
    await expect(block(page, id('k1'))).toBeVisible();
    await expect(block(page, id('k1k'))).toBeVisible();
    await expect(block(page, id('k2'))).toBeVisible();

    await page.keyboard.press(UNDO);

    await expect(block(page, id('t'))).toBeVisible();
    await expect(block(page, id('k1'))).toBeHidden();
    await expect(block(page, id('k1k'))).toBeHidden();
    await expect(block(page, id('k2'))).toBeHidden();

    await page.keyboard.press(REDO);

    await expect(block(page, id('t'))).toHaveCount(0);
    await expect(block(page, id('k1k'))).toBeVisible();
    await expect(block(page, id('k2'))).toBeVisible();
  });

  for (const [index, [name, title, open]] of ([
    ['a collapsed toggle', { id: 't', type: 'toggle', data: { text: 'Title' }, content: ['k'] }, false],
    ['an open toggle', { id: 't', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['k'] }, true],
    ['a collapsed toggleable heading', { id: 't', type: 'header', data: { text: 'Title', level: 2, isToggleable: true }, content: ['k'] }, false],
    ['an open toggleable heading', { id: 't', type: 'header', data: { text: 'Title', level: 2, isToggleable: true, isOpen: true }, content: ['k'] }, true],
  ] as Array<[string, OutputBlockData, boolean]>).entries()) {
    test(`Delete on an empty line before ${name} removes the line; typing lands at the title start`, async ({ page }) => {
      const prefix = `dbe${index}-`;
      const id = await createBlok(page, prefix, [P('cur', ''), title, P('k', 'kid', 't'), P('z', 'after')]);

      await expect(block(page, id('k'))).toBeVisible({ visible: open });

      await placeCaret(page, id('cur'), 'end');
      await page.keyboard.press('Delete');
      await expect(block(page, id('cur'))).toHaveCount(0);
      await page.keyboard.type('X');

      await expect.poll(() => savedBlocks(page, prefix)).toEqual([`t:${title.type}:XTitle:root`, 'k:paragraph:kid:t', 'z:paragraph:after:root']);
      await expect(block(page, id('k'))).toBeVisible({ visible: open });
    });
  }

  test('Delete on an empty first line of a callout before a toggle removes the line; typing lands at the title start', async ({ page }) => {
    const id = await createBlok(page, 'dbc-', [
      { id: 'co', type: 'callout', data: { emoji: '' }, content: ['cur', 't'] },
      P('cur', '', 'co'),
      { id: 't', type: 'toggle', data: { text: 'Title' }, parent: 'co', content: ['k'] },
      P('k', 'kid', 't'),
    ]);

    await placeCaret(page, id('cur'), 'end');
    await page.keyboard.press('Delete');
    await expect(block(page, id('cur'))).toHaveCount(0);
    await page.keyboard.type('X');

    await expect.poll(() => savedBlocks(page, 'dbc-')).toEqual(['co:callout::root', 't:toggle:XTitle:co', 'k:paragraph:kid:t']);
    await expect(block(page, id('k'))).toBeHidden();
  });

  for (const [index, [name, blocks]] of ([
    ['after a line', [P('a', 'above'), CODE()]],
    ['after the last line of an open toggle', [
      { id: 't', type: 'toggle', data: { text: 'T', isOpen: true }, content: ['k'] },
      P('k', 'kid', 't'),
      CODE(),
    ]],
    ['inside an open toggle, after its first line', [
      { id: 't', type: 'toggle', data: { text: 'T', isOpen: true }, content: ['k', 'cd'] },
      P('k', 'kid', 't'),
      CODE('t'),
    ]],
  ] as Array<[string, OutputBlockData[]]>).entries()) {
    test(`Backspace at the start of a code block ${name} does nothing; typing still lands in the code`, async ({ page }) => {
      const prefix = `dbk${index}-`;
      const id = await createBlok(page, prefix, blocks);
      const before = await savedBlocks(page, prefix);

      await placeCaret(page, id('cd'), 'start');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');

      await expect.poll(() => savedBlocks(page, prefix)).toEqual(before);
      await expect(block(page, id('cd'))).not.toHaveAttribute('data-blok-selected', 'true');

      await page.keyboard.type('Q');

      await expect.poll(async () => (await savedBlocks(page, prefix)).find(entry => entry.startsWith('cd:'))).toMatch(/^cd:code:Qlet a:/);
    });
  }

  test('Delete at the end of a line before a code block does nothing', async ({ page }) => {
    const id = await createBlok(page, 'dbd-', [P('cur', 'line'), CODE()]);

    await placeCaret(page, id('cur'), 'end');
    await page.keyboard.press('Delete');
    await page.keyboard.type('Q');

    await expect.poll(() => savedBlocks(page, 'dbd-')).toEqual(['cur:paragraph:lineQ:root', 'cd:code:let a:root']);
  });
});
