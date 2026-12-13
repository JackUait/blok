import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { dragBetweenCharacters } from '../helpers/text-drag';

/**
 * Neighbour Lab 3 (USER, 2026-12-12): cases next to the decided rules that
 * must keep working. Answer 4 opens a toggle for an undo of a non-keyboard
 * change; a keyboard change already opened it through its caret, and still must.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type Block = OutputBlockData;

const HOLDER_ID = 'blok';

const createBlok = async (page: Page, blocks: Block[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    localStorage.clear();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    container.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

const p = (id: string, text: string, parent?: string): Block => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const openState = (page: Page, id: string): Promise<string | null> =>
  holder(page, id).locator('[data-blok-toggle-open]').first().getAttribute('data-blok-toggle-open');

const textOf = async (page: Page, id: string): Promise<string> => {
  const blocks = blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []));
  const text: unknown = blocks.find(entry => entry.id === id)?.data.text;

  return typeof text === 'string' ? text : '';
};

const savedIds = async (page: Page): Promise<string[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []).map(block => block.id ?? ''));

const TABS: Block[] = [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p'] },
  p('t1p', 'one', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
  p('t2p', 'secret', 't2'),
];

test.describe('decisions next to lab 3', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('keyboard: typing in a toggle child, collapsing it, then Cmd+Z reverts the text and opens the toggle', async ({ page }) => {
    await createBlok(page, [
      { id: 't', type: 'toggle', data: { text: 'Toggle t' }, content: ['k1'] },
      p('k1', 'kid', 't'),
      p('below', 'below'),
    ]);
    await holder(page, 't').locator('[data-blok-toggle-arrow]').first().click();
    await expect(editable(page, 'k1')).toBeVisible();

    await editable(page, 'k1').click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await expect.poll(() => textOf(page, 'k1')).toBe('kidX');
    await holder(page, 't').locator('[data-blok-toggle-arrow]').first().click();
    await expect(editable(page, 'k1')).toBeHidden();

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(() => textOf(page, 'k1')).toBe('kid');
    await expect.poll(() => openState(page, 't')).toBe('true');
    await expect(editable(page, 'k1')).toBeVisible();
  });

  test('keyboard: typing in a tab line, switching tabs, then Cmd+Z reverts the text and shows that tab', async ({ page }) => {
    await createBlok(page, TABS);
    await editable(page, 't1p').click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await expect.poll(() => textOf(page, 't1p')).toBe('oneX');
    await page.getByRole('tab', { name: 'Beta', exact: true }).click();
    await expect(editable(page, 't2p')).toBeVisible();
    await expect(editable(page, 't1p')).toBeHidden();

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(() => textOf(page, 't1p')).toBe('one');
    await expect(editable(page, 't1p')).toBeVisible();
  });

  test('a toggle heading turned into a plain heading by the API releases its children', async ({ page }) => {
    await createBlok(page, [
      { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true }, content: ['k1'] },
      p('k1', 'kid', 'h'),
    ]);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.convert('h', 'header', { level: 2 });
    });
    await expect(editable(page, 'k1')).toBeVisible();
    const parentOfKid = (): Promise<string | null> => page.evaluate(async () =>
      ((await window.blokInstance?.save())?.blocks ?? []).find(block => block.id === 'k1')?.parent ?? null);

    await expect.poll(parentOfKid).toBeNull();
  });

  test('api delete of a plain heading lifts its child to its place', async ({ page }) => {
    await createBlok(page, [
      { id: 'h', type: 'header', data: { text: 'Head', level: 2 }, content: ['k1'] },
      p('k1', 'kid', 'h'),
      p('z', 'zed'),
    ]);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.delete(window.blokInstance.blocks.getBlockIndex('h'));
    });
    await expect.poll(() => savedIds(page)).toEqual(['k1', 'z']);
  });

  test('line above a table -> the second line of a two-line cell: the table and its cells stay', async ({ page }) => {
    await createBlok(page, [
      p('a', 'alpha'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1', 'x1b'] }, { blocks: ['x2'] }]] },
        content: ['x1', 'x1b', 'x2'],
      },
      p('x1', 'cellA', 'tbl'),
      p('x1b', 'lower', 'tbl'),
      p('x2', 'cellB', 'tbl'),
    ]);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'x1b'), offset: 2 });
    await page.keyboard.press('Backspace');

    await expect.poll(() => textOf(page, 'a')).toBe('al');
    await expect.poll(() => textOf(page, 'x1b')).toBe('wer');
    expect(await savedIds(page)).toEqual(expect.arrayContaining(['tbl', 'x2']));
    // The range covers the cell's first line whole, so it goes.
    expect(await savedIds(page)).not.toContain('x1');
  });
});
