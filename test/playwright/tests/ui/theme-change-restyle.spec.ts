// spec: after a theme change, what leaves the editor restyles only what it touches
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled, STYLE_MARK_END, STYLE_MARK_START } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
/** Styles an element that leaves the editor may cost: about 26. */
const REMOVAL_BUDGET = 60;
/** Styles the first hover may cost: the gutter and its fade, about 105. */
const GUTTER_BUDGET = 160;

/** Waits two frames, so the style recalc a change scheduled has run. */
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

// A file of its own, so a fresh page: once a page has shown an equation, Chrome restyles it whole on each of these removals.
test.describe('After a theme change', () => {
  // The arrow of a toggle is a span and the sign of a callout a button: the tags a careless sibling rule hits.
  const PAIRS = 150;

  /** Mounts the blocks and changes the theme; returns how many elements the page holds. */
  const mountDark = async (page: Page): Promise<number> => {
    const blocks: OutputBlockData[] = Array.from({ length: PAIRS }, (_, index) => [
      { id: `t${index}`, type: 'toggle', data: { text: `Toggle ${index}`, isOpen: false } },
      { id: `c${index}`, type: 'callout', data: { emoji: '💡' }, content: [`c${index}in`] },
      { id: `c${index}in`, type: 'paragraph', data: { text: 'Inside' }, parent: `c${index}` },
    ]).flat();

    await page.evaluate(async ({ holder, data }) => {
      const container = document.createElement('div');

      container.id = holder;
      document.body.appendChild(container);
      window.blokInstance = new window.Blok({ holder, data: { blocks: data } });
      await window.blokInstance.isReady;
      window.blokInstance.theme.set('dark');
    }, { holder: HOLDER_ID, data: blocks });
    await expect(page.getByTestId('toolbar')).toHaveCount(1);
    await expect(page.getByTestId('inline-toolbar')).toHaveCount(1);
    await settle(page);

    return page.evaluate(() => document.querySelectorAll('*').length);
  };

  /** Counts only the styles that taking the element out costs; the page may restyle for itself meanwhile. */
  const countRemoval = (page: Page, id: string): Promise<number> => countStyled(page, () => page.evaluate(({ elementId, start, end }) => {
    console.timeStamp(start);
    document.getElementById(elementId)?.remove();
    document.body.getBoundingClientRect();
    console.timeStamp(end);
  }, { elementId: id, start: STYLE_MARK_START, end: STYLE_MARK_END }), { marked: true });

  test('the first hover restyles the gutter, not the page', async ({ page }) => {
    const elements = await mountDark(page);

    // Taken from between two others, it restyles more than taken from the end.
    expect(await page.evaluate(() => document.querySelector('[data-blok-editor]')?.lastElementChild?.getAttribute('data-blok-testid'))).toBe('toolbar');

    const styled = await countStyled(page, async () => {
      await page.locator('[data-blok-id="t2"]').hover();
      await expect(page.locator('[data-blok-id="t2"] [data-blok-toolbar]')).not.toHaveCount(0);
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(GUTTER_BUDGET);
  });

  test('an element that leaves the middle of the editor restyles nothing else', async ({ page }) => {
    const elements = await mountDark(page);

    await page.evaluate(() => {
      const editor = document.querySelector('[data-blok-editor]');

      editor?.append(Object.assign(document.createElement('div'), { id: 'middle' }), document.createElement('div'));
    });
    await settle(page);

    const styled = await countRemoval(page, 'middle');

    expect(styled, `of ${elements}`).toBeLessThan(REMOVAL_BUDGET);
  });

  test('an element that leaves the front of the editor restyles nothing else', async ({ page }) => {
    const elements = await mountDark(page);

    await page.evaluate(() => {
      document.querySelector('[data-blok-editor]')?.prepend(Object.assign(document.createElement('div'), { id: 'front' }));
    });
    await settle(page);

    const styled = await countRemoval(page, 'front');

    expect(styled, `of ${elements}`).toBeLessThan(REMOVAL_BUDGET);
  });

  test('deleting the first block restyles its neighbors, not the page', async ({ page }) => {
    const elements = await mountDark(page);

    const styled = await countStyled(page, async () => {
      await page.evaluate(() => window.blokInstance?.blocks.delete(0));
      await expect(page.locator('[data-blok-id="t0"]')).toHaveCount(0);
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(elements / 10);
  });

  test('Enter and Backspace restyle the lines they touch, not the page', async ({ page }) => {
    const elements = await mountDark(page);

    await page.locator('[data-blok-id="c1in"] [contenteditable="true"]').click();
    await page.keyboard.press('End');
    await settle(page);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Enter');
      await settle(page);
      await page.keyboard.press('Backspace');
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(elements / 10);
  });
});
