import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * Arrows and Cmd+Enter on a block selection (RULES K9, K11, K13, K14, K15, K16), through
 * the one action table every origin shares (K1).
 */

const HOLDER_ID = 'blok';

type Blocks = OutputData['blocks'];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);
    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Selects blocks the way the block API does: Escape from text for one, then Shift+ArrowDown for more. */
const select = async (page: Page, id: string, more = 0): Promise<void> => {
  await page.evaluate((blockId) => {
    window.blokInstance?.blocks.getById(blockId)?.select?.();
  }, id);
  for (let i = 0; i < more; i++) {
    await page.keyboard.press('Shift+ArrowDown');
  }
};

const openState = (page: Page, id: string): Promise<string | null> => page.locator(`[data-blok-id="${id}"] [data-blok-toggle-open]`).first().getAttribute('data-blok-toggle-open');

const TOGGLE: Blocks = [
  { id: 'before', type: 'paragraph', data: { text: 'Before' } },
  { id: 'tg', type: 'toggle', data: { text: 'A toggle' }, content: [ 'kid' ] },
  { id: 'kid', type: 'paragraph', data: { text: 'Inside' }, parent: 'tg' },
  { id: 'after', type: 'paragraph', data: { text: 'After' } },
];

test.describe('arrows and Cmd+Enter on a block selection', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  // A toggle's open state is the reader's own, so each case opens it with the key first.
  test('ArrowRight opens a closed toggle and ArrowLeft closes it again; the toggle stays selected (K16)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'tg');
    await expect.poll(() => openState(page, 'tg')).toBe('false');

    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openState(page, 'tg')).toBe('true');
    expect(await selectedIds(page)).toEqual([ 'tg' ]);

    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => openState(page, 'tg')).toBe('false');
    expect(await selectedIds(page)).toEqual([ 'tg' ]);
  });

  test('ArrowRight on an open container selects its first child; ArrowLeft goes back to the parent (K16)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'tg');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openState(page, 'tg')).toBe('true');

    await page.keyboard.press('ArrowRight');
    await expect.poll(() => selectedIds(page)).toEqual([ 'kid' ]);

    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => selectedIds(page)).toEqual([ 'tg' ]);
  });

  test('ArrowDown skips the children of a closed toggle (K12)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'tg');
    await expect.poll(() => openState(page, 'tg')).toBe('false');

    await page.keyboard.press('ArrowDown');

    await expect.poll(() => selectedIds(page)).toEqual([ 'after' ]);
  });

  test('ArrowDown steps into an open toggle (K12)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'tg');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openState(page, 'tg')).toBe('true');

    await page.keyboard.press('ArrowDown');

    await expect.poll(() => selectedIds(page)).toEqual([ 'kid' ]);
  });

  test('Cmd+Down and Cmd+Up select the last and first top-level block, even from a child (K15)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'kid');

    await page.keyboard.press('ControlOrMeta+ArrowDown');
    await expect.poll(() => selectedIds(page)).toEqual([ 'after' ]);

    await page.keyboard.press('ControlOrMeta+ArrowUp');
    await expect.poll(() => selectedIds(page)).toEqual([ 'before' ]);
  });

  test('Alt+Down and Alt+Up step to the next sibling, past an open container\'s children (K14)', async ({ page }) => {
    await mount(page, TOGGLE);
    await select(page, 'tg');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openState(page, 'tg')).toBe('true');

    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => selectedIds(page)).toEqual([ 'after' ]);

    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(() => selectedIds(page)).toEqual([ 'tg' ]);

    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(() => selectedIds(page)).toEqual([ 'before' ]);
  });

  test('Alt+Down on a container\'s last child keeps the selection; it never leaves the container (K14)', async ({ page }) => {
    await mount(page, [
      { id: 'tg', type: 'toggle', data: { text: 'A toggle' }, content: [ 'k1', 'k2' ] },
      { id: 'k1', type: 'paragraph', data: { text: 'First inside' }, parent: 'tg' },
      { id: 'k2', type: 'paragraph', data: { text: 'Last inside' }, parent: 'tg' },
      { id: 'after', type: 'paragraph', data: { text: 'After' } },
    ]);
    await select(page, 'tg');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => openState(page, 'tg')).toBe('true');
    await select(page, 'k1');

    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => selectedIds(page)).toEqual([ 'k2' ]);

    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => selectedIds(page)).toEqual([ 'k2' ]);
  });

  test('after a delete nothing is selected, and the next arrow selects the block before (K11)', async ({ page }) => {
    await mount(page, [
      { id: 'p1', type: 'paragraph', data: { text: 'One' } },
      { id: 'p2', type: 'paragraph', data: { text: 'Two' } },
      { id: 'p3', type: 'paragraph', data: { text: 'Three' } },
    ]);
    await select(page, 'p2');

    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-blok-id="p2"]')).toHaveCount(0);
    expect(await selectedIds(page)).toEqual([]);
    expect(await page.evaluate(() => document.activeElement?.closest('[contenteditable="true"]') ?? null)).toBeNull();

    await page.keyboard.press('ArrowDown');

    await expect.poll(() => selectedIds(page)).toEqual([ 'p1' ]);
  });

  test('Escape clears the selection, and the next arrow selects the block it left (K13)', async ({ page }) => {
    await mount(page, [
      { id: 'p1', type: 'paragraph', data: { text: 'One' } },
      { id: 'p2', type: 'paragraph', data: { text: 'Two' } },
      { id: 'p3', type: 'paragraph', data: { text: 'Three' } },
    ]);
    await select(page, 'p2');

    await page.keyboard.press('Escape');
    await expect.poll(() => selectedIds(page)).toEqual([]);

    await page.keyboard.press('ArrowUp');

    await expect.poll(() => selectedIds(page)).toEqual([ 'p2' ]);
  });

  test('with the pivot gone, Up selects the last block and Down the first (K13)', async ({ page }) => {
    await mount(page, [
      { id: 'p1', type: 'paragraph', data: { text: 'One' } },
      { id: 'p2', type: 'paragraph', data: { text: 'Two' } },
      { id: 'p3', type: 'paragraph', data: { text: 'Three' } },
      { id: 'p4', type: 'paragraph', data: { text: 'Four' } },
    ]);
    const dropAfterEscape = async (id: string): Promise<void> => {
      await select(page, id);
      await page.keyboard.press('Escape');
      await expect.poll(() => selectedIds(page)).toEqual([]);
      // No caret move: a delete that sets one would end the selection mode.
      await page.evaluate(async (blockId) => {
        const blok = window.blokInstance;

        await blok?.blocks.delete(blok.blocks.getBlockIndex(blockId), false);
      }, id);
      await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveCount(0);
    };

    await dropAfterEscape('p2');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => selectedIds(page)).toEqual([ 'p4' ]);

    await dropAfterEscape('p3');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => selectedIds(page)).toEqual([ 'p1' ]);
  });

  test('Cmd+Enter flips both selected to-dos and keeps them selected (K9)', async ({ page }) => {
    await mount(page, [
      { id: 't1', type: 'list', data: { text: 'One', style: 'checklist', checked: false } },
      { id: 't2', type: 'list', data: { text: 'Two', style: 'checklist', checked: false } },
    ]);
    await select(page, 't1', 1);
    await expect.poll(() => selectedIds(page)).toEqual([ 't1', 't2' ]);

    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(page.locator('[data-blok-id="t1"] input[type="checkbox"]')).toBeChecked();
    await expect(page.locator('[data-blok-id="t2"] input[type="checkbox"]')).toBeChecked();
    expect(await selectedIds(page)).toEqual([ 't1', 't2' ]);
  });

  test('Cmd+Enter opens both selected closed toggles (K9)', async ({ page }) => {
    await mount(page, [
      { id: 'a', type: 'toggle', data: { text: 'A', isOpen: false } },
      { id: 'b', type: 'toggle', data: { text: 'B', isOpen: false } },
    ]);
    await select(page, 'a', 1);
    await expect.poll(() => selectedIds(page)).toEqual([ 'a', 'b' ]);

    await page.keyboard.press('ControlOrMeta+Enter');

    await expect.poll(() => openState(page, 'a')).toBe('true');
    await expect.poll(() => openState(page, 'b')).toBe('true');
  });
});
