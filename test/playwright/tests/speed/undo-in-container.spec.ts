/**
 * Speed law: undo and redo of a change to many blocks under one parent. After
 * each, closed toggles and tabs that hide a changed block open. The search for
 * a toggle mark reads the whole parent when there is none, so asking for each
 * block costs the square of their number. This counts the elements searched,
 * not milliseconds. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { MODIFIER_KEY } from '../../../../src/components/constants';

declare global {
  interface Window {
    blokInstance?: Blok;
    /** Elements read by searches for a toggle mark that found none. */
    searched?: number;
  }
}

const SMALL = 200;
const TIMES = 4;
/** As the blocks grow 4 times, so may the work. Asking for each block grows it 16 times. */
const GROWTH = TIMES * 1.5;

const line = (id: string, parent?: string): OutputBlockData => (
  { id, type: 'paragraph', data: { text: 'Line' }, ...(parent === undefined ? {} : { parent }) }
);
const ids = (count: number): string[] => Array.from({ length: count }, (_, at) => `k${at}`);
const childrenOf = (parent: string, count: number): OutputBlockData[] => ids(count).map((id) => line(id, parent));

const CONTAINERS: Record<string, (count: number) => OutputBlockData[]> = {
  table: (count) => [
    {
      id: 'box',
      type: 'table',
      data: { withHeadings: false, content: Array.from({ length: count / 10 }, (_, row) => ids(count).slice(row * 10, row * 10 + 10).map((id) => ({ blocks: [id] }))) },
      content: ids(count),
    },
    ...childrenOf('box', count),
  ],
  callout: (count) => [{ id: 'box', type: 'callout', data: {}, content: ids(count) }, ...childrenOf('box', count)],
  columns: (count) => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'other'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ids(count) },
    ...childrenOf('box', count),
    { id: 'other', type: 'column', data: {}, parent: 'row', content: ['beside'] },
    line('beside', 'other'),
  ],
  tab: (count) => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'other'] },
    { id: 'box', type: 'tab', data: { title: 'One' }, parent: 'tabs', content: ids(count) },
    ...childrenOf('box', count),
    { id: 'other', type: 'tab', data: { title: 'Two' }, parent: 'tabs', content: ['beside'] },
    line('beside', 'other'),
  ],
};

const open = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (data) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: data } });
    await window.blokInstance.isReady;

    const find = Element.prototype.querySelector;

    window.searched = 0;
    Element.prototype.querySelector = function (this: Element, selector: string): Element | null {
      const found = find.call(this, selector);

      if (found === null && selector.includes('data-blok-toggle-open')) {
        window.searched = (window.searched ?? 0) + this.getElementsByTagName('*').length;
      }

      return found;
    } as typeof find;
  }, [line('first'), ...blocks]);
};

/** Makes every block bold in one step, with the caret in the first line. */
const makeBold = async (page: Page, blocks: string[]): Promise<void> => {
  await page.locator('[data-blok-id="first"] [contenteditable="true"]').click();
  await page.evaluate(async (changed) => {
    const updates: Array<Promise<unknown>> = [];

    window.blokInstance?.blocks.transact?.(() => {
      changed.forEach((id) => updates.push(Promise.resolve(window.blokInstance?.blocks.update(id, { text: '<b>New</b>' }))));
    });
    await Promise.all(updates);
  }, blocks);
  await expect(page.locator('[data-blok-id^="k"] b, [data-blok-id^="k"] strong')).toHaveCount(blocks.length);
};

const searchedWhile = async (page: Page, act: () => Promise<void>): Promise<number> => {
  await page.evaluate(() => {
    window.searched = 0;
  });
  await act();

  return page.evaluate(() => window.searched ?? 0);
};

