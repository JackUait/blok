import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, REDO, snapshotExact, UNDO, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area DB, part 4: the real gestures behind row drags, group trash, grid paste
 * and row page typing must undo to the exact previous document.
 */

type Block = OutputData['blocks'][number];

const OPTIONS = [
  { id: 'o1', label: 'Todo', color: 'gray', position: 'a0' },
  { id: 'o2', label: 'Done', color: 'green', position: 'a1' },
];

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 's', name: 'Status', type: 'select', position: 'a1', config: { options: OPTIONS } },
  { id: 'n', name: 'Qty', type: 'number', position: 'a2' },
];

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], visibleProperties: ['t', 's', 'n'], ...extra,
});

/** "db" with rows One (r1, with a body paragraph), Two (r2) and Three (r3). */
const DOC = (views: Array<Record<string, unknown>>, statuses: [string, string, string] = ['o1', 'o1', 'o2']): Block[] => [
  { id: 'c1', type: 'paragraph', data: { text: 'first' } },
  {
    id: 'db', type: 'database',
    data: { title: 'Tasks', schema: SCHEMA, views, activeViewId: views[0].id },
    content: ['r1', 'r2', 'r3'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', s: statuses[0], n: 1 }, position: 'a0' }, content: ['b1'] },
  { id: 'b1', type: 'paragraph', parent: 'r1', data: { text: 'row body' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two', s: statuses[1], n: 2 }, position: 'a1' } },
  { id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Three', s: statuses[2], n: 3 }, position: 'a2' } },
  { id: 'out', type: 'paragraph', data: { text: 'outside' } },
];

const rowData = (snap: ExactSnapshot, id: string): { position: string; properties: Record<string, unknown> } => {
  const found = (snap.saved as Block[]).find(block => block.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data as { position: string; properties: Record<string, unknown> };
};

const rowIds = (snap: ExactSnapshot): string[] =>
  (snap.saved as Block[]).filter(block => block.type === 'database-row').map(block => block.id ?? '');

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('no box');
  }

  return found;
};

/** Presses on `from`'s centre and lets go just inside the top of `to`. */
const drag = async (page: Page, from: Locator, to: Locator): Promise<void> => {
  const a = await box(from);
  const b = await box(to);

  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, b.y + 4, { steps: 12 });
  await page.mouse.up();
};

/** Carries a board card by its title into the foot of another column, as GES-7 does. A press on a card property edits it instead (index.ts card pointerdown). */
const dragCard = async (page: Page, from: Locator, to: Locator): Promise<void> => {
  const a = await box(from);
  const b = await box(to);

  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 20, { steps: 20 });
  await page.mouse.up();
};

const tableRow = (page: Page, id: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${id}"]`);
const listRow = (page: Page, id: string): Locator => page.locator(`[data-blok-database-list-row][data-row-id="${id}"]`);
const card = (page: Page, id: string): Locator => page.locator(`[data-blok-database-card][data-row-id="${id}"]`);

const dragTableRow = async (page: Page, rowId: string, ontoId: string): Promise<void> => {
  await tableRow(page, rowId).hover();
  await drag(page, tableRow(page, rowId).locator('[data-blok-database-table-row-handle]'), tableRow(page, ontoId));
};

const dragListRow = async (page: Page, rowId: string, ontoId: string): Promise<void> => {
  await listRow(page, rowId).hover();
  await drag(page, listRow(page, rowId).locator('[data-blok-database-list-row-handle]'), listRow(page, ontoId));
};

const pasteOnGrid = (page: Page, text: string): Promise<void> => page.evaluate((plain) => {
  const transfer = new DataTransfer();

  transfer.setData('text/plain', plain);
  document.querySelector('[role="grid"]')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
}, text);

/** Ticks the row's checkbox, so the row is picked, as its own step. */
const tickRow = async (page: Page, rowId: string): Promise<void> => {
  await tableRow(page, rowId).hover();
  await tableRow(page, rowId).locator('[data-blok-database-table-row-checkbox]').click();
  await pause(page);
};

const openRow = async (page: Page, rowId: string): Promise<void> => {
  await tableRow(page, rowId).hover();
  await tableRow(page, rowId).locator('[data-blok-database-table-open]').click();
  await expect(page.locator('[data-blok-database-drawer]')).toHaveAttribute('data-open', '');
  await pause(page);
};

/**
 * expectExactUndoE2E with the table's selection bar taken out before each read.
 * A drop picks its row before the write, so undo picks it again
 * (index.ts handleListRowDrop: "Picked before the write, so the step records it").
 */
const expectExactBeyondPick = async (
  page: Page,
  gesture: () => Promise<void>,
  via: 'keys' | 'api' = 'keys'
): Promise<{ before: ExactSnapshot; after: ExactSnapshot }> => {
  const read = async (): Promise<ExactSnapshot> => {
    await page.evaluate(() => document.querySelectorAll('[data-blok-database-table-selection-bar]').forEach(bar => bar.remove()));

    return snapshotExact(page);
  };
  const history = async (kind: 'undo' | 'redo'): Promise<void> => {
    if (via === 'keys') {
      await page.keyboard.press(kind === 'undo' ? UNDO : REDO);
    } else {
      await page.evaluate((k) => window.blokInstance?.history[k](), kind);
    }
    await pause(page, 300);
  };
  const same = (actual: ExactSnapshot, expected: ExactSnapshot, when: string): void => {
    expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
    expect(actual.model, `${when}: model`).toEqual(expected.model);
    expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
  };
  const before = await read();

  await gesture();
  await pause(page);
  const after = await read();

  expect(after, 'the gesture changed nothing').not.toEqual(before);
  await history('undo');
  same(await read(), before, 'undo');
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);
  await history('redo');
  same(await read(), after, 'redo');
  await history('undo');
  same(await read(), before, 'undo after redo');

  return { before, after };
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('Area DB part 4 (e2e): row and cell gestures undo exactly', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('DB-99 group menu Move to Trash after the confirm (top)', async ({ page }) => {
    await mountExact(page, DOC([view('vb', 'board', 'a0', { groupBy: 's' })]));
    const { after } = await expectExactUndoE2E(page, async () => {
      const column = page.locator('[data-blok-database-column][data-option-id="o1"]');

      await column.locator('[data-blok-database-column-header]').hover();
      await column.locator('[data-blok-database-column-menu]').click();
      await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Move to Trash' }).click();
    });

    expect(rowIds(after)).toEqual(['r3']);
  });

  // The tab context is driven in exact-db-4.test.ts (drop handler); here the real drag.
  test('DB-101 drag a table row above another; the board is pinned (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0'), view('vb', 'board', 'a1', { groupBy: 's' })]));
    const { after } = await expectExactBeyondPick(page, () => dragTableRow(page, 'r3', 'r1'));

    expect(rowData(after, 'r3').position < rowData(after, 'r1').position).toBe(true);
  });

  test('DB-102 drag a grouped table row into another group (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0', { groupBy: 's' })]));
    const { after } = await expectExactBeyondPick(page, () => dragTableRow(page, 'r1', 'r3'));

    expect(rowData(after, 'r1').properties.s).toBe('o2');
  });

  test('DB-103 drag a board card into another column (top)', async ({ page }) => {
    await mountExact(page, DOC([view('vb', 'board', 'a0', { groupBy: 's' })]));
    const { after } = await expectExactUndoE2E(page, () => dragCard(page, card(page, 'r1').locator('[data-blok-database-card-title]'), page.locator('[data-blok-database-column][data-option-id="o2"]')));

    expect(rowData(after, 'r1').properties.s).toBe('o2');
  });

  test('DB-104 sorted board: drag a card into another column writes the value only (top)', async ({ page }) => {
    await mountExact(page, DOC([view('vb', 'board', 'a0', { groupBy: 's', sorts: [{ propertyId: 'n', direction: 'asc' }] })]));
    const { after } = await expectExactUndoE2E(page, () => dragCard(page, card(page, 'r1').locator('[data-blok-database-card-title]'), page.locator('[data-blok-database-column][data-option-id="o2"]')));

    expect(rowData(after, 'r1').properties.s).toBe('o2');
    expect(rowData(after, 'r1').position).toBe('a0');
  });

  test('DB-105 sorted table: drag a row, Remove sorting (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0', { sorts: [{ propertyId: 'n', direction: 'desc' }] }), view('vl', 'list', 'a1')]));
    const { after } = await expectExactBeyondPick(page, async () => {
      await dragTableRow(page, 'r1', 'r3');
      await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    });

    expect(((after.saved as Block[]).find(block => block.id === 'db')?.data.views as Array<{ sorts: unknown[] }>)[0].sorts).toEqual([]);
  });

  test('DB-106 drag a list row above another (top)', async ({ page }) => {
    await mountExact(page, DOC([view('vl', 'list', 'a0'), view('v', 'table', 'a1')]));
    const { after } = await expectExactUndoE2E(page, () => dragListRow(page, 'r3', 'r1'));

    expect(rowData(after, 'r3').position < rowData(after, 'r1').position).toBe(true);
  });

  /** Clicks a cell and closes the editor the click opens, so the grid owns the keys. */
  const selectCell = async (page: Page, rowId: string, propertyId: string): Promise<void> => {
    await tableRow(page, rowId).locator(`[role="gridcell"][data-property-id="${propertyId}"]`).click();
    if (await page.locator('[data-blok-database-cell-editor]').count() > 0) {
      await page.keyboard.press('Escape');
    }
  };

  test('DB-121 fill down a 3-row range with Cmd+D, real keys (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectCell(page, 'r1', 's');
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('ControlOrMeta+d');
    });

    expect([rowData(after, 'r3').properties.s, rowData(after, 'r3').properties.n]).toEqual(['o1', 1]);
  });

  test('DB-122 clear a 2x2 range with Delete, real keys (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectCell(page, 'r1', 's');
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Delete');
    });

    expect([rowData(after, 'r1').properties.s ?? null, rowData(after, 'r2').properties.n ?? null]).toEqual([null, null]);
  });

  test('DB-100 tick two rows, Cmd+D duplicates both in one step (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    const tick = async (id: string): Promise<void> => {
      await tableRow(page, id).hover();
      await tableRow(page, id).locator('[data-blok-database-table-row-checkbox]').click();
    };

    await tick('r1');
    await tick('r2');
    await pause(page);
    const { after } = await expectExactBeyondPick(page, async () => {
      await page.keyboard.press('ControlOrMeta+d');
    });

    expect(rowIds(after)).toHaveLength(5);
  });

  test('DB-101 drag a table row above another, strict (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0'), view('vb', 'board', 'a1', { groupBy: 's' })]));
    // Notion selects a row when its handle is pressed and keeps it selected through undo and
    // redo (notion-run case 11), so the row is already picked before the gesture.
    await tickRow(page, 'r3');
    const { after } = await expectExactUndoE2E(page, () => dragTableRow(page, 'r3', 'r1'));

    expect(rowData(after, 'r3').position < rowData(after, 'r1').position).toBe(true);
  });

  test('DB-102 drag a grouped table row into another group, strict (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0', { groupBy: 's' })]));
    // Notion selects a row when its handle is pressed and keeps it selected through undo and
    // redo (notion-run case 11), so the row is already picked before the gesture.
    await tickRow(page, 'r1');
    const { after } = await expectExactUndoE2E(page, () => dragTableRow(page, 'r1', 'r3'));

    expect(rowData(after, 'r1').properties.s).toBe('o2');
  });

  test('DB-105 sorted table drag with Remove sorting, strict (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0', { sorts: [{ propertyId: 'n', direction: 'desc' }] }), view('vl', 'list', 'a1')]));
    // Notion selects a row when its handle is pressed and keeps it selected through undo and
    // redo (notion-run case 11), so the row is already picked before the gesture.
    await tickRow(page, 'r1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTableRow(page, 'r1', 'r3');
      await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    });

    expect(((after.saved as Block[]).find(block => block.id === 'db')?.data.views as Array<{ sorts: unknown[] }>)[0].sorts).toEqual([]);
  });

  test('DB-119 paste a TSV block into a cell range, new rows at the end (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await tableRow(page, 'r3').locator('[role="gridcell"][data-property-id="t"]').click();
      if (await page.locator('[data-blok-database-cell-editor]').count() > 0) {
        await page.keyboard.press('Escape');
      }
      await pasteOnGrid(page, 'a\t4\nc\t5');
    });

    expect(rowIds(after)).toHaveLength(4);
    expect(rowData(after, 'r3').properties.t).toBe('a');
  });

  test('DB-120 paste rows with a header line: only new rows (top)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByRole('grid').focus();
      await pasteOnGrid(page, 'Name\tStatus\nX\tDone');
    });

    expect(rowIds(after)).toHaveLength(4);
  });

  test('DB-124 type in the row page title (database-row-page)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    await openRow(page, 'r2');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-database-drawer-title]').click();
      await page.keyboard.press('End');
      await page.keyboard.type('XY');
    // Cmd+Z in the title field is the field's own native undo (CLAUDE.md, keyboard owner); Blok's step is the history API.
    }, { via: 'api' });

    expect(rowData(after, 'r2').properties.t).toBe('TwoXY');
  });

  test('DB-124 type in the row page title, then Cmd+Z from the page body (database-row-page)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    await openRow(page, 'r1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-database-drawer-title]').click();
      await page.keyboard.press('End');
      await page.keyboard.type('XY');
      // Out of the title field (it keeps native undo), so Cmd+Z reaches Blok's history.
      await page.locator('[data-blok-database-drawer-editor]').getByText('row body').click();
    });

    expect(rowData(after, 'r1').properties.t).toBe('OneXY');
  });

  test('DB-126 type in the row page body (database-row-page)', async ({ page }) => {
    await mountExact(page, DOC([view('v', 'table', 'a0')]));
    await openRow(page, 'r1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-database-drawer-editor]').getByText('row body').click();
      await page.keyboard.press('End');
      await page.keyboard.type(' Note');
    });

    expect(JSON.stringify((after.saved as Block[]).find(block => block.id === 'b1'))).toContain('row body Note');
  });
});
