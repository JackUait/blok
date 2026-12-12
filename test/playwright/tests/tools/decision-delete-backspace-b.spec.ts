import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * User decisions, with real keys: a parent line and its first child line join.
 * Delete at the end of the parent, or Backspace at the start of the first child.
 * The joined line's own children and the later lines stay where they are.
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


/** `id|text before the caret` in the block whose own field holds the caret. */
const caretAt = async (page: Page, prefix: string): Promise<string> => page.evaluate((idPrefix) => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const holder = element?.closest('[data-blok-id]') ?? null;

  if (holder === null || anchor === null || selection === null) {
    return 'none';
  }
  const field = element?.closest('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? holder;
  const before = document.createRange();

  before.selectNodeContents(field);
  before.setEnd(anchor, selection.anchorOffset);

  return `${(holder.getAttribute('data-blok-id') ?? '').replace(idPrefix, '')}|${before.toString()}`;
}, prefix);

/** Clicks the block's own field, then moves the caret with a real Home or End key. */
const caretTo = async (page: Page, id: string, at: 'start' | 'end'): Promise<void> => {
  const field = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await field.click();
  await page.keyboard.press(at === 'start' ? 'Home' : 'End');
};

const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const REDO = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

const P = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }) });

const LI = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }) });

/** Presses `key` in `id`, checks the result and the caret, then one undo and one redo; returns the redone document. */
const joinCase = async (
  page: Page,
  prefix: string,
  blocks: OutputBlockData[],
  step: { id: string; key: 'Delete' | 'Backspace' },
  expected: { saved: string[]; caret: string }
): Promise<string[]> => {
  const id = await createBlok(page, prefix, blocks);
  const original = await savedBlocks(page, prefix);

  await caretTo(page, id(step.id), step.key === 'Delete' ? 'end' : 'start');
  await page.keyboard.press(step.key);

  await expect.poll(() => savedBlocks(page, prefix)).toEqual(expected.saved);
  expect(await caretAt(page, prefix)).toBe(expected.caret);

  await page.keyboard.press(UNDO);
  await expect.poll(() => savedBlocks(page, prefix)).toEqual(original);

  await page.keyboard.press(REDO);
  await expect.poll(() => savedBlocks(page, prefix)).toEqual(expected.saved);

  return savedBlocks(page, prefix);
};

test.describe('A parent line and its first child line join (user decisions)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('Delete at the end of an open toggle title joins the first line; its child and the next line stay inside', async ({ page }) => {
    const saved = ['t:toggle:Detailsfirst:root', 'kk:paragraph:deep:t', 'k2:paragraph:second:t', 'z:paragraph:after:root'];

    expect(await joinCase(page, 'dbb1-', [
      { id: 't', type: 'toggle', data: { text: 'Details', isOpen: true }, content: ['k', 'k2'] },
      P('k', 'first', 't', ['kk']),
      P('kk', 'deep', 'k'),
      P('k2', 'second', 't'),
      P('z', 'after'),
    ], { id: 't', key: 'Delete' }, {
      saved,
      caret: 't|Details',
    })).toEqual(saved);
  });

  test('Delete at the end of an open toggle heading joins its first line', async ({ page }) => {
    const saved = ['h:header:Headfirst:root', 'k2:paragraph:second:h'];

    expect(await joinCase(page, 'dbb2-', [
      { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true, isOpen: true }, content: ['k', 'k2'] },
      P('k', 'first', 'h'),
      P('k2', 'second', 'h'),
    ], { id: 'h', key: 'Delete' }, {
      saved,
      caret: 'h|Head',
    })).toEqual(saved);
  });

  test('Delete at the end of a line joins its nested line', async ({ page }) => {
    const saved = ['x:paragraph:Parentnested:root', 'n2:paragraph:more:x', 'z:paragraph:below:root'];

    expect(await joinCase(page, 'dbb3-', [
      P('x', 'Parent', undefined, ['n', 'n2']),
      P('n', 'nested', 'x'),
      P('n2', 'more', 'x'),
      P('z', 'below'),
    ], { id: 'x', key: 'Delete' }, {
      saved,
      caret: 'x|Parent',
    })).toEqual(saved);
  });

  test('Delete at the end of the last sub-item joins the next outer item', async ({ page }) => {
    const saved = ['li:list:item:root', 'lk:list:subtwo:li'];

    expect(await joinCase(page, 'dbb4-', [
      LI('li', 'item', undefined, ['lk']),
      LI('lk', 'sub', 'li'),
      LI('l2', 'two'),
    ], { id: 'lk', key: 'Delete' }, {
      saved,
      caret: 'lk|sub',
    })).toEqual(saved);
  });

  test('Backspace at the start of the first line of an open toggle joins it to the title; the next line stays inside', async ({ page }) => {
    const saved = ['t:toggle:Detailsfirst:root', 'kk:paragraph:deep:t', 'm:paragraph:second:t', 'z:paragraph:after:root'];

    expect(await joinCase(page, 'dbb5-', [
      { id: 't', type: 'toggle', data: { text: 'Details', isOpen: true }, content: ['k', 'm'] },
      P('k', 'first', 't', ['kk']),
      P('kk', 'deep', 'k'),
      P('m', 'second', 't'),
      P('z', 'after'),
    ], { id: 'k', key: 'Backspace' }, {
      saved,
      caret: 't|Details',
    })).toEqual(saved);
  });

  test('Backspace at the start of the first line of an open toggle heading joins it to the title', async ({ page }) => {
    const saved = ['h:header:Headkid:root', 'm:paragraph:more:h'];

    expect(await joinCase(page, 'dbb6-', [
      { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true, isOpen: true }, content: ['k', 'm'] },
      P('k', 'kid', 'h'),
      P('m', 'more', 'h'),
    ], { id: 'k', key: 'Backspace' }, {
      saved,
      caret: 'h|Head',
    })).toEqual(saved);
  });

  test('Backspace at the start of the first line nested in a quote joins it to the quote', async ({ page }) => {
    const saved = ['q:quote:saidnested:root', 'm:paragraph:more:q'];

    expect(await joinCase(page, 'dbb7-', [
      { id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n', 'm'] },
      P('n', 'nested', 'q'),
      P('m', 'more', 'q'),
    ], { id: 'n', key: 'Backspace' }, {
      saved,
      caret: 'q|said',
    })).toEqual(saved);
  });
});
