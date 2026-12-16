import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const createBlok = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]'), (node) => node.getAttribute('data-blok-id') ?? ''));

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('selection click bugs', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('Shift+click after ⋮⋮ and Escape selects from the ⋮⋮ block to the clicked one', async ({ page }) => {
    await createBlok(page, [
      { id: 'h1', type: 'header', data: { text: 'Heading one', level: 1 } },
      { id: 'h2', type: 'header', data: { text: 'Heading two', level: 2 } },
      { id: 'h3', type: 'header', data: { text: 'Heading three', level: 3 } },
      { id: 'p', type: 'paragraph', data: { text: 'After' } },
    ]);

    await holder(page, 'h1').getByText('Heading one').hover();
    await page.getByTestId('settings-toggler').click();
    await expect(page.locator('[data-blok-testid="block-tunes-popover"]')).toHaveAttribute('data-blok-popover-opened', 'true');
    await page.keyboard.press('Escape');
    await expect.poll(() => selectedIds(page)).toEqual(['h1']);

    await holder(page, 'h3').getByText('Heading three').click({ modifiers: ['Shift'] });

    await expect.poll(() => selectedIds(page)).toEqual(['h1', 'h2', 'h3']);
  });

  test('Shift+click in another block selects from the caret block', async ({ page }) => {
    await createBlok(page, [
      { id: 'a', type: 'paragraph', data: { text: 'Alpha line' } },
      { id: 'b', type: 'paragraph', data: { text: 'Beta line' } },
      { id: 'c', type: 'paragraph', data: { text: 'Gamma line' } },
    ]);

    await holder(page, 'a').getByText('Alpha line').click();
    await holder(page, 'c').getByText('Gamma line').click({ modifiers: ['Shift'] });

    await expect.poll(() => selectedIds(page)).toEqual(['a', 'b', 'c']);
  });

  test('Cmd+Shift+click adds and removes one block; Cmd+click alone places a caret', async ({ page }) => {
    await createBlok(page, [
      { id: 'a', type: 'paragraph', data: { text: 'Alpha line' } },
      { id: 'b', type: 'paragraph', data: { text: 'Beta line' } },
      { id: 'c', type: 'paragraph', data: { text: 'Gamma line' } },
      { id: 'd', type: 'paragraph', data: { text: 'Delta line' } },
    ]);

    await holder(page, 'a').getByText('Alpha line').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => selectedIds(page)).toEqual(['a']);
    await holder(page, 'c').getByText('Gamma line').click({ modifiers: ['ControlOrMeta', 'Shift'] });
    await expect.poll(() => selectedIds(page)).toEqual(['a', 'c']);

    await holder(page, 'c').getByText('Gamma line').click({ modifiers: ['ControlOrMeta', 'Shift'] });
    await expect.poll(() => selectedIds(page)).toEqual(['a']);

    await holder(page, 'd').getByText('Delta line').click({ modifiers: ['ControlOrMeta'] });
    await expect.poll(() => selectedIds(page)).toEqual([]);
    expect(await page.evaluate(() => document.activeElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id'))).toBe('d');
  });

  test('Shift+click on a picture selects the range and opens no preview', async ({ page }) => {
    await createBlok(page, [
      { id: 'p', type: 'paragraph', data: { text: 'Before' } },
      { id: 'im', type: 'image', data: { url: IMAGE_URL, alt: 'pic' } },
    ]);

    const picture = holder(page, 'im').getByAltText('pic');

    await expect(picture).toBeVisible();
    await holder(page, 'p').getByText('Before').click();
    await picture.click({ modifiers: ['Shift'] });

    await expect.poll(() => selectedIds(page)).toEqual(['p', 'im']);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a click in the tabs block top padding never puts a caret in a hidden tab', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: ['p1'] },
      { id: 'p1', type: 'paragraph', data: { text: 'Alpha body' }, parent: 't1' },
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: ['p2'] },
      { id: 'p2', type: 'paragraph', data: { text: 'Beta body' }, parent: 't2' },
    ]);

    const box = await holder(page, 'tabs1').boundingBox();

    if (box === null) {
      throw new Error('tabs block has no box');
    }
    await page.mouse.click(box.x + box.width - 4, box.y + 2);

    const caretInHidden = await page.evaluate(() => {
      const node = window.getSelection()?.focusNode ?? null;
      const element = node instanceof Element ? node : node?.parentElement ?? null;

      return element !== null && element.closest('[data-blok-id="p2"]') !== null;
    });

    expect(caretInHidden).toBe(false);
  });

  test('the table add-row strip leaves the next block top padding to that block', async ({ page }) => {
    await createBlok(page, [
      { id: 'tb', type: 'table', data: { withHeadings: false, content: [['a', 'b'], ['c', 'd']] } },
      { id: 'p', type: 'paragraph', data: { text: 'Under the table' } },
    ]);

    const tableBox = await holder(page, 'tb').boundingBox();
    const nextBox = await holder(page, 'p').boundingBox();

    if (tableBox === null || nextBox === null) {
      throw new Error('blocks have no box');
    }
    const x = tableBox.x + tableBox.width / 2;
    const y = nextBox.y + 2;

    // The strip shows when the pointer nears the grid's bottom edge.
    await page.mouse.move(x, tableBox.y + tableBox.height - 2);
    await page.mouse.move(x, y);

    const hitsStrip = await page.evaluate(({ px, py }) =>
      document.elementFromPoint(px, py)?.closest('[data-blok-table-add-row]') !== null, { px: x, py: y });

    expect(hitsStrip).toBe(false);
  });
});
