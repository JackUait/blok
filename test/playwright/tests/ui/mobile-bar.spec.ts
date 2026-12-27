import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openBlok, PHONE, showKeyboard } from '../helpers/touch';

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
