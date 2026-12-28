import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, barTool, garden, openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const LONG = 'A line that is long enough to fill the whole width of the phone and to go on over the next one';
const blocks = [LONG, 'Short line', LONG, 'Last line'].map((text, at) => ({ id: `b${at}`, type: 'paragraph', data: { text } }));

/** Text lines, of any block, that the block buttons lie on. */
const covered = (page: Page): Promise<string[]> => page.evaluate(() => {
  const buttons = [...document.querySelectorAll('[data-blok-testid="plus-button"], [data-blok-testid="settings-toggler"]')].map((one) => one.getBoundingClientRect());

  return [...document.querySelectorAll('[data-blok-testid="block-wrapper"] [contenteditable="true"]')].flatMap((text) => {
    const range = document.createRange();

    range.selectNodeContents(text);

    return [...range.getClientRects()]
      .filter((line) => buttons.some((box) => box.width > 0 && line.left < box.right - 1 && line.right > box.left + 1 && line.top + 4 < box.bottom && line.bottom - 4 > box.top))
      .map(() => text.textContent?.slice(0, 12) ?? '');
  });
});

test.describe('by touch', () => {
  test.use(PHONE);

  test('a tap in text shows no buttons beside the line, the bar has them', async ({ page }) => {
    await openBlok(page, blocks, 80);
    await page.locator('[data-blok-id="b1"] [contenteditable="true"]').tap();
    await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
    await expect(page.getByTestId('settings-toggler')).toBeHidden();
    await expect(page.getByTestId('plus-button')).toBeHidden();
  });

  const inside = (id: string, parent: string): OutputData['blocks'][number] => ({ id, type: 'paragraph', data: { text: `Text of ${id}` }, parent });
  /** Every block that holds blocks, with where a finger meets it. Columns leave a finger no room, so the menu of a block in them leads to theirs. */
  const HOLDERS: Array<{ name: string; blocks: OutputData['blocks']; way: 'bar' | 'handle' | 'row'; spot: (page: Page) => Locator; at?: 'end' }> = [
    { name: 'table', way: 'handle', spot: (page) => page.locator('[data-blok-table-cell]').last(), blocks: [
      { id: 'box', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat']] } },
    ] },
    { name: 'callout', way: 'handle', at: 'end', spot: (page) => page.locator('[data-blok-id="box"]'), blocks: [
      { id: 'box', type: 'callout', data: { emoji: '💡' }, content: ['one'] }, inside('one', 'box'),
    ] },
    { name: 'tabs', way: 'handle', spot: (page) => page.getByRole('tab', { name: 'Beta' }), blocks: [
      { id: 'box', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'box', content: ['one'] }, inside('one', 't1'),
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'box', content: ['two'] }, inside('two', 't2'),
    ] },
    { name: 'toggle', way: 'bar', spot: (page) => page.getByText('Packing list', { exact: true }), blocks: [
      { id: 'box', type: 'toggle', data: { text: 'Packing list', isOpen: true }, content: ['one'] }, inside('one', 'box'),
    ] },
    { name: 'toggle heading', way: 'bar', spot: (page) => page.getByText('Packing list', { exact: true }), blocks: [
      { id: 'box', type: 'header', data: { text: 'Packing list', level: 2, isToggleable: true, isOpen: true }, content: ['one'] }, inside('one', 'box'),
    ] },
    { name: 'column list', way: 'row', spot: (page) => page.getByText('Text of two', { exact: true }), blocks: [
      { id: 'box', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'box', content: ['one'] }, inside('one', 'c1'),
      { id: 'c2', type: 'column', data: {}, parent: 'box', content: ['two'] }, inside('two', 'c2'),
    ] },
    { name: 'database', way: 'bar', spot: (page) => page.locator('[data-blok-database-title]').first(), blocks: garden('table') },
  ];

  for (const { name, blocks: held, way, spot, at } of HOLDERS) {
    test(`a ${name} has a way to its own menu`, async ({ page }) => {
      await openBlok(page, [...held, ...blocks], 80);
      const target = spot(page);
      const box = await target.boundingBox();

      await target.tap({ position: at === 'end' ? { x: (box?.width ?? 0) - 6, y: 12 } : undefined });
      await (way === 'handle' ? page.getByTestId('settings-toggler') : barTool(page, 'More options')).tap();
      if (way === 'row') {
        await page.getByRole('menuitem', { name: 'Columns', exact: true }).tap();
      }
      // A sheet that is left still slides out.
      await expect(page.locator('[data-blok-testid="block-tunes-popover"][data-blok-popover-opened="true"]')).toHaveCount(1);
      await expect(page.locator('[data-blok-testid="block-wrapper"][data-blok-selected="true"]').first()).toHaveAttribute('data-blok-id', held[0].id ?? '');
    });
  }

  test('a block may still be added under one that has no text', async ({ page }) => {
    await openBlok(page, [{ id: 'rule', type: 'divider', data: {} }, ...blocks]);
    await page.locator('[data-blok-id="rule"]').tap();
    await page.getByRole('menuitem', { name: 'Insert below' }).tap();
    await page.getByRole('option', { name: 'Quote', exact: true }).tap();
    await expect.poll(async () => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ type }) => type)))
      .toEqual(['divider', 'quote', 'paragraph', 'paragraph', 'paragraph', 'paragraph']);
  });
});

test.describe('on a tablet by touch', () => {
  test.use({ ...PHONE, viewport: { width: 820, height: 1180 } });

  test('a tap in text shows both buttons beside the line, and no bar', async ({ page }) => {
    await openBlok(page, blocks, 80);
    await page.locator('[data-blok-id="b1"] [contenteditable="true"]').tap();
    await expect(page.getByTestId('settings-toggler')).toBeVisible();
    await expect(page.getByTestId('plus-button')).toBeVisible();
    await expect(page.locator('[data-blok-mobile-bar]')).toHaveCount(0);
    await page.getByTestId('settings-toggler').tap();
    await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
  });
});

test.describe('in a narrow window with a mouse', () => {
  test.use({ viewport: PHONE.viewport });

  for (const [where, side] of [['no margin', 16], ['a margin beside the text', 80]] as const) {
    for (const id of ['b1', 'b2']) {
      test(`with ${where} the buttons of ${id} cover no text and stay in the window`, async ({ page }) => {
        await openBlok(page, blocks, side);
        await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).click();
        const handle = page.getByTestId('settings-toggler');

        await expect(handle).toBeVisible();
        await expect.poll(() => covered(page)).toEqual([]);
        const box = await page.getByTestId('plus-button').boundingBox();
        const end = await handle.boundingBox();

        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((end?.x ?? 999) + (end?.width ?? 0)).toBeLessThanOrEqual(390);

        await handle.click();
        await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
      });
    }
  }
});
