import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Sweep G6 rows that need a real browser: arrows at the end of the document
 * next to hidden children (jsdom puts a caret inside display:none, Chromium
 * does not), and read-only mode with real clicks, keys and pointer drags.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const MOVE_UP = process.platform === 'darwin' ? 'Meta+Shift+ArrowUp' : 'Control+Shift+ArrowUp';

type Block = OutputBlockData;

const createBlok = async (page: Page, blocks: Block[], readOnly = false): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks, startReadOnly }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks }, readOnly: startReadOnly });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks, startReadOnly: readOnly });
};

const p = (id: string, text: string, parent?: string): Block => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

/** Id of the block holding the caret. */
const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

/** Own text of each block, from the DOM: a hidden block still has its text. */
const texts = (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(
  Array.from(document.querySelectorAll('[data-blok-id]')).map(holder => {
    const own = Array.from(holder.querySelectorAll('[contenteditable]')).find(element => element.closest('[data-blok-id]') === holder);

    return [holder.getAttribute('data-blok-id') ?? '', own?.textContent ?? ''];
  })
));

/** Block ids in DOM order with their parent block id. */
const tree = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-id]')).map(holder => {
    const parent = holder.parentElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? '';

    return `${holder.getAttribute('data-blok-id') ?? ''}@${parent}`;
  }));

interface EdgeRow {
  name: string;
  blocks: Block[];
  title: string;
  key: string;
}

const EDGE_ROWS: EdgeRow[] = [
  {
    name: 'G6-pw-down-last-collapsed-toggle: ArrowDown on a collapsed toggle that ends the document never types into its hidden child',
    blocks: [p('g1-z', 'before'), { id: 'g1-t', type: 'toggle', data: { text: 'Title' }, content: ['g1-k'] }, p('g1-k', 'kid', 'g1-t')],
    title: 'g1-t',
    key: 'ArrowDown',
  },
  {
    name: 'G6-pw-down-last-collapsed-heading: ArrowDown on a collapsed heading that ends the document never types into its hidden child',
    blocks: [p('g2-z', 'before'), { id: 'g2-t', type: 'header', data: { text: 'Title', level: 2, isToggleable: true }, content: ['g2-k'] }, p('g2-k', 'kid', 'g2-t')],
    title: 'g2-t',
    key: 'ArrowDown',
  },
  {
    name: 'G6-pw-right-last-collapsed-toggle: ArrowRight at the end of a collapsed toggle that ends the document never types into its hidden child',
    blocks: [p('g3-z', 'before'), { id: 'g3-t', type: 'toggle', data: { text: 'Title' }, content: ['g3-k'] }, p('g3-k', 'kid', 'g3-t')],
    title: 'g3-t',
    key: 'ArrowRight',
  },
];

const readOnlyFixture = (): Block[] => [
  { id: 'ro-tb', type: 'tabs', data: {}, content: ['ro-tb1', 'ro-tb2'] },
  { id: 'ro-tb1', type: 'tab', data: { title: 'Alpha' }, parent: 'ro-tb', content: ['ro-a1', 'ro-a2'] },
  p('ro-a1', 'alpha one', 'ro-tb1'),
  p('ro-a2', 'alpha two', 'ro-tb1'),
  { id: 'ro-tb2', type: 'tab', data: { title: 'Beta' }, parent: 'ro-tb', content: ['ro-z'] },
  p('ro-z', 'beta', 'ro-tb2'),
  {
    id: 'ro-tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['ro-c1', 'ro-c2'] }, { blocks: ['ro-d'] }]] },
    content: ['ro-c1', 'ro-c2', 'ro-d'],
  },
  p('ro-c1', 'cell one', 'ro-tbl'),
  p('ro-c2', 'cell two', 'ro-tbl'),
  p('ro-d', 'cell three', 'ro-tbl'),
  p('ro-x', 'after'),
];

