import type { Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveRaw } from './columns-blocks/_helpers';

/** "@today" inserts a date mention, as in Notion. */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder }) => {
    const blok = new window.Blok({
      holder,
      data: { blocks: [{ id: 'target', type: 'paragraph', data: { text: 'Due' } }] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

test.describe('date mention', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 12, 10, 0));
    await gotoTestPage(page);
    await createEditor(page);
  });

  test('"@today" + Enter inserts a Today chip and saves the date', async ({ page }) => {
    const paragraph = page.locator('[data-blok-element-content] [contenteditable="true"]').first();

    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @today');
    await expect(page.getByRole('option', { name: /Today/ })).toBeVisible();
    await page.keyboard.press('Enter');

    const chip = paragraph.locator('[data-blok-date="2026-12-12"]');

    await expect(chip).toHaveText('Today');
    await expect(chip).toHaveAttribute('contenteditable', 'false');
    // Notion draws a dimmed "@" before the label; it is never saved.
    expect(await chip.evaluate((element) => getComputedStyle(element, '::before').content)).toBe('"@"');
    await expect(page.getByRole('listbox')).toHaveCount(0);

    // Enter leaves a space after the chip, as Notion does; typing goes after it.
    await page.keyboard.type('ok');
    await expect(paragraph).toHaveText('Due Today ok');

    const saved = await saveRaw(page);

    expect(JSON.stringify(saved)).toContain('<time data-blok-date=\\"2026-12-12\\">December 12, 2026</time>');
    expect(JSON.stringify(saved)).not.toContain('>Today<');

    // Backspace after the chip removes it whole.
    for (const _ of 'ok ') {
      await page.keyboard.press('Backspace');
    }
    await page.keyboard.press('Backspace');
    await expect(chip).toHaveCount(0);
    await expect(paragraph).toHaveText('Due ');
  });

  test('a bare "@" offers Today', async ({ page }) => {
    const paragraph = page.locator('[data-blok-element-content] [contenteditable="true"]').first();

    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @');
    await expect(page.getByRole('option')).toHaveText(['Today']);
  });

  test('"@" with no matching day and no page search keeps the text literal', async ({ page }) => {
    const paragraph = page.locator('[data-blok-element-content] [contenteditable="true"]').first();

    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @road');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(paragraph).toHaveText('Due @road');
  });

  test('a click opens the date picker; a picked day changes the chip and Clear removes it', async ({ page }) => {
    await resetBlok(page);
    await page.evaluate(async ({ holder }) => {
      const blok = new window.Blok({
        holder,
        data: { blocks: [{ id: 'target', type: 'paragraph', data: { text: 'Due <time data-blok-date="2026-12-12">December 12, 2026</time>' } }] },
      });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID });

    const chip = page.locator('[data-blok-date]');

    await expect(chip).toHaveText('Today');
    await chip.click();

    const field = page.locator('[data-blok-database-date-input="start"]');

    await expect(field).toBeFocused();
    await page.locator('[data-blok-database-date-day="2026-12-18"]').click();
    // The clock is Saturday, December 12: the 18th is next week.
    await expect(chip).toHaveText('Next Friday');
    await expect(chip).toHaveAttribute('data-blok-date', '2026-12-18');

    await page.locator('[data-blok-database-date-clear]').click();
    await expect(chip).toHaveCount(0);
    const saved = await saveRaw(page);

    expect(saved.blocks[0]?.data.text).toEqual([{ text: 'Due ' }]);
  });

  test('a chip copied as a text range pastes back as a chip, not as its label', async ({ page }) => {
    await page.evaluate(async () => {
      const blok = window.blokInstance as unknown as { render: (data: Record<string, unknown>) => Promise<void> };

      await blok.render({ blocks: [{ id: 'target', type: 'paragraph', data: { text: 'Due <time data-blok-date="2026-12-12">December 12, 2026</time> ok' } }] });
    });
    const paragraph = page.locator('[data-blok-element-content] [contenteditable="true"]').first();

    await expect(paragraph.locator('[data-blok-date]')).toHaveText('Today');
    await paragraph.evaluate((host) => {
      const range = document.createRange();
      const data = new DataTransfer();

      range.selectNodeContents(host);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      host.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
      (window as unknown as { copied: DataTransfer }).copied = data;
    });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const data = (window as unknown as { copied: DataTransfer }).copied;

      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    });

    await expect(page.locator('[data-blok-date="2026-12-12"]')).toHaveCount(2);
    expect(JSON.stringify(await saveRaw(page))).not.toContain('Due Today ok');
  });
});
