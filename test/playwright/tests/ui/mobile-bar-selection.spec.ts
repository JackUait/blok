import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openBlok, PHONE, showKeyboard } from '../helpers/touch';

test.use(PHONE);

const LINE = '[data-blok-id="line"] [contenteditable="true"]';
const KEYBOARD = 336;
const tools = (page: Page): Locator => page.getByTestId('inline-toolbar').getByTestId('popover-container').first();
const selectWord = async (page: Page): Promise<void> => page.locator(LINE).evaluate((line) => {
  const text = line.firstChild;

  if (text === null) {
    throw new Error('no text');
  }
  window.getSelection()?.setBaseAndExtent(text, 0, text, 5);
});

const write = async (page: Page): Promise<void> => {
  await openBlok(page, [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }], 0);
  await page.locator(LINE).tap();
  await showKeyboard(page, KEYBOARD);
};

test('selected text gets its tools in the place of the bar, in one row', async ({ page }) => {
  await write(page);
  await selectWord(page);
  await expect(page.locator('[data-blok-mobile-bar]')).toBeHidden();
  await expect.poll(async () => tools(page).boundingBox()).toEqual({ x: 12, y: 844 - KEYBOARD - 12 - 44, width: 366, height: 44 });

  const cells = await tools(page).locator('[data-blok-item-name]').evaluateAll((all) => all
    .filter((one) => one.getClientRects().length > 0)
    .map((one) => {
      const { y, width, height } = one.getBoundingClientRect();

      return { name: one.getAttribute('data-blok-item-name'), y, big: width >= 44 && height >= 44 };
    }));

  expect(cells.map(({ name }) => name).slice(0, 6)).toEqual(['marker', 'bold', 'italic', 'underline', 'strikethrough', 'link']);
  expect(new Set(cells.map(({ y }) => y)).size).toBe(1);
  expect(cells.every(({ big }) => big)).toBe(true);
});

test('the row of tools has the plate of the bar it takes the place of', async ({ page }) => {
  const plate = (bar: Locator): Promise<Record<string, string>> => bar.evaluate((node) => {
    const { borderRadius, boxShadow, backgroundColor } = getComputedStyle(node);

    return { borderRadius, boxShadow, backgroundColor };
  });

  await write(page);
  const bar = await plate(page.locator('[data-blok-mobile-bar]'));

  expect(bar.borderRadius).toBe('10px');
  await selectWord(page);
  await expect(tools(page)).toBeVisible();
  await expect.poll(() => plate(tools(page))).toEqual(bar);
});

test('a tool of that row keeps the selection and shows that it is on', async ({ page }) => {
  await write(page);
  await selectWord(page);
  const bold = tools(page).locator('[data-blok-item-name="bold"]');

  await bold.tap();
  await expect.poll(() => page.locator(LINE).innerHTML()).toMatch(/^<(b|strong)>Plant<\/\1> the beans$/);
  await expect(bold).toHaveAttribute('data-blok-popover-item-active', 'true');
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Plant');
});

test('the bar comes back when the selection becomes a caret', async ({ page }) => {
  await write(page);
  await selectWord(page);
  await expect(tools(page)).toBeVisible();
  await page.evaluate(() => window.getSelection()?.collapseToEnd());
  await expect(tools(page)).toBeHidden();
  await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
});

test('a formula made of text in two blocks gives the place of the tools back to the bar', async ({ page }) => {
  await openBlok(page, ['a + b', 'c + d'].map((text, at) => ({ id: `f${at}`, type: 'paragraph', data: { text } })), 0, {}, false, true);
  await page.locator('[data-blok-id="f0"] [contenteditable="true"]').tap();
  await showKeyboard(page, KEYBOARD);
  await page.evaluate(() => {
    const [first, last] = ['f0', 'f1'].map((id) => document.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`)?.firstChild);

    if (first == null || last == null) {
      throw new Error('no text');
    }
    window.getSelection()?.setBaseAndExtent(first, 0, last, 5);
  });
  await tools(page).locator('[data-blok-item-name="more"]').tap();
  await page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"] [data-blok-item-name="equation"]').tap();

  await expect(page.locator('[data-blok-id="f0"] [data-latex]')).toHaveAttribute('data-latex', 'a + b');
  await expect(page.locator('[data-blok-id="f1"] [data-latex]')).toHaveAttribute('data-latex', 'c + d');
  await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
  await expect(tools(page)).toBeHidden();
  await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
});

test('the bar and the tools of selected text keep an edge in forced colours, which take shadows away', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await write(page);
  const edge = (part: Locator): Promise<string> => part.evaluate((node) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(node);

    return `${outlineStyle} ${outlineWidth}`;
  });

  expect(await edge(page.locator('[data-blok-mobile-bar]'))).toBe('solid 1px');
  await selectWord(page);
  await expect(tools(page)).toBeVisible();
  expect(await edge(tools(page))).toBe('solid 1px');
});
