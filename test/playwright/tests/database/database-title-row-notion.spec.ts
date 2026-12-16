/**
 * A selected one-view database's title row, as Notion draws it (highlight-lab select-collection_view-top-light):
 * - the empty title's "New database" in Notion's page-title placeholder ink, rgba(55, 53, 47, 0.15);
 * - Filter, Sort, ⚡, Search, ⤢ and Settings on a 28px pitch, then New 6.5px after Settings
 *   (Notion also shows ✦ AI Autofill; Blok shows it only when the host gives `ai.autofill`);
 * - ⤢ pointing up-right and down-left;
 * - New ending 6.5px inside the title row's plate (Notion: plate 1081, New 1074.5).
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const TOLERANCE = 0.5;

const blocks: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'Tail paragraph.' } },
  { id: 'db', type: 'database', data: {
    title: '',
    schema: [ { id: 'db-name', name: 'Name', type: 'title', position: 'a0' } ],
    views: [ { id: 'db-v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] } ],
    activeViewId: 'db-v',
  }, content: [ 'db-r1' ] },
  { id: 'db-r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'db-name': 'Row 1' } } },
];

const mount = async (page: Page, theme: 'light' | 'dark'): Promise<void> => {
  await page.evaluate(async ({ input, scheme }) => {
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'width:760px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, theme: scheme, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, { input: blocks, scheme: theme });
  await expect(page.getByRole('grid').first()).toBeVisible();
};

const titleRow = (page: Page) => page.locator('[data-blok-id="db"] [data-blok-database-title-row]');

/** A token's colour as the database resolves it. */
const tokenColor = (page: Page, token: string): Promise<string> => titleRow(page).evaluate((row, name) => {
  const probe = document.createElement('span');

  probe.style.color = `var(${name})`;
  row.appendChild(probe);
  const value = getComputedStyle(probe).color;

  probe.remove();

  return value;
}, token);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

for (const theme of [ 'light', 'dark' ] as const) {
  test(`the empty title shows Notion's page-title placeholder ink (${theme})`, async ({ page }) => {
    await mount(page, theme);
    const title = titleRow(page).locator('[data-blok-database-title]');
    const ink = await title.evaluate((el) => getComputedStyle(el, '::before').color);

    expect(ink).toBe(await tokenColor(page, '--blok-page-title-placeholder-text-color'));
  });
}

test('the toolbar shows Filter, Sort, ⚡, Search, ⤢ and Settings on Notion\'s pitch, then New inside the plate', async ({ page }) => {
  await mount(page, 'light');
  await titleRow(page).hover();
  await page.getByTestId('settings-toggler').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-blok-id="db"]')).toHaveAttribute('data-blok-selected', 'true');
  await page.mouse.move(0, 0);

  const read = await titleRow(page).evaluate((row) => {
    const toolbar = row.querySelector(':scope > [data-blok-database-view-toolbar]');
    const shown = Array.from(toolbar?.children ?? []).filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    const box = (el: Element): { left: number; right: number } => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right });
    const plate = getComputedStyle(row, '::after');
    const r = row.getBoundingClientRect();
    const full = row.querySelector('[data-blok-database-toolbar-full-page] svg');

    return {
      names: shown.map((el) => el.getAttribute('aria-label') ?? (el.hasAttribute('data-blok-database-new') ? 'New' : el.tagName)),
      boxes: shown.map(box),
      plateRight: r.right - parseFloat(plate.right),
      fullTransform: full === null ? null : getComputedStyle(full).transform,
      fullPath: full?.querySelector('path')?.getAttribute('d') ?? '',
    };
  });

  expect(read.names).toEqual([ 'Filter', 'Sort', 'Automations', 'Search', 'Open as full page', 'Settings', 'New' ]);

  const buttons = read.boxes.slice(0, -1);

  expect(buttons.map((button) => Math.round(button.right - button.left))).toEqual(buttons.map(() => 28));
  // Notion's 28px pitch: each button starts where the one before it ends.
  expect(buttons.slice(1).every((button, index) => Math.abs(button.left - buttons[index].right) <= TOLERANCE)).toBe(true);
  const newBox = read.boxes[read.boxes.length - 1];

  expect(Math.abs(newBox.left - buttons[buttons.length - 1].right - 6.5)).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(read.plateRight - newBox.right - 6.5)).toBeLessThanOrEqual(TOLERANCE);

  // Notion's ⤢: the shaft runs from bottom-left to top-right, drawn as is.
  expect(read.fullTransform).toBe('none');
  expect(read.fullPath.startsWith('M4.25 15.75L15.75 4.25')).toBe(true);
});
