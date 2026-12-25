import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { garden, openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const openRow = async (page: Page, body: OutputData['blocks'] = []): Promise<Locator> => {
  const blocks = garden('list').map((block) => (block.id === 'row-2' ? { ...block, content: body.map(({ id }) => id ?? '') } : block));

  await openBlok(page, [{ id: 'before', type: 'paragraph', data: { text: 'Before the garden' } }, ...blocks, ...body]);
  await page.locator('[data-blok-database-list-row]').filter({ hasText: 'Runner bean' }).press('Enter');
  const row = page.locator('[data-blok-database-drawer]');

  await expect(row.locator('[data-blok-database-drawer-title]')).toBeFocused();

  return row;
};

const parentOf = (page: Page, id: string): Promise<string | undefined> => page.evaluate(async (blockId) => {
  const saved = await window.blokInstance?.save();

  return saved?.blocks.find((block) => block.id === blockId)?.parent;
}, id);

/** Marks the focused element, so a press that moves nothing is seen. */
const press = (page: Page, key: string): Promise<boolean> => page.evaluate(() => {
  document.querySelectorAll('[data-was-focused]').forEach((node) => node.removeAttribute('data-was-focused'));
  document.activeElement?.setAttribute('data-was-focused', '');
}).then(() => page.keyboard.press(key)).then(() => page.evaluate(() => document.activeElement?.hasAttribute('data-was-focused') !== true));

const savedBlocks = (page: Page): Promise<OutputData['blocks'] | undefined> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks);

test('Tab goes through a row page, control by control, and changes nothing', async ({ page }) => {
  const row = await openRow(page);
  const create = row.locator('[data-blok-database-row-create-template]');
  const before = await savedBlocks(page);

  await expect.poll(async () => {
    expect(await press(page, 'Tab')).toBe(true);

    return create.evaluate((node) => node === document.activeElement);
  }).toBe(true);
  expect(await press(page, 'Tab')).toBe(true);
  expect(await savedBlocks(page)).toEqual(before);
});

test('Shift+Tab goes back from "create a template" to the bar, and changes nothing', async ({ page }) => {
  const row = await openRow(page);
  const before = await savedBlocks(page);

  await row.locator('[data-blok-database-row-create-template]').focus();
  await expect.poll(async () => {
    expect(await press(page, 'Shift+Tab')).toBe(true);

    return row.locator('[data-blok-database-drawer-title]').evaluate((node) => node === document.activeElement);
  }).toBe(true);
  expect(await press(page, 'Shift+Tab')).toBe(true);
  expect(await savedBlocks(page)).toEqual(before);
});

test('Tab in the text of a row still moves the line in', async ({ page }) => {
  const row = await openRow(page, ['First', 'Second'].map((text) => ({ id: text, type: 'paragraph', parent: 'row-2', data: { text } })));

  await row.getByText('Second', { exact: true }).click();
  await page.keyboard.press('Tab');
  await expect.poll(() => parentOf(page, 'Second')).toBe('First');
});