test.describe('sweep G6: document edges and read-only, in a browser', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  EDGE_ROWS.forEach(row => {
    test(row.name, async ({ page }) => {
      const kid = row.title.replace('-t', '-k');

      await createBlok(page, row.blocks);
      await page.locator(`[data-blok-id="${row.title}"] [contenteditable="true"]`).first().click();
      await page.keyboard.press('End');
      await expect.poll(() => caretBlock(page)).toBe(row.title);

      await page.keyboard.press(row.key);
      await page.keyboard.type('x');

      await expect.poll(async () => (await texts(page))[kid]).toBe('kid');
      await expect.poll(() => caretBlock(page)).not.toBe(kid);
    });
  });

  // A local API move stands in for the peer path: the DOM outcome is the same, the update path is not.
  test('G6-pw-caret-block-moved-into-collapsed-toggle (current, question): typing after the move', async ({ page }) => {
    await createBlok(page, [
      { id: 'mv-t', type: 'toggle', data: { text: 'Title' }, content: ['mv-k'] },
      p('mv-k', 'kid', 'mv-t'),
      p('mv-x', 'mine'),
    ]);
    await page.getByText('mine', { exact: true }).click();
    await page.keyboard.press('End');
    await expect.poll(() => caretBlock(page)).toBe('mv-x');
    await page.evaluate(() => {
      (window.blokInstance?.blocks as unknown as { moveTo: (id: string, to: unknown) => void }).moveTo('mv-x', { parentId: 'mv-t', position: 'end' });
    });
    await expect(page.getByText('mine', { exact: true })).toBeHidden();
    await page.keyboard.type('Q');

    // Current: report what the key did. The hidden line must not take the letter.
    expect((await texts(page))['mv-x']).toBe('mine');
  });

  for (const [where, id] of [['active tab', 'ro-a2'], ['table cell', 'ro-c2']] as const) {
    test(`G6-pw-readonly-move-up-${where === 'active tab' ? 'tab' : 'cell'}: the move-up shortcut on a line in the ${where} changes nothing`, async ({ page }) => {
      await createBlok(page, readOnlyFixture(), true);
      const before = await tree(page);
      const text = id === 'ro-a2' ? 'alpha two' : 'cell two';

      await page.getByText(text, { exact: true }).click();
      await page.keyboard.press(MOVE_UP);

      expect(await tree(page)).toEqual(before);
    });

    test(`G6-pw-readonly-keys-${where === 'active tab' ? 'tab' : 'cell'}: Backspace, Delete and Enter on a line in the ${where} change nothing`, async ({ page }) => {
      await createBlok(page, readOnlyFixture(), true);
      const before = await tree(page);
      const beforeTexts = await texts(page);
      const text = id === 'ro-a2' ? 'alpha two' : 'cell two';

      await page.getByText(text, { exact: true }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('End');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Enter');

      expect(await tree(page)).toEqual(before);
      expect(await texts(page)).toEqual(beforeTexts);
    });

    test(`G6-pw-readonly-drag-${where === 'active tab' ? 'tab' : 'cell'}: a pointer drag from the handle moves nothing in the ${where}`, async ({ page }) => {
      await createBlok(page, readOnlyFixture(), true);
      const before = await tree(page);
      const text = id === 'ro-a2' ? 'alpha two' : 'cell two';
      const box = await page.getByText(text, { exact: true }).boundingBox();

      if (box === null) {
        throw new Error(`no box for ${id}`);
      }
      // Read-only keeps the handle for its copy-link menu (read-only-hide-controls.spec.ts).
      await page.mouse.move(box.x + 5, box.y + box.height / 2);
      const handle = await page.locator(HANDLE).boundingBox();

      if (handle === null) {
        throw new Error('no handle');
      }
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2, handle.y - 60, { steps: 15 });
      await page.mouse.up();

      expect(await tree(page)).toEqual(before);
    });

    test(`G6-pw-readonly-move-up-from-handle-${where === 'active tab' ? 'tab' : 'cell'}: after opening the handle menu beside a line in the ${where}, move-up changes nothing`, async ({ page }) => {
      await createBlok(page, readOnlyFixture(), true);
      const before = await tree(page);
      const text = id === 'ro-a2' ? 'alpha two' : 'cell two';
      const box = await page.getByText(text, { exact: true }).boundingBox();

      if (box === null) {
        throw new Error(`no box for ${id}`);
      }
      await page.mouse.move(box.x + 5, box.y + box.height / 2);
      await page.locator(HANDLE).click();
      await page.keyboard.press('Escape');
      await page.keyboard.press(MOVE_UP);

      expect(await tree(page)).toEqual(before);
    });

    test(`G6-pw-readonly-move-up-after-switch-${where === 'active tab' ? 'tab' : 'cell'}: with the caret placed before read-only turns on, move-up changes nothing in the ${where}`, async ({ page }) => {
      await createBlok(page, readOnlyFixture());
      const text = id === 'ro-a2' ? 'alpha two' : 'cell two';

      await page.getByText(text, { exact: true }).click();
      await expect.poll(() => caretBlock(page)).toBe(id);
      await page.evaluate(async () => {
        await window.blokInstance?.readOnly.set(true);
      });
      const before = await tree(page);

      await page.keyboard.press(MOVE_UP);

      expect(await tree(page)).toEqual(before);
    });
  }
});
