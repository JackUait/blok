import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { countStyled } from '../helpers/style-trace';
import { garden, openBlok, paragraphs, PHONE, showKeyboard } from '../helpers/touch';

test.use(PHONE);

const LINE = '[data-blok-id="line"] [contenteditable="true"]';
const KEYBOARD = 336;
const bar = (page: Page): Locator => page.locator('[data-blok-mobile-bar]');

const write = async (page: Page): Promise<void> => {
  await openBlok(page, [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }], 0);
  await page.locator(LINE).tap();
  await showKeyboard(page, KEYBOARD);
};

test('the bar of tools stands above the keyboard while the caret is in the text', async ({ page }) => {
  await write(page);
  await expect(bar(page)).toBeVisible();
  await expect.poll(async () => bar(page).boundingBox()).toEqual({ x: 12, y: 844 - KEYBOARD - 12 - 44, width: 366, height: 44 });
});

test('a tool of the bar keeps the caret in the text, and undo takes back what was typed', async ({ page }) => {
  await write(page);
  await page.keyboard.type('Now ');
  await expect(page.locator(LINE)).toContainText('Now');
  await bar(page).getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(page.locator(LINE)).toHaveText('Plant the beans');
  await expect(page.locator(LINE)).toBeFocused();
});

test('there is no bar before a tap in the text', async ({ page }) => {
  await openBlok(page, [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }], 0);
  await expect(page.locator(LINE)).toBeVisible();
  await expect(bar(page)).toBeHidden();
});

const sheet = (page: Page): Locator => page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').getByTestId('popover-container').first();
const press = async (page: Page, name: string): Promise<void> => bar(page).getByRole('button', { name, exact: true }).tap({ timeout: 3000 });

test('the plus of the bar opens the blocks, and a pick lands under the line', async ({ page }) => {
  await write(page);
  await press(page, 'Insert block');
  await expect(sheet(page)).toBeVisible();
  await sheet(page).locator('[data-blok-item-name="quote"]').tap();
  await expect(page.locator('[data-blok-testid="block-wrapper"]')).toHaveCount(2);
  await expect(page.locator('[data-blok-testid="block-wrapper"]').nth(1)).toHaveAttribute('data-blok-component', 'quote');
});

test('more opens the menu of the block that has the caret', async ({ page }) => {
  await write(page);
  await press(page, 'More options');
  await expect(sheet(page).getByRole('menuitem', { name: 'Turn into', exact: true })).toBeVisible();
});

test('delete takes the block away, and undo brings it back', async ({ page }) => {
  await openBlok(page, [
    { id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } },
    { id: 'next', type: 'paragraph', data: { text: 'Water them' } },
  ], 0);
  await page.locator('[data-blok-id="next"] [contenteditable="true"]').tap();
  await press(page, 'Delete');
  await expect(page.locator('[data-blok-id="next"]')).toHaveCount(0);
  await expect(page.locator(LINE)).toBeFocused();
  await press(page, 'Undo');
  await expect(page.locator('[data-blok-id="next"]')).toHaveText('Water them');
});

const tool = (page: Page, name: string): Locator => bar(page).getByRole('button', { name, exact: true });
const isOff = async (page: Page, names: string[]): Promise<Array<string | null>> => Promise.all(names.map(async (name) => tool(page, name).getAttribute('aria-disabled', { timeout: 3000 })));
const order = async (page: Page): Promise<string[]> => page.locator('[data-blok-testid="block-wrapper"]').evaluateAll((all) => all.map((one) => one.textContent?.trim() ?? ''));

const threeLines = async (page: Page, type: 'paragraph' | 'list'): Promise<void> => {
  await openBlok(page, ['Beans', 'Peas', 'Kale'].map((text, at) => ({ id: `l${at}`, type, data: type === 'list' ? { text, style: 'unordered' } : { text } })), 0);
};
const caretIn = async (page: Page, id: string): Promise<void> => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().tap();

