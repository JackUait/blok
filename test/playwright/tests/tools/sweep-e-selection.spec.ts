import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';

/**
 * Selections across a collapsed toggle, where jsdom cannot show the caret or
 * the browser's own clipboard shortcuts.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

type Block = OutputBlockData;

const createBlok = async (page: Page, blocks: Block[]): Promise<void> => {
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

const savedBlocks = async (page: Page, prefix: string): Promise<string[]> => {
  const strip = (id: string | undefined): string => (id ?? 'root').replace(prefix, '');

  return blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text ?? block.data.title;

      return `${strip(block.id)}:${block.type}:${typeof text === 'string' ? text : ''}:${strip(block.parent)}`;
    });
};

/** Selects from `from` at a character offset to `to` at a character offset. */
const selectText = async (page: Page, from: [string, number], to: [string, number]): Promise<void> => {
  await page.locator(`[data-blok-id="${from[0]}"] [contenteditable="true"]`).first().click();
  await page.evaluate(({ start, end }) => {
    const point = (id: string, offset: number): { node: Node; offset: number } => {
      const holder = document.querySelector(`[data-blok-id="${id}"]`);
      const editable = Array.from(holder?.querySelectorAll('[contenteditable="true"]') ?? [])
        .find(element => element.closest('[data-blok-id]') === holder);

      if (editable === undefined) {
        throw new Error(`no editable in ${id}`);
      }
      const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
      let left = offset;

      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const length = node.textContent?.length ?? 0;

        if (left <= length) {
          return { node, offset: left };
        }
        left -= length;
      }

      return { node: editable, offset: editable.childNodes.length };
    };
    const a = point(start[0], start[1]);
    const b = point(end[0], end[1]);
    const selection = window.getSelection();

    selection?.removeAllRanges();
    selection?.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
  }, { start: from, end: to });
};

const collapsed = (prefix: string): Block[] => [
  { id: `${prefix}a`, type: 'paragraph', data: { text: 'alpha' } },
  { id: `${prefix}t`, type: 'toggle', data: { text: 'Title' }, content: [`${prefix}k`] },
  { id: `${prefix}k`, type: 'paragraph', data: { text: 'kid' }, parent: `${prefix}t` },
  { id: `${prefix}z`, type: 'paragraph', data: { text: 'zed' } },
];

const dragText = async (page: Page, from: string, to: string): Promise<void> => {
  const start = await page.locator(`[data-blok-id="${from}"] [contenteditable="true"]`).first().boundingBox();
  const end = await page.locator(`[data-blok-id="${to}"] [contenteditable="true"]`).first().boundingBox();

  if (start === null || end === null) {
    throw new Error('no box to drag across');
  }
  await page.mouse.move(start.x + 12, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, (start.y + end.y) / 2, { steps: 5 });
  await page.mouse.move(end.x + 12, end.y + end.height / 2, { steps: 10 });
  await page.mouse.up();
};

/** Ids of the blocks whose editables hold the two ends of the page selection. */
const selectionEnds = (page: Page): Promise<string[]> => page.evaluate(() => {
  const selection = window.getSelection();
  const idOf = (node: Node | null | undefined): string => {
    const element = node instanceof Element ? node : node?.parentElement;

    return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? '';
  };

  return selection === null || selection.rangeCount === 0
    ? []
    : [idOf(selection.getRangeAt(0).startContainer), idOf(selection.getRangeAt(0).endContainer)];
});

const database = (prefix: string): Block[] => [
  { id: `${prefix}a`, type: 'paragraph', data: { text: 'alpha' } },
  {
    id: `${prefix}db`,
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [] }],
      activeViewId: 'v',
    },
    content: [`${prefix}r1`],
  },
  { id: `${prefix}r1`, type: 'database-row', parent: `${prefix}db`, data: { properties: { t: 'Row' }, position: 'a0' } },
  { id: `${prefix}z`, type: 'paragraph', data: { text: 'zed' } },
];

const tabsBlocks = (prefix: string): Block[] => [
  { id: `${prefix}a`, type: 'paragraph', data: { text: 'alpha' } },
  { id: `${prefix}tb`, type: 'tabs', data: {}, content: [`${prefix}t1`, `${prefix}t2`] },
  { id: `${prefix}t1`, type: 'tab', data: { title: 'Alpha' }, parent: `${prefix}tb`, content: [`${prefix}t1p`] },
  { id: `${prefix}t1p`, type: 'paragraph', data: { text: 'one' }, parent: `${prefix}t1` },
  { id: `${prefix}t2`, type: 'tab', data: { title: 'Beta' }, parent: `${prefix}tb`, content: [`${prefix}t2p`] },
  { id: `${prefix}t2p`, type: 'paragraph', data: { text: 'secret' }, parent: `${prefix}t2` },
  { id: `${prefix}z`, type: 'paragraph', data: { text: 'zed' } },
];

/** The ids Blok's own clipboard flavor carries after the next cut. */
const watchCut = (page: Page): Promise<void> => page.evaluate(() => {
  window.addEventListener('cut', (event) => {
    const raw = event.clipboardData?.getData('application/x-blok') ?? '[]';

    document.body.dataset.cutIds = (JSON.parse(raw) as Array<{ id: string }>).map(block => block.id).join(',');
  }, { once: true });
});

