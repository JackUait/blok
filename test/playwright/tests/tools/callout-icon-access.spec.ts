import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('the chosen icon of a callout is marked in the picker for a screen reader', async ({ page }) => {
  await openBlok(page, [
    { id: 'note', type: 'callout', data: { emoji: '🌿', textColor: null, backgroundColor: 'gray' }, content: ['words'] },
    { id: 'words', type: 'paragraph', data: { text: 'Bring a coat' }, parent: 'note' },
  ], 80);
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-native][aria-current="true"]')).toHaveAttribute('data-emoji-native', '🌿');
});

test('without an icon, Tab skips the empty button and the keyboard adds one from the block menu', async ({ page }) => {
  await openBlok(page, [
    { id: 'note', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: 'gray' }, content: ['words'] },
    { id: 'words', type: 'paragraph', data: { text: 'Bring a coat' }, parent: 'note' },
  ], 80);
  await page.evaluate(() => {
    const before = document.createElement('button');

    before.textContent = 'Before';
    document.body.prepend(before);
    before.focus();
  });
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('callout-emoji-btn')).not.toBeFocused();

  await page.getByText('Bring a coat').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('Edit icon');
  await expect(page.getByRole('menuitem', { name: 'Edit icon' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-emoji-native]').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('callout-emoji-face')).not.toHaveText('');
  await expect(page.getByTestId('callout-emoji-btn')).toHaveJSProperty('tabIndex', 0);
});
