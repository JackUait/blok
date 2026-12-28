import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { Finger, PHONE, holdForMenu, middleOf, openBlok } from '../helpers/touch';

test.use(PHONE);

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

/** Whether the + or the ⋮⋮ shows anywhere. */
const gutterShown = (page: Page): Promise<boolean> => page.evaluate(() => [...document.querySelectorAll('[data-blok-testid="plus-button"], [data-blok-testid="settings-toggler"]')]
  .some((button) => button.getBoundingClientRect().width > 0 && button.checkVisibility({ opacityProperty: true, visibilityProperty: true })));

// USER 2026-12-28, as Notion (r11-audit-blocks block-drag-touch): a phone shows no + and ⋮⋮ beside its blocks.
test('a tap on a block shows no + and ⋮⋮', async ({ page }) => {
  await openBlok(page, blocks, 80);
  await page.locator('[data-blok-id="b1"] [contenteditable="true"]').tap();
  // The toolbar opens on the tap: it must be in the page and still not show.
  await expect(page.getByTestId('toolbar')).toHaveAttribute('data-blok-opened', 'true');

  expect(await gutterShown(page)).toBe(false);
});

test('a long press drags the block, and no + and ⋮⋮ show during or after it', async ({ page }) => {
  await openBlok(page, blocks, 16);
  const target = await page.locator('[data-blok-id="b3"]').boundingBox();
  const finger = await Finger.down(page, middleOf(await page.locator('[data-blok-id="b1"] [contenteditable="true"]').boundingBox()));

  await finger.hold();
  await finger.move({ x: 100, y: (target?.y ?? 0) + (target?.height ?? 0) * 0.85 });
  expect(await gutterShown(page)).toBe(false);
  await finger.up();

  await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map((block) => block.id))).toEqual(['b0', 'b2', 'b3', 'b1']);
  // A drop opens the toolbar beside the block under the finger.
  await expect(page.getByTestId('toolbar')).toHaveAttribute('data-blok-opened', 'true');
  expect(await gutterShown(page)).toBe(false);
});

test('a finger held still on a block opens its menu, which acts on that block', async ({ page }) => {
  await openBlok(page, blocks, 16);
  await holdForMenu(page, page.locator('[data-blok-id="b1"] [contenteditable="true"]'));

  await expect(page.getByTestId('block-tunes-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
  await page.getByRole('menuitem', { name: /Delete/ }).tap();
  await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map((block) => block.id))).toEqual(['b0', 'b2', 'b3']);
});

// The hold picks the block the way a tap or hover does: a callout's text line is the callout, a cell is its table.
const holds: [name: string, data: OutputData['blocks'], pressed: string, left: string[]][] = [
  ['the text line of a callout opens the callout menu', [
    { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['co-p'] },
    { id: 'co-p', type: 'paragraph', parent: 'co', data: { text: 'Callout row' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ], '[data-blok-id="co-p"] [contenteditable="true"]', ['after']],
  ['a table cell opens the table menu', [
    { id: 'table', type: 'table', data: { withHeadings: false, content: [['a1', 'b1'], ['a2', 'b2']] } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ], '[data-blok-table-cell] [contenteditable="true"] >> nth=0', ['after']],
];

for (const [name, data, pressed, left] of holds) {
  test(`a finger held still on ${name}`, async ({ page }) => {
    await openBlok(page, data, 16);
    await holdForMenu(page, page.locator(pressed));

    await expect(page.getByTestId('block-tunes-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
    await page.getByRole('menuitem', { name: /Delete/ }).tap();
    await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map((block) => block.id))).toEqual(left);
  });
}

test.describe('a narrow window with a mouse', () => {
  test.use({ hasTouch: false, isMobile: false });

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

  test('the first quick click of a mouse on the arrow of a toggle opens it: the buttons that come do not lie over it', async ({ page }) => {
    await openBlok(page, [
      { id: 't0', type: 'toggle', data: { text: 'Fold' }, content: ['c0'] },
      { id: 'c0', type: 'paragraph', parent: 't0', data: { text: 'Inside' } },
    ], 16);
    const arrow = page.locator('[data-blok-toggle-arrow]');
    const was = await arrow.getAttribute('aria-expanded');

    // The browser asks for the place of the press and of the release with no frame between them.
    await arrow.click();
    await expect(page.getByTestId('settings-toggler')).toBeVisible();
    await expect(arrow).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
  });

  /** Controls of a block that the block buttons lie on, at their middle. */
  const blocked = (page: Page, id: string): Promise<string[]> => page.evaluate((block) => {
    const controls = [...document.querySelectorAll<HTMLElement>(`[data-blok-id="${block}"] [data-blok-element-content] :is(a, button, input, textarea, select, [role="button"])`)];

    return controls.filter((control) => {
      const box = control.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

      return control.checkVisibility() && box.width > 0 && top?.closest('[data-blok-testid="toolbar"]') != null;
    }).map((control) => control.getAttribute('data-role') ?? control.getAttribute('aria-label') ?? control.outerHTML.slice(0, 80));
  }, id);

  /** Holds the mouse down near the start of a block: the buttons come before the release. */
  const pressStart = async (page: Page, id: string): Promise<void> => {
    const block = page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`);

    await block.scrollIntoViewIfNeeded();
    const box = await block.boundingBox();

    await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + (box?.height ?? 0) / 2);
    await page.mouse.down();
    await expect(page.locator(`[data-blok-id="${id}"]`).getByTestId('settings-toggler')).toBeVisible();
  };

  for (const [name, type, data] of [
    ['an empty embed', 'embed', {}],
    ['an empty bookmark', 'bookmark', {}],
    ['an empty file', 'file', {}],
    ['an empty image', 'image', {}],
    ['an empty video', 'video', {}],
    ['an empty audio', 'audio', {}],
    ['a code block', 'code', { code: 'const bread = 1' }],
    ['a toggle', 'toggle', { text: 'Fold' }],
    ['a loaded image', 'image', { url: 'http://localhost:4444/test/playwright/fixtures/image/shot.png', naturalWidth: 800, naturalHeight: 600 }],
  ] as const) {
    test(`the block buttons lie on no control of ${name}`, async ({ page }) => {
      await openBlok(page, ['one', 'two'].map((id) => ({ id, type, data })));

      await pressStart(page, 'two');
      expect(await blocked(page, 'two')).toEqual([]);
    });
  }

  test('the controls of the block above can be reached from an embed', async ({ page }) => {
    await openBlok(page, ['one', 'two'].map((id) => ({ id, type: 'embed', data: {} })));
    await pressStart(page, 'two');
    expect(await blocked(page, 'one')).toEqual([]);
  });
});