test.describe('sweep E: selections across a collapsed toggle', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('E-pw-typing-over-range-from-collapsed-toggle: the letter lands at the join point', async ({ page }) => {
    const prefix = 'e1-';

    await createBlok(page, collapsed(prefix));
    await selectText(page, [`${prefix}t`, 2], [`${prefix}z`, 1]);
    await page.keyboard.type('x');

    await expect.poll(() => savedBlocks(page, prefix)).toEqual(['a:paragraph:alpha:root', 't:toggle:Tixed:root', 'k:paragraph:kid:t']);
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
  });

  test('E-pw-cut-range-from-collapsed-toggle: undo keeps the child hidden', async ({ page }) => {
    const prefix = 'e2-';

    await createBlok(page, collapsed(prefix));
    const before = await savedBlocks(page, prefix);

    await selectText(page, [`${prefix}t`, 2], [`${prefix}z`, 1]);
    await page.keyboard.press('ControlOrMeta+x');
    await expect.poll(() => savedBlocks(page, prefix)).toEqual(['a:paragraph:alpha:root', 't:toggle:Tied:root', 'k:paragraph:kid:t']);
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();

    const { undo } = await historyKeys(page);

    await page.keyboard.press(undo);
    await expect.poll(() => savedBlocks(page, prefix)).toEqual(before);
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
    // The toggle hides a child by its holder; a parent alone hiding it is not enough after a later expand.
    expect(await page.locator(`[data-blok-id="${prefix}k"]`).evaluate(element => element.classList.contains('hidden'))).toBe(true);
  });

  test('E-pw-menu-cut-range-from-collapsed-toggle: a cut with no key press, undo keeps the child hidden', async ({ page }) => {
    const prefix = 'e4-';

    await createBlok(page, collapsed(prefix));
    const before = await savedBlocks(page, prefix);

    await selectText(page, [`${prefix}t`, 2], [`${prefix}z`, 1]);
    // An edit-menu cut: the cut event arrives with no keydown before it.
    await page.evaluate(() => {
      const event = new ClipboardEvent('cut', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });

      document.activeElement?.dispatchEvent(event);
    });
    await expect.poll(() => savedBlocks(page, prefix)).toEqual(['a:paragraph:alpha:root', 't:toggle:Tied:root', 'k:paragraph:kid:t']);

    const { undo } = await historyKeys(page);

    await page.keyboard.press(undo);
    await expect.poll(() => savedBlocks(page, prefix)).toEqual(before);
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
    expect(await page.locator(`[data-blok-id="${prefix}k"]`).evaluate(element => element.classList.contains('hidden'))).toBe(true);
  });

  test('E-pw-shift-down-over-collapsed-toggle: the hidden child is never selected', async ({ page }) => {
    const prefix = 'e3-';

    await createBlok(page, collapsed(prefix));
    const input = page.locator(`[data-blok-id="${prefix}a"] [contenteditable="true"]`).first();

    await input.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');

    await expect(page.locator(`[data-blok-id="${prefix}t"]`)).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator(`[data-blok-id="${prefix}z"]`)).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).not.toHaveAttribute('data-blok-selected', 'true');
  });

  test('E-pw-drag-across-database-backspace: the database is not deleted without the delete question', async ({ page }) => {
    const prefix = 'e5-';

    await createBlok(page, database(prefix));
    await dragText(page, `${prefix}a`, `${prefix}z`);
    const ends = await selectionEnds(page);

    await page.keyboard.press('Backspace');

    expect(ends).toEqual([`${prefix}a`, `${prefix}z`]);
    await expect.poll(async () => (await savedBlocks(page, prefix)).map(entry => entry.split(':')[0])).toEqual(['a', 'db', 'r1', 'z']);
  });

  test('E-pw-drag-across-database-backspace-no: answering No keeps everything and leaves the database selected as a block (card 17)', async ({ page }) => {
    const prefix = 'e7-';

    await createBlok(page, database(prefix));
    await dragText(page, `${prefix}a`, `${prefix}z`);
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('alertdialog')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.locator(`[data-blok-id="${prefix}db"]`)).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator(`[data-blok-id="${prefix}a"]`)).not.toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator(`[data-blok-id="${prefix}z"]`)).not.toHaveAttribute('data-blok-selected', 'true');
    await expect.poll(async () => (await savedBlocks(page, prefix)).map(entry => entry.split(':')[0])).toEqual(['a', 'db', 'r1', 'z']);
  });

  test('E-pw-drag-across-database-enter: Enter over a range holding a database changes nothing (card 17)', async ({ page }) => {
    const prefix = 'e8-';

    await createBlok(page, database(prefix));
    const before = await savedBlocks(page, prefix);

    await dragText(page, `${prefix}a`, `${prefix}z`);
    expect(await selectionEnds(page)).toEqual([`${prefix}a`, `${prefix}z`]);
    await page.keyboard.press('Enter');
    await page.keyboard.type('q');

    expect(await savedBlocks(page, prefix)).toEqual(before);
  });

  test('E-pw-drag-across-tabs-cut: the cut copy keeps the tabs block with its tabs', async ({ page }) => {
    const prefix = 'e6-';

    await createBlok(page, tabsBlocks(prefix));
    await dragText(page, `${prefix}a`, `${prefix}z`);
    const ends = await selectionEnds(page);

    await watchCut(page);
    await page.keyboard.press('ControlOrMeta+x');

    expect(ends).toEqual([`${prefix}a`, `${prefix}z`]);
    await expect.poll(() => page.evaluate(() => document.body.dataset.cutIds ?? '')).not.toBe('');
    const cut = (await page.evaluate(() => document.body.dataset.cutIds ?? '')).split(',').map(id => id.replace(prefix, ''));

    expect(cut).toEqual(expect.arrayContaining(['tb', 't1', 't2']));
  });
});
