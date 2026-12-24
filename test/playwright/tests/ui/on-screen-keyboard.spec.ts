import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok, typeOnScreen } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const sheet = (page: Parameters<typeof openBlok>[0]): Locator => page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]');

test('"/" from an on-screen keyboard opens the menu, and a pick replaces the line', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await typeOnScreen(page, '/');

  await expect(sheet(page)).toHaveCount(1);
  await sheet(page).locator('[data-blok-item-name="header-2"]').first().tap();
  await typeOnScreen(page, 'Ropes');
  await expect(page.getByRole('heading', { level: 2, name: 'Ropes' })).toBeVisible();
});

test('"/" after a word and a space opens the menu too, and right after a letter it is text', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  const line = page.locator('[contenteditable="true"]').first();

  await line.tap();
  await typeOnScreen(page, 'and/or ');
  await expect(sheet(page)).toHaveCount(0);
  await typeOnScreen(page, '/');
  await expect(sheet(page)).toHaveCount(1);
});

test('a real "/" key types one "/" and opens one menu', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  const line = page.locator('[contenteditable="true"]').first();

  await line.tap();
  await page.keyboard.press('/');
  await expect(sheet(page)).toHaveCount(1);
  await expect(line).toHaveText('/');
});

for (const [typed, role] of [['# Ropes', 'heading'], ['- Ropes', 'listitem']] as const) {
  test(`the markdown shortcut "${typed}" works from an on-screen keyboard`, async ({ page }) => {
    await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
    await page.locator('[contenteditable="true"]').first().tap();
    await typeOnScreen(page, typed);
    await expect(page.getByRole(role).filter({ hasText: 'Ropes' }).first()).toBeVisible();
    await expect(page.locator('[contenteditable="true"]').first()).toHaveText('Ropes');
  });
}

for (const trigger of ['@', '[[']) {
  test(`the "${trigger}" menu follows a word the keyboard composes`, async ({ page }) => {
    await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
    await page.locator('[contenteditable="true"]').first().tap();
    await typeOnScreen(page, trigger);
    const harbour = page.getByRole('option', { name: 'Harbour' });
    const meadow = page.getByRole('option', { name: 'Meadow' });

    await expect(meadow).toBeVisible();
    const cdp = await page.context().newCDPSession(page);

    for (const text of ['h', 'ha', 'har']) {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    }
    await expect(meadow).toHaveCount(0);
    await harbour.tap();
    await expect(page.locator('[data-blok-page-id="Harbour"]')).toBeVisible();
    await expect(page.locator('[contenteditable="true"]').first()).not.toContainText(`${trigger}har`);
  });
}

test('the ":" menu opens for a word the keyboard composes, and a pick replaces it', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  const line = page.locator('[contenteditable="true"]').first();

  await line.tap();
  await typeOnScreen(page, ':');
  const cdp = await page.context().newCDPSession(page);

  for (const text of ['f', 'fi', 'fir', 'fire']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }
  const fire = page.locator('[data-emoji-native="🔥"]').first();

  await expect(fire).toBeVisible();
  await fire.tap();
  await expect(line).toHaveText(/^🔥\s?$/u);
});
