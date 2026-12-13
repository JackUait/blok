import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { MODIFIER_KEY } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Neighbour Lab 3, answer 5 (USER, 2026-12-12): deleting a toggle heading
 * deletes everything inside it, like a toggle. A plain heading still lifts
 * its children. One undo brings it all back.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

/** Saved blocks as `id:parent`. */
const saved = async (page: Page): Promise<string[]> =>
  await page.evaluate(async () => ((await window.blokInstance?.save())?.blocks ?? [])
    .map(block => `${String(block.id)}:${(block as { parent?: string }).parent ?? 'root'}`));

const HEADING = (id: string, toggle: boolean, content: string[]): OutputBlockData => ({
  id,
  type: 'header',
  data: { text: `Heading ${id}`, level: 2, ...(toggle ? { isToggleable: true } : {}) },
  content,
});

const doc = (toggle: boolean): OutputBlockData[] => [
  P('a', 'above'),
  HEADING('h', toggle, ['k1', 'k2']),
  P('k1', 'kid one', 'h'),
  P('k2', 'kid two', 'h'),
  P('x', 'below'),
];

/** Deletes the heading from its ⋮⋮ menu. Hovers its own text: the holder's centre can sit over a child. */
const menuDeleteHeading = async (page: Page): Promise<void> => {
  const title = page.getByText('Heading h');

  await title.click();
  await title.hover();
  await expect(page.getByTestId('toolbar').locator('xpath=..')).toHaveAttribute('data-blok-id', 'h');
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
};

test.describe('decision lab 3: block menu Delete on a heading', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('a collapsed toggle heading goes with its hidden children, and undo brings them back', async ({ page }) => {
    await createBlok(page, doc(true));
    const before = await saved(page);

    await menuDeleteHeading(page);

    await expect.poll(() => saved(page)).toEqual(['a:root', 'x:root']);
    await expect(page.getByText('kid one')).toHaveCount(0);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('Heading h')).toBeVisible();
  });

  test('an open toggle heading goes with its children, and undo brings them back', async ({ page }) => {
    await createBlok(page, doc(true));
    await page.locator('[data-blok-id="h"]').getByRole('button', { name: 'Expand', exact: true }).click();
    await expect(page.getByText('kid one')).toBeVisible();
    const before = await saved(page);

    await menuDeleteHeading(page);

    await expect.poll(() => saved(page)).toEqual(['a:root', 'x:root']);
    await expect(page.getByText('kid one')).toHaveCount(0);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('kid one')).toBeVisible();
  });

  test('a plain heading still lifts its children to its place', async ({ page }) => {
    await createBlok(page, doc(false));

    await menuDeleteHeading(page);

    await expect.poll(() => saved(page)).toEqual(['a:root', 'k1:root', 'k2:root', 'x:root']);
    await expect(page.getByText('kid one')).toBeVisible();
  });

  // USER, 2026-12-14: in a column a plain heading takes its children.
  const columnDoc = (withLineAbove: boolean): OutputBlockData[] => [
    { id: 'row', type: 'column_list', data: {}, content: ['c1', 'c2'] },
    { id: 'c1', type: 'column', data: {}, parent: 'row', content: withLineAbove ? ['a', 'h'] : ['h'] },
    ...(withLineAbove ? [P('a', 'above', 'c1')] : []),
    { ...HEADING('h', false, ['k1', 'k2']), parent: 'c1' },
    P('k1', 'kid one', 'h'),
    P('k2', 'kid two', 'h'),
    { id: 'c2', type: 'column', data: {}, parent: 'row', content: ['r'] },
    P('r', 'right', 'c2'),
    P('x', 'below'),
  ];

  test('a plain heading in a column goes with its children, and undo brings them back', async ({ page }) => {
    await createBlok(page, columnDoc(true));
    const before = await saved(page);

    await menuDeleteHeading(page);

    await expect.poll(() => saved(page)).toEqual(['row:root', 'c1:row', 'a:c1', 'c2:row', 'r:c2', 'x:root']);
    await expect(page.getByText('kid one')).toHaveCount(0);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('kid one')).toBeVisible();
  });

  test('a plain heading alone in a column takes the column with it, and undo brings it back', async ({ page }) => {
    await createBlok(page, columnDoc(false));
    const before = await saved(page);

    await menuDeleteHeading(page);

    await expect.poll(() => saved(page)).toEqual(['r:root', 'x:root']);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('kid one')).toBeVisible();
  });
});