test('redo brings back what undo took, and each is off when it has nothing to do', async ({ page }) => {
  await write(page);
  expect(await isOff(page, ['Undo', 'Redo'])).toEqual(['true', 'true']);
  await page.keyboard.type('Now ');
  await expect(tool(page, 'Undo')).toHaveAttribute('aria-disabled', 'false');
  await press(page, 'Undo');
  await expect(page.locator(LINE)).toHaveText('Plant the beans');
  await expect(tool(page, 'Redo')).toHaveAttribute('aria-disabled', 'false');
  await press(page, 'Redo');
  await expect(page.locator(LINE)).toContainText('Now');
  await expect(page.locator(LINE)).toBeFocused();
});

test('the arrows move the block, and stop at both ends', async ({ page }) => {
  await threeLines(page, 'paragraph');
  await caretIn(page, 'l1');
  expect(await isOff(page, ['Move up', 'Move down'])).toEqual(['false', 'false']);
  await press(page, 'Move up');
  await expect.poll(() => order(page)).toEqual(['Peas', 'Beans', 'Kale']);
  await expect(tool(page, 'Move up')).toHaveAttribute('aria-disabled', 'true');
  await press(page, 'Move down');
  await expect.poll(() => order(page)).toEqual(['Beans', 'Peas', 'Kale']);
  await expect(page.locator('[data-blok-id="l1"] [contenteditable="true"]')).toBeFocused();
});

for (const type of ['paragraph', 'list'] as const) {
  test(`indent and outdent do what Tab does in a ${type}`, async ({ page }) => {
    await threeLines(page, type);
    const parentOf = async (id: string): Promise<string | undefined> => page.evaluate(async (wanted) => {
      const saved = await window.blokInstance?.save();

      return saved?.blocks.find((block) => block.id === wanted)?.parent;
    }, id);

    await caretIn(page, 'l0');
    expect(await isOff(page, ['Indent', 'Outdent'])).toEqual(['true', 'true']);
    await caretIn(page, 'l1');
    await expect(tool(page, 'Indent')).toHaveAttribute('aria-disabled', 'false');
    await press(page, 'Indent');
    await expect.poll(() => parentOf('l1')).toBe('l0');
    await expect(tool(page, 'Outdent')).toHaveAttribute('aria-disabled', 'false');
    await press(page, 'Outdent');
    await expect.poll(() => parentOf('l1')).toBeUndefined();
    await expect(page.locator('[data-blok-id="l1"] [contenteditable="true"]')).toBeFocused();
  });
}

