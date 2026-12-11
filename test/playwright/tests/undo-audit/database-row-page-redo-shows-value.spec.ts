import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, type ExactSnapshot } from '../helpers/undo-exactness';

/**
 * A row page open in the side peek shows the row's values. Creating a Status
 * option there, then undo and redo, must leave the page showing the value the
 * document holds at each point: redo shows the new option again.
 */

interface B {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's', name: 'Status', type: 'select', position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
  },
];

const BLOCKS: B[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: SCHEMA,
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t', 's'], openPagesIn: 'side' }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2' }, position: 'a1' } },
];

const row = (page: Page, rowId: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`).first();
const peek = (page: Page): Locator => page.locator('[data-blok-database-drawer]');
const peekStatus = (page: Page): Locator => peek(page).locator('[data-blok-database-drawer-prop-value][data-property-id="s"]');
const cellEditor = (page: Page): Locator => page.locator('[data-blok-database-cell-editor]');

const optionLabels = (snap: ExactSnapshot): string[] => {
  const db = (snap.saved as B[]).find(block => block.id === 'db');
  const status = (db?.data.schema as Array<{ id: string; config?: { options?: Array<{ label: string }> } }>).find(p => p.id === 's');

  return (status?.config?.options ?? []).map(option => option.label);
};

test('a Status option made on the row page: redo shows it on the page again', async ({ page }) => {
  await mountExact(page, BLOCKS);
  await row(page, 'r2').hover();
  await row(page, 'r2').locator('[data-blok-database-table-open]').click();
  await expect(peek(page)).toHaveCSS('transform', 'none');
  await pause(page);
  await page.evaluate(() => {
    (window.blokInstance as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
  });

  const { after } = await expectExactUndoE2E(page, async () => {
    await peekStatus(page).click();
    await expect(cellEditor(page)).toBeVisible();
    await page.keyboard.type('Waiting');
    await page.keyboard.press('Enter');
    await expect(cellEditor(page)).toHaveCount(0);
  }, { via: 'api' });

  expect(optionLabels(after).includes('Waiting')).toBe(true);
  await expect(peekStatus(page)).toHaveText(/Done/);
});

test('the same, with the undo and redo keys: the caret does not land in the title field', async ({ page }) => {
  await mountExact(page, BLOCKS);
  await row(page, 'r2').hover();
  await row(page, 'r2').locator('[data-blok-database-table-open]').click();
  await expect(peek(page)).toHaveCSS('transform', 'none');
  await pause(page);
  await page.evaluate(() => {
    (window.blokInstance as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
  });

  const { after } = await expectExactUndoE2E(page, async () => {
    await peekStatus(page).click();
    await expect(cellEditor(page)).toBeVisible();
    await page.keyboard.type('Waiting');
    await page.keyboard.press('Enter');
    await expect(cellEditor(page)).toHaveCount(0);
  });

  expect(optionLabels(after).includes('Waiting')).toBe(true);
  await expect(peekStatus(page)).toHaveText(/Done/);
});
