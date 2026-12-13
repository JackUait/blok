import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Neighbour Lab 3, answer 4 (USER, 2026-12-12): undo of a change not made with
 * the keyboard (an API call) opens the collapsed toggle that holds the changed
 * block, so the user sees what the undo changed.
 */

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Fixture = OutputData['blocks'];

const P = (id: string, parent?: string): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text: `Line ${id}` },
  ...(parent === undefined ? {} : { parent }),
});

const COLLAPSED_TOGGLE: Fixture = [
  P('above'),
  { id: 't', type: 'toggle', data: { text: 'Toggle t' }, content: ['k1', 'k2'] },
  P('k1', 't'),
  P('k2', 't'),
  P('below'),
];

const TABS: Fixture = [
  P('above'),
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
  P('a1', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1'] },
  P('b1', 't2'),
];

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    localStorage.clear();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
};

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const openState = (page: Page, id: string): Promise<string | null> =>
  holder(page, id).locator('[data-blok-toggle-open]').first().getAttribute('data-blok-toggle-open');

/** Click the end of a block's own text, so the caret sits there. */
const clickEnd = async (page: Page, text: string): Promise<void> => {
  const target = page.getByText(text, { exact: true });
  const box = await target.boundingBox();

  if (box === null) {
    throw new Error(`no box for ${text}`);
  }
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2);
};

test.describe('decisions: undo shows what it changed (lab 3, answer 4)', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('undo of an API move of a hidden child out of a collapsed toggle opens the toggle', async ({ page }) => {
    await createBlok(page, COLLAPSED_TOGGLE);
    await expect(page.getByText('Line k1', { exact: true })).toBeHidden();
    await clickEnd(page, 'Line above');

    await page.evaluate(async () => {
      await window.blokInstance?.blocks.moveTo('k1', { parentId: null, position: { after: 'below' } });
    });
    await expect(page.getByText('Line k1', { exact: true })).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(() => openState(page, 't')).toBe('true');
    await expect(holder(page, 't').locator('[data-blok-id="k1"]')).toBeVisible();
  });

  test('undo of an API edit of a hidden child of a collapsed toggle opens the toggle', async ({ page }) => {
    await createBlok(page, COLLAPSED_TOGGLE);
    await clickEnd(page, 'Line above');

    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('k1', { text: 'Edited k1' });
    });
    await expect(page.getByText('Edited k1', { exact: true })).toBeHidden();
    expect(await openState(page, 't')).toBe('false');

    await page.keyboard.press('ControlOrMeta+z');

    await expect(page.getByText('Line k1', { exact: true })).toBeVisible();
    expect(await openState(page, 't')).toBe('true');
  });

  test('undo of an API edit of a line in an inactive tab switches to that tab', async ({ page }) => {
    await createBlok(page, TABS);
    await expect(page.getByText('Line b1', { exact: true })).toBeHidden();
    await clickEnd(page, 'Line above');

    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('b1', { text: 'Edited b1' });
    });
    await expect(page.getByText('Edited b1', { exact: true })).toBeHidden();

    await page.keyboard.press('ControlOrMeta+z');

    await expect(page.getByText('Line b1', { exact: true })).toBeVisible();
    await expect(page.getByText('Line a1', { exact: true })).toBeHidden();
  });

  test('with the caret in the open tab, undo of an API edit in the inactive tab still shows that tab', async ({ page }) => {
    await createBlok(page, TABS);
    await clickEnd(page, 'Line a1');

    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('b1', { text: 'Edited b1' });
    });
    await expect(page.getByText('Edited b1', { exact: true })).toBeHidden();

    await page.keyboard.press('ControlOrMeta+z');

    await expect(page.getByText('Line b1', { exact: true })).toBeVisible();
    await expect(page.getByText('Line a1', { exact: true })).toBeHidden();
  });
});
