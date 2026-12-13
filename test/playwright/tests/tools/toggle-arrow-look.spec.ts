import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const DATA: OutputData = {
  blocks: [
    { id: 'full', type: 'toggle', data: { text: 'Three blocks inside' }, content: ['full-child'] },
    { id: 'full-child', type: 'paragraph', data: { text: 'A child' }, parent: 'full' },
    { id: 'empty', type: 'toggle', data: { text: 'Nothing inside' } },
    { id: 'full-heading', type: 'header', data: { text: 'Heading with content', level: 2, isToggleable: true }, content: ['heading-child'] },
    { id: 'heading-child', type: 'paragraph', data: { text: 'A child' }, parent: 'full-heading' },
    { id: 'empty-heading', type: 'header', data: { text: 'Empty heading', level: 2, isToggleable: true } },
  ],
};

const createBlok = async (page: Page, readOnly: boolean): Promise<void> => {
  await page.evaluate(async ({ holder, data, readOnlyMode }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data, readOnly: readOnlyMode });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: DATA, readOnlyMode: readOnly });
};

const block = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`);
const arrow = (page: Page, id: string) => block(page, id).locator('[data-blok-toggle-arrow]').first();

const paint = async (page: Page, id: string): Promise<{ fill: string; stroke: string; ink: string }> =>
  arrow(page, id).evaluate((pill) => {
    const path = pill.querySelector('path');

    if (path === null) {
      throw new Error('The arrow has no drawing');
    }

    const style = getComputedStyle(path);

    return { fill: style.fill, stroke: style.stroke, ink: getComputedStyle(document.body).color };
  });

test.describe('Toggle arrow look', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const [name, full, empty] of [
    ['toggle', 'full', 'empty'],
    ['toggle heading', 'full-heading', 'empty-heading'],
  ] as const) {
    test(`${name}: a filled triangle with content, a hollow one when empty, the same ink`, async ({ page }) => {
      await createBlok(page, false);
      await expect(block(page, full).locator('[data-blok-toggle-empty="false"]').first()).toBeAttached();

      const withContent = await paint(page, full);
      const withNothing = await paint(page, empty);

      expect(withContent.fill).toBe(withContent.stroke);
      expect(withNothing.fill).toBe('none');
      expect(withNothing.stroke).toBe(withContent.stroke);
      expect(withContent.stroke).toBe(withContent.ink);
    });
  }

  test('read-only: a click on the title opens and closes the toggle', async ({ page }) => {
    await createBlok(page, true);

    const title = block(page, 'full').locator('[data-blok-toggle-content]').first();
    const child = block(page, 'full-child');

    await expect(child).toBeHidden();
    await title.click();
    await expect(child).toBeVisible();
    await expect(arrow(page, 'full')).toHaveAttribute('aria-expanded', 'true');
    await title.click();
    await expect(child).toBeHidden();
    await expect(title).toHaveCSS('cursor', 'pointer');
  });

  test('read-only: a click on a toggle heading title opens and closes it', async ({ page }) => {
    await createBlok(page, true);

    const title = block(page, 'full-heading').getByRole('heading', { name: 'Heading with content' });
    const child = block(page, 'heading-child');

    await expect(child).toBeHidden();
    await title.click();
    await expect(child).toBeVisible();
    await title.click();
    await expect(child).toBeHidden();
    await expect(title).toHaveCSS('cursor', 'pointer');
  });

  test('editable: a click on the title does not open the toggle', async ({ page }) => {
    await createBlok(page, false);

    await block(page, 'full').locator('[data-blok-toggle-content]').first().click();

    await expect(arrow(page, 'full')).toHaveAttribute('aria-expanded', 'false');
    await expect(block(page, 'full-child')).toBeHidden();
  });
});