/** Elements searched by the undo and by the redo. */
const costs = async (page: Page, blocks: OutputBlockData[], count: number): Promise<number[]> => {
  const bold = page.locator('[data-blok-id^="k"] b, [data-blok-id^="k"] strong');

  await open(page, blocks);
  await makeBold(page, ids(count));

  const undo = await searchedWhile(page, async () => {
    await page.keyboard.press(`${MODIFIER_KEY}+z`);
    await expect(bold).toHaveCount(0);
  });
  const redo = await searchedWhile(page, async () => {
    await page.keyboard.press(`${MODIFIER_KEY}+Shift+z`);
    await expect(bold).toHaveCount(count);
  });

  return [undo, redo];
};

test.describe('undo and redo of a change to every block of a container', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const [name, blocksOf] of Object.entries(CONTAINERS)) {
    test(`the search for what hides them grows with the blocks, not their square: ${name}`, async ({ page }) => {
      const small = await costs(page, blocksOf(SMALL), SMALL);
      const large = await costs(page, blocksOf(SMALL * TIMES), SMALL * TIMES);

      large.forEach((cost, at) => {
        expect(cost, at === 0 ? 'undo' : 'redo').toBeLessThanOrEqual(small[at] * GROWTH);
      });
    });
  }

  const toggle = (id: string, isOpen: boolean, content: string[], parent?: string): OutputBlockData => (
    { id, type: 'toggle', data: { text: id, isOpen }, content, ...(parent === undefined ? {} : { parent }) }
  );
  const REVEALS: Array<{ name: string; blocks: OutputBlockData[]; changed: string[]; shown: string[]; hidden: string[] }> = [
    {
      name: 'a closed toggle in a table cell',
      blocks: [
        { id: 'table', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['k0'] }, { blocks: ['closed'] }]] }, content: ['k0', 'closed'] },
        line('k0', 'table'),
        toggle('closed', false, ['k1', 'k2'], 'table'), line('k1', 'closed'), line('k2', 'closed'),
      ],
      changed: ['k0', 'k1', 'k2'],
      shown: ['k0', 'k1', 'k2'],
      hidden: [],
    },
    {
      name: 'a closed toggle around an open one',
      blocks: [toggle('outer', false, ['inner']), toggle('inner', true, ['k0', 'k1'], 'outer'), line('k0', 'inner'), line('k1', 'inner')],
      changed: ['k0', 'k1'],
      shown: ['k0', 'k1'],
      hidden: [],
    },
    {
      name: 'a block that opens the parent of the next one, and a closed toggle where nothing changed',
      blocks: [
        toggle('outer', false, ['k0', 'inner', 'other']), line('k0', 'outer'),
        toggle('inner', false, ['k1'], 'outer'), line('k1', 'inner'),
        toggle('other', false, ['same'], 'outer'), line('same', 'other'),
      ],
      changed: ['k0', 'k1'],
      shown: ['k0', 'k1', 'other'],
      hidden: ['same'],
    },
    {
      name: 'tabs that hide each other: the last changed one stays open',
      blocks: [
        { id: 'tabs', type: 'tabs', data: {}, content: ['one', 'two'] },
        { id: 'one', type: 'tab', data: { title: 'One' }, parent: 'tabs', content: ['k0', 'k2'] }, line('k0', 'one'), line('k2', 'one'),
        { id: 'two', type: 'tab', data: { title: 'Two' }, parent: 'tabs', content: ['k1'] }, line('k1', 'two'),
      ],
      changed: ['k0', 'k1', 'k2'],
      shown: ['k0', 'k2'],
      hidden: ['k1'],
    },
  ];

  for (const { name, blocks, changed, shown, hidden } of REVEALS) {
    test(`an undo opens what hides the changed blocks: ${name}`, async ({ page }) => {
      await open(page, blocks);
      await makeBold(page, changed);
      await page.keyboard.press(`${MODIFIER_KEY}+z`);
      await expect(page.locator('[data-blok-id^="k"] b, [data-blok-id^="k"] strong')).toHaveCount(0);

      for (const id of shown) {
        await expect(page.locator(`[data-blok-id="${id}"]`)).toBeVisible();
      }
      for (const id of hidden) {
        await expect(page.locator(`[data-blok-id="${id}"]`)).toBeHidden();
      }
    });
  }
});