test('the tools stand in one order, and the bar scrolls sideways while hide keyboard stays', async ({ page }) => {
  await write(page);
  expect(await bar(page).getByRole('button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).toEqual([
    'Insert block', 'Text style', 'Image', 'Turn into', 'Undo', 'Redo', 'Mention', 'Delete', 'Indent', 'Outdent', 'Move up', 'Move down', 'More options', 'Hide keyboard',
  ]);
  await expect(tool(page, 'Hide keyboard')).toBeInViewport({ ratio: 1 });
  await expect(tool(page, 'More options')).not.toBeInViewport();
  await tool(page, 'More options').scrollIntoViewIfNeeded();
  await expect(tool(page, 'More options')).toBeInViewport({ ratio: 1 });
  await expect(tool(page, 'Hide keyboard')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('image puts a picture block under the line', async ({ page }) => {
  await write(page);
  await press(page, 'Image');
  await expect(page.locator('[data-blok-testid="block-wrapper"]')).toHaveCount(2);
  await expect(page.locator('[data-blok-testid="block-wrapper"]').nth(1)).toHaveAttribute('data-blok-component', 'image');
  await expect(page.locator(LINE)).toHaveText('Plant the beans');
});

test('turn into opens the kinds of block at once', async ({ page }) => {
  await write(page);
  await press(page, 'Turn into');
  await sheet(page).locator('[data-blok-item-name="quote"]').tap();
  await expect(page.locator('[data-blok-testid="block-wrapper"]')).toHaveAttribute('data-blok-component', 'quote');
});

test('mention writes the sign at the caret and opens its list', async ({ page }) => {
  await write(page);
  await page.keyboard.press('End');
  await press(page, 'Mention');
  await expect(page.locator(LINE)).toHaveText('Plant the beans @');
  await expect(page.getByRole('listbox')).toBeVisible();
});

test('hide keyboard takes the caret out of the text, and the bar goes with it', async ({ page }) => {
  await write(page);
  await press(page, 'Hide keyboard');
  await expect(page.locator(LINE)).not.toBeFocused();
  await expect(bar(page)).toBeHidden();
});

test('the bar is not seen under a sheet, and comes back after it', async ({ page }) => {
  await write(page);
  await press(page, 'Insert block');
  await expect(sheet(page)).toBeVisible();
  await expect(bar(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  await expect(bar(page)).toBeVisible();
});

test('the line with the caret scrolls above the bar', async ({ page }) => {
  await openBlok(page, Array.from({ length: 30 }, (_, at) => ({ id: `l${at}`, type: 'paragraph', data: { text: `Row ${at}` } })), 0);
  const line = page.locator('[data-blok-id="l18"] [contenteditable="true"]');

  await line.tap();
  await showKeyboard(page, KEYBOARD);
  await expect.poll(async () => {
    const [text, tools] = [await line.boundingBox(), await bar(page).boundingBox()];

    return text !== null && tools !== null && text.y >= 0 && text.y + text.height <= tools.y;
  }).toBe(true);
});

test('text style shows the formats for what is typed next, and back shows the tools again', async ({ page }) => {
  await write(page);
  await page.keyboard.press('End');
  await press(page, 'Text style');
  await expect(tool(page, 'Undo')).toHaveCount(0);
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'false');
  await press(page, 'Bold');
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type(' now');
  await press(page, 'Bold');
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.type(' or later');
  // The invisible character holds the place of a format until something is typed.
  await expect.poll(() => page.locator(LINE).evaluate((line) => line.innerHTML.replace(/\u200B/g, '').replace(/&nbsp;/g, ' ')))
    .toMatch(/^Plant the beans<(b|strong)> now<\/\1> or later$/);
  await press(page, 'Back');
  await expect(tool(page, 'Undo')).toBeVisible();
  await expect(page.locator(LINE)).toBeFocused();
});

test('text style is off in code, which has no formats', async ({ page }) => {
  await openBlok(page, [{ id: 'line', type: 'code', data: { code: 'let a = 1', language: 'plain text' } }], 0);
  await page.locator('[data-blok-id="line"] code[contenteditable]').tap();
  await expect(tool(page, 'Text style')).toHaveAttribute('aria-disabled', 'true');
});

test('delete asks before it takes a database away', async ({ page }) => {
  await openBlok(page, garden('table'), 0);
  await page.locator('[data-blok-database-title][contenteditable]').first().tap();
  await tool(page, 'Delete').tap();
  await page.getByRole('button', { name: 'Cancel', exact: true }).tap();
  await expect(page.locator('[data-blok-component="database"]')).toHaveCount(1);
});

test('a caret that moves restyles the bar and not the page', async ({ page }) => {
  await openBlok(page, paragraphs(300), 0);
  await caretIn(page, 'line-1');
  await expect(bar(page)).toBeVisible();
  const size = await bar(page).evaluate((node) => node.querySelectorAll('*').length + 1);
  const moveCaret = async (): Promise<void> => {
    await page.keyboard.press('ArrowRight');
    await page.evaluate(() => new Promise<void>((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    }));
  };

  // The first press also restyles what opening the page left over.
  await moveCaret();
  const styled = await countStyled(page, moveCaret);

  expect(styled).toBeLessThanOrEqual(size);
});
