import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "DB-72 discard a draft property made in Customize layout (database-row-page)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area DB, part 3 (e2e): option, group, date-format, draft-property and
 * fresh-row gestures that need a real pointer, real keys or a real field.
 * Each must undo to the exact document.
 */

interface B {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const P = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type === 'table' ? 'Table' : type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], ...extra,
});

const SCHEMA = (): Array<Record<string, unknown>> => [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's', name: 'Status', type: 'select', position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
  },
  {
    id: 'm', name: 'Tags', type: 'multiSelect', position: 'a2',
    config: { options: [{ id: 'm1', label: 'Red', color: 'red', position: 'a0' }, { id: 'm2', label: 'Blue', color: 'blue', position: 'a1' }] },
  },
  { id: 'd', name: 'Due', type: 'date', position: 'a3' },
];

const TABLE = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
  view('v', 'table', 'a0', { visibleProperties: ['t', 's', 'm', 'd'], ...extra });

const BOARD = (extra: Record<string, unknown> = {}): Record<string, unknown> => view('bv', 'board', 'a0', { groupBy: 's', ...extra });

const DB = (views: Array<Record<string, unknown>> = [TABLE(), BOARD({ position: 'a1' })], schema = SCHEMA()): B[] => [
  { id: 'db', type: 'database', data: { title: 'Tasks', schema, views, activeViewId: views[0].id }, content: ['r1', 'r2'] },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', m: ['m1', 'm2'], d: { start: '2030-05-04' } }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', m: ['m2'] }, position: 'a1' } },
];

const top = (inner: B[]): B[] => [P('c1', 'first'), ...inner, OUT];

type Saved = { id?: string; type: string; parent?: string; data: Record<string, unknown> };
type Option = { id: string; label: string; color?: string };

const savedOf = (snap: ExactSnapshot): Saved[] => snap.saved as Saved[];
const dataOf = (snap: ExactSnapshot, id: string): Record<string, unknown> => savedOf(snap).find(block => block.id === id)?.data ?? {};
const schemaOf = (snap: ExactSnapshot, id = 'db'): Array<Record<string, unknown>> => (dataOf(snap, id).schema ?? []) as Array<Record<string, unknown>>;
const propOf = (snap: ExactSnapshot, propertyId: string): Record<string, unknown> | undefined => schemaOf(snap).find(p => p.id === propertyId);
const optionsOf = (snap: ExactSnapshot, propertyId: string): Option[] =>
  ((propOf(snap, propertyId)?.config as { options?: Option[] } | undefined)?.options ?? []);
const valuesOf = (snap: ExactSnapshot, rowId: string): Record<string, unknown> => (dataOf(snap, rowId).properties ?? {}) as Record<string, unknown>;
const rowIds = (snap: ExactSnapshot): string[] => savedOf(snap).filter(b => b.type === 'database-row' && b.parent === 'db').map(b => b.id ?? '');
const viewOf = (snap: ExactSnapshot, viewId: string): Record<string, unknown> | undefined =>
  ((dataOf(snap, 'db').views ?? []) as Array<Record<string, unknown>>).find(v => v.id === viewId);

/** Ends the open capture so the next gesture is its own step. */
const fence = async (page: Page): Promise<void> => {
  await pause(page);
  await page.evaluate(() => {
    (window.blokInstance as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
  });
};

const historyStep = async (page: Page, kind: 'undo' | 'redo'): Promise<void> => {
  await page.evaluate((k) => {
    window.blokInstance?.history[k]();
  }, kind);
  await pause(page, 300);
};

/**
 * expectExactUndoE2E, but redo is judged on saved and model only. "+ New" on a
 * board or list opens the new title for typing, and redo brings the row back
 * without reopening it: that is UI state (database-undo-new-row-title-open.test.ts).
 */
const expectExactUndoDataRedo = async (page: Page, gesture: () => Promise<void>): Promise<{ after: ExactSnapshot }> => {
  const before = await snapshotExact(page);

  await gesture();
  await pause(page);
  const after = await snapshotExact(page);

  expect(after, 'the gesture changed nothing').not.toEqual(before);
  await historyStep(page, 'undo');
  expect(await snapshotExact(page), 'undo').toEqual(before);
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);
  await historyStep(page, 'redo');
  const redone = await snapshotExact(page);

  expect(redone.saved, 'redo: saved').toEqual(after.saved);
  expect(redone.model, 'redo: model').toEqual(after.model);
  await historyStep(page, 'undo');
  expect(await snapshotExact(page), 'undo after redo').toEqual(before);

  return { after };
};

/**
 * expectExactUndoE2E with the table's selection bar taken out before each read.
 * Undo picks the rows it brings back (database-undo-selection.integration.test.ts
 * "selects the row an undone delete brings back"); the bar's "N selected" is that pick.
 */
const expectExactBeyondPick = async (page: Page, gesture: () => Promise<void>): Promise<{ after: ExactSnapshot }> => {
  const read = async (): Promise<ExactSnapshot> => {
    await page.evaluate(() => document.querySelectorAll('[data-blok-database-table-selection-bar]').forEach(bar => bar.remove()));

    return snapshotExact(page);
  };
  const before = await read();

  await gesture();
  await pause(page);
  const after = await read();

  expect(after, 'the gesture changed nothing').not.toEqual(before);
  await historyStep(page, 'undo');
  expect(await read(), 'undo').toEqual(before);
  await historyStep(page, 'redo');
  expect(await read(), 'redo').toEqual(after);
  await historyStep(page, 'undo');
  expect(await read(), 'undo after redo').toEqual(before);

  return { after };
};

const row = (page: Page, rowId: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`).first();
const cell = (page: Page, rowId: string, propertyId: string): Locator => row(page, rowId).locator(`[role="gridcell"][data-property-id="${propertyId}"]`);
const peek = (page: Page): Locator => page.locator('[data-blok-database-drawer]');
const peekValue = (page: Page, propertyId: string): Locator => peek(page).locator(`[data-blok-database-drawer-prop-value][data-property-id="${propertyId}"]`);
const cellEditor = (page: Page): Locator => page.locator('[data-blok-database-cell-editor]');
const column = (page: Page, optionId: string): Locator => page.locator(`[data-blok-database-column][data-option-id="${optionId}"]`).first();

const openRowPage = async (page: Page, rowId: string): Promise<void> => {
  await row(page, rowId).hover();
  await row(page, rowId).locator('[data-blok-database-table-open]').click();
  await expect(peek(page)).toHaveCSS('transform', 'none');
};

/** Opens a cell's editor: a click, then Enter when the click only selected the cell. */
const openCell = async (page: Page, rowId: string, propertyId: string): Promise<void> => {
  await cell(page, rowId, propertyId).click();
  if (!await cellEditor(page).isVisible()) {
    await page.keyboard.press('Enter');
  }
  await expect(cellEditor(page)).toBeVisible();
};

/** Escape until no cell editor is left; the last Escape may land on the selected cell. */
const closeEditor = async (page: Page): Promise<void> => {
  for (let i = 0; i < 3 && await cellEditor(page).count() > 0; i++) {
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  await expect(cellEditor(page)).toHaveCount(0);
};

/** Click into a plain paragraph so Cmd+Z goes to Blok, not to a field. */
const park = async (page: Page): Promise<void> => {
  await page.getByText('outside', { exact: true }).click();
};

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('no box');
  }

  return found;
};

const dragTo = async (page: Page, from: Locator, to: Locator): Promise<void> => {
  const s = await box(from);
  const t = await box(to);

  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + 10, t.y + 20, { steps: 20 });
  await page.mouse.up();
};

/** Calls a database tool method, as its own control does. */
const callTool = (page: Page, blockId: string, method: string, ...args: unknown[]): Promise<unknown> => page.evaluate(({ id, name, list }) => {
  const block = (window.blokInstance as unknown as {
    module: { blockManager: { getBlockById: (i: string) => { toolInstance: Record<string, (...a: unknown[]) => unknown> } | undefined } };
  }).module.blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block.toolInstance[name](...list);
}, { id: blockId, name: method, list: args });

test.describe('Area DB part 3 (e2e): option, group and row gestures undo exactly', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  // ─── DB-65 date display ───

  test('DB-65 date picker: change Date format, then close (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 'd');
      await cellEditor(page).locator('[data-blok-database-date-setting="dateFormat"]').click();
      await page.locator('[data-blok-database-date-setting-menu="dateFormat"] [data-blok-database-date-setting-option="year_month_day"]').click();
      await closeEditor(page);
      await park(page);
    });

    expect((propOf(after, 'd')?.date as { dateFormat?: string } | undefined)?.dateFormat).toBe('year_month_day');
  });

  test('DB-65 date picker: undo while the picker is still open (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 'd');
      await cellEditor(page).locator('[data-blok-database-date-setting="dateFormat"]').click();
      await page.locator('[data-blok-database-date-setting-menu="dateFormat"] [data-blok-database-date-setting-option="year_month_day"]').click();
    }, { via: 'api' });

    expect((propOf(after, 'd')?.date as { dateFormat?: string } | undefined)?.dateFormat).toBe('year_month_day');
  });

  test('DB-65 date picker on the row page: change Date format (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r1');
    await fence(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await peekValue(page, 'd').click();
      await expect(cellEditor(page)).toBeVisible();
      await cellEditor(page).locator('[data-blok-database-date-setting="dateFormat"]').click();
      await page.locator('[data-blok-database-date-setting-menu="dateFormat"] [data-blok-database-date-setting-option="year_month_day"]').click();
      await closeEditor(page);
    }, { via: 'api' });

    expect((propOf(after, 'd')?.date as { dateFormat?: string } | undefined)?.dateFormat).toBe('year_month_day');
  });

  // ─── DB-72 draft property ───

  test('DB-72 discard a draft property made in Customize layout (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r1');
    await peek(page).hover();
    await peek(page).getByRole('button', { name: 'Customize layout' }).click();
    const builder = page.getByRole('dialog', { name: 'Customize page layout' });

    await expect(builder).toBeVisible();
    await builder.locator('[data-blok-database-drawer-add-prop]').first().click();
    await page.locator('[data-blok-database-property-type-popover]').getByText('Text', { exact: true }).first().click();
    await pause(page, 300);
    await fence(page);
    const made = await page.evaluate(async () => {
      const db = (await window.blokInstance?.save())?.blocks.find(b => b.id === 'db');

      return (db?.data.schema as Array<{ type: string }>).some(p => p.type === 'text');
    });

    expect(made, 'the builder wrote the draft property').toBe(true);

    const { after } = await expectExactUndoE2E(page, async () => {
      await builder.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('alertdialog', { name: 'Discard all layout changes?' }).getByRole('button', { name: 'Discard' }).click();
      await expect(builder).toBeHidden();
    }, { via: 'api', freshLoad: false });

    expect(schemaOf(after).map(p => p.type)).not.toContain('text');
  });

  // The builder is open before the discard and closed after it; undo does not reopen it. This checks the data layers only.
  test('DB-72 discard a draft property: saved and model layers (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r1');
    await peek(page).hover();
    await peek(page).getByRole('button', { name: 'Customize layout' }).click();
    const builder = page.getByRole('dialog', { name: 'Customize page layout' });

    await expect(builder).toBeVisible();
    await builder.locator('[data-blok-database-drawer-add-prop]').first().click();
    await page.locator('[data-blok-database-property-type-popover]').getByText('Text', { exact: true }).first().click();
    await pause(page, 300);
    await fence(page);
    const data = (snap: ExactSnapshot): unknown => ({ saved: snap.saved, model: snap.model });
    const history = async (kind: 'undo' | 'redo'): Promise<void> => {
      await page.evaluate(k => window.blokInstance?.history[k](), kind);
      await pause(page, 300);
    };
    const before = await snapshotExact(page);

    await builder.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('alertdialog', { name: 'Discard all layout changes?' }).getByRole('button', { name: 'Discard' }).click();
    await expect(builder).toBeHidden();
    await pause(page);
    const after = await snapshotExact(page);

    expect(schemaOf(after).map(p => p.type)).not.toContain('text');
    await history('undo');
    expect(data(await snapshotExact(page)), 'undo').toEqual(data(before));
    await history('redo');
    expect(data(await snapshotExact(page)), 'redo').toEqual(data(after));
    await history('undo');
    expect(data(await snapshotExact(page)), 'undo after redo').toEqual(data(before));
  });

  // ─── DB-73..75 options ───

  test('DB-73 create an option from a select cell (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r2', 's');
      await page.keyboard.type('Waiting');
      await page.keyboard.press('Enter');
      await closeEditor(page);
      await park(page);
    });

    const made = optionsOf(after, 's').find(o => o.label === 'Waiting');

    expect(made).toBeDefined();
    expect(valuesOf(after, 'r2').s).toBe(made?.id);
  });

  test('DB-73 create an option from a multi-select cell (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r2', 'm');
      await page.keyboard.type('Green');
      await page.keyboard.press('Enter');
      await closeEditor(page);
      await park(page);
    });

    expect(optionsOf(after, 'm').map(o => o.label)).toContain('Green');
  });

  test('DB-73 create an option on the row page (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r2');
    await fence(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await peekValue(page, 's').click();
      await expect(cellEditor(page)).toBeVisible();
      await page.keyboard.type('Waiting');
      await page.keyboard.press('Enter');
      await expect(cellEditor(page)).toHaveCount(0);
    }, { via: 'api' });

    expect(optionsOf(after, 's').map(o => o.label)).toContain('Waiting');
  });

  const optionMenu = async (page: Page, optionId: string): Promise<Locator> => {
    await cellEditor(page).locator(`[data-blok-database-select-option="${optionId}"]`).hover();
    await cellEditor(page).locator(`[data-blok-database-select-option="${optionId}"] [data-blok-database-select-option-menu]`).click();
    const panel = page.locator(`[data-blok-database-option-panel="${optionId}"]`);

    await expect(panel).toBeVisible();

    return panel;
  };

  test('DB-74 rename an option from the cell (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 's');
      const panel = await optionMenu(page, 'o1');
      const name = panel.getByRole('textbox', { name: 'Option name' });

      await name.fill('Later');
      await name.press('Enter');
      await closeEditor(page);
      await park(page);
    });

    expect(optionsOf(after, 's').find(o => o.id === 'o1')?.label).toBe('Later');
  });

  test('DB-74 recolor an option from the cell (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 's');
      const panel = await optionMenu(page, 'o1');

      await panel.locator('[data-blok-database-option-color="purple"]').click();
      await closeEditor(page);
      await park(page);
    });

    expect(optionsOf(after, 's').find(o => o.id === 'o1')?.color).toBe('purple');
  });

  test('DB-74 recolor an option on the row page (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r1');
    await fence(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await peekValue(page, 's').click();
      await expect(cellEditor(page)).toBeVisible();
      const panel = await optionMenu(page, 'o1');

      await panel.locator('[data-blok-database-option-color="purple"]').click();
      await closeEditor(page);
    }, { via: 'api' });

    expect(optionsOf(after, 's').find(o => o.id === 'o1')?.color).toBe('purple');
  });

  test('DB-75 delete a select option empties its rows (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 's');
      const panel = await optionMenu(page, 'o1');

      await panel.locator('[data-blok-database-option-delete]').click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await closeEditor(page);
      await park(page);
    });

    expect(optionsOf(after, 's').map(o => o.id)).toEqual(['o2']);
    expect(valuesOf(after, 'r1').s ?? null).toBeNull();
  });

  test('DB-75 delete a multi-select option keeps the rest of each list in order (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    const { after } = await expectExactUndoE2E(page, async () => {
      await openCell(page, 'r1', 'm');
      const panel = await optionMenu(page, 'm1');

      await panel.locator('[data-blok-database-option-delete]').click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await closeEditor(page);
      await park(page);
    });

    expect(valuesOf(after, 'r1').m).toEqual(['m2']);
  });

  test('DB-75 delete an option on the row page (database-row-page)', async ({ page }) => {
    await mountExact(page, top(DB([TABLE({ openPagesIn: 'side' }), BOARD({ position: 'a1' })])));
    await openRowPage(page, 'r1');
    await fence(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await peekValue(page, 's').click();
      await expect(cellEditor(page)).toBeVisible();
      const panel = await optionMenu(page, 'o1');

      await panel.locator('[data-blok-database-option-delete]').click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await closeEditor(page);
    }, { via: 'api' });

    expect(optionsOf(after, 's').map(o => o.id)).toEqual(['o2']);
  });

  // ─── DB-76..80 board groups ───

  const boardDoc = (): B[] => top(DB([BOARD(), TABLE({ position: 'a1' })]));

  test('DB-76 board: + New group adds an option column (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-database-add-column]').first().click();
      await page.getByPlaceholder('New group').fill('Review');
      await page.getByPlaceholder('New group').press('Enter');
      await park(page);
    });

    expect(optionsOf(after, 's').map(o => o.label)).toContain('Review');
  });

  test('DB-77 board: rename a column from its pill (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoE2E(page, async () => {
      await column(page, 'o1').locator('[data-blok-database-column-title]').click();
      const input = page.getByRole('textbox', { name: 'Rename column' });

      await input.fill('Backlog');
      await input.press('Enter');
      await park(page);
    });

    expect(optionsOf(after, 's').find(o => o.id === 'o1')?.label).toBe('Backlog');
  });

  test('DB-78 board: recolor a group from its menu (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoE2E(page, async () => {
      await column(page, 'o1').hover();
      await column(page, 'o1').locator('[data-blok-database-column-menu]').click();
      await page.getByRole('menuitem', { name: 'Blue', exact: true }).click();
      await park(page);
    });

    expect(optionsOf(after, 's').find(o => o.id === 'o1')?.color).toBe('blue');
  });

  test('DB-79 board: drag a select column before another, no groupOrder (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTo(page, column(page, 'o2').locator('[data-blok-database-column-count]'), column(page, 'o1'));
    }, { via: 'api' });

    const order = optionsOf(after, 's').map(o => o.id);
    const positions = Object.fromEntries((optionsOf(after, 's') as Array<Option & { position: string }>).map(o => [o.id, o.position]));

    expect(order).toContain('o2');
    expect(positions.o2 < positions.o1).toBe(true);
  });

  test('DB-79 board: drag a select column with a per-view groupOrder (top)', async ({ page }) => {
    await mountExact(page, top(DB([BOARD({ groupOrder: { o1: 'a0', o2: 'a1' } }), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTo(page, column(page, 'o2').locator('[data-blok-database-column-count]'), column(page, 'o1'));
    }, { via: 'api' });

    const order = viewOf(after, 'bv')?.groupOrder as Record<string, string>;

    expect(order.o2 < order.o1).toBe(true);
  });

  test('DB-80 board: drag a Status column (top)', async ({ page }) => {
    const groups = [
      { id: 'todo', kind: 'todo', name: 'To-do', color: 'gray', position: 'a0' },
      { id: 'inProgress', kind: 'inProgress', name: 'In progress', color: 'blue', position: 'a1' },
      { id: 'complete', kind: 'complete', name: 'Complete', color: 'green', position: 'a2' },
    ];
    const schema = [
      { id: 't', name: 'Name', type: 'title', position: 'a0' },
      {
        id: 'st', name: 'Status', type: 'status', position: 'a1', status: { groups },
        config: { options: [
          { id: 's1', label: 'Not started', groupId: 'todo', position: 'a0' },
          { id: 's2', label: 'In progress', color: 'blue', groupId: 'inProgress', position: 'a1' },
          { id: 's3', label: 'Done', color: 'green', groupId: 'complete', position: 'a2' },
        ] },
      },
    ];
    const blocks: B[] = [
      P('c1', 'first'),
      { id: 'db', type: 'database', data: { title: 'Tasks', schema, views: [view('bv', 'board', 'a0', { groupBy: 'st' })], activeViewId: 'bv' }, content: ['r1', 'r2'] },
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', st: 's1' }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', st: 's3' }, position: 'a1' } },
      OUT,
    ];

    await mountExact(page, blocks);

    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTo(page, column(page, 's3').locator('[data-blok-database-column-count]'), column(page, 's1'));
    }, { via: 'api' });

    expect(viewOf(after, 'bv')?.groupOrder).toBeDefined();
    expect((viewOf(after, 'bv')?.groupSettings as { sort?: string } | undefined)?.sort).toBe('manual');
  });

  // ─── DB-95 Escape on a fresh row ───

  test('DB-95 Escape on an untouched new row deletes it (top)', async ({ page }) => {
    await mountExact(page, top(DB()));
    await page.locator('[data-blok-database-table-add-row]').first().click();
    await pause(page, 300);
    await fence(page);
    const added = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.filter(b => b.type === 'database-row').length);

    expect(added, 'the "+ New" row was added').toBe(3);

    const { after } = await expectExactBeyondPick(page, async () => {
      await page.keyboard.press('Escape');
    });

    expect(rowIds(after)).toEqual(['r1', 'r2']);
  });

  // Add + Escape leave the document as it was, so the harness cannot run it: the steps are checked by hand.
  test('DB-95 Escape on a fresh row, then two undos: the row is back, then the add is gone (top)', async ({ page }) => {
    await mountExact(page, top(DB()));
    const rows = async (): Promise<string[]> => rowIds(await snapshotExact(page));

    await page.locator('[data-blok-database-table-add-row]').first().click();
    await pause(page);
    await page.keyboard.press('Escape');
    await pause(page);
    expect(await rows()).toEqual(['r1', 'r2']);

    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);
    const back = await rows();

    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);

    expect(back, 'the first undo brings the fresh row back').toHaveLength(3);
    expect(await rows(), 'the second undo removes the add').toEqual(['r1', 'r2']);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });

  // ─── Chromium checks of jsdom reds ───

  test('DB-88 board: add a card in a column, then click away (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoE2E(page, async () => {
      await column(page, 'o1').hover();
      await column(page, 'o1').locator('[data-blok-database-add-card]').click();
      await pause(page, 300);
      await park(page);
    });

    expect(rowIds(after)).toHaveLength(3);
  });

  test('DB-89 list: add a row, then click away (top)', async ({ page }) => {
    await mountExact(page, top(DB([view('l', 'list', 'a0'), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-database-add-row]').first().click();
      await pause(page, 300);
      await park(page);
    });

    expect(rowIds(after)).toHaveLength(3);
  });

  test('DB-88 board: add a card and undo with its title still open (top)', async ({ page }) => {
    await mountExact(page, boardDoc());

    const { after } = await expectExactUndoDataRedo(page, async () => {
      await column(page, 'o1').hover();
      await column(page, 'o1').locator('[data-blok-database-add-card]').click();
    });

    expect(rowIds(after)).toHaveLength(3);
  });

  test('DB-89 list: add a row and undo with its title still open (top)', async ({ page }) => {
    await mountExact(page, top(DB([view('l', 'list', 'a0'), TABLE({ position: 'a1' })])));

    const { after } = await expectExactUndoDataRedo(page, async () => {
      await page.locator('[data-blok-database-add-row]').first().click();
    });

    expect(rowIds(after)).toHaveLength(3);
  });

  test('DB-92 toolbar New with the default template copies its body (top)', async ({ page }) => {
    const schema = SCHEMA();

    (schema[0]).defaultTemplateId = 'tpl';
    const blocks = top(DB(undefined, schema));
    const db = blocks.find(b => b.id === 'db');

    db?.content?.push('tpl');
    blocks.splice(blocks.length - 1, 0,
      { id: 'tpl', type: 'database-row', parent: 'db', content: ['tb'], data: { properties: { t: 'Task', s: 'o2' }, position: 'a2', template: true } },
      P('tb', 'template body', 'tpl'));
    await mountExact(page, blocks);

    // New opens the row page and redo does not; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndoE2E(page, async () => {
      await callTool(page, 'db', 'newRow');
    }, { via: 'api', dataOnly: true });

    expect(JSON.stringify(after.saved).split('template body').length - 1).toBe(2);
  });

  test('DB-92 New from a specific template (top)', async ({ page }) => {
    const blocks = top(DB());
    const db = blocks.find(b => b.id === 'db');

    db?.content?.push('tpl');
    blocks.splice(blocks.length - 1, 0,
      { id: 'tpl', type: 'database-row', parent: 'db', content: ['tb'], data: { properties: { t: 'Task', s: 'o2' }, position: 'a2', template: true } },
      P('tb', 'template body', 'tpl'));
    await mountExact(page, blocks);

    // New opens the row page and redo does not; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndoE2E(page, async () => {
      await callTool(page, 'db', 'newFromTemplate', 'tpl');
    }, { via: 'api', dataOnly: true });

    expect(JSON.stringify(after.saved).split('template body').length - 1).toBe(2);
  });

  test('DB-91 map: drop a pin (top)', async ({ page }) => {
    const schema = [...SCHEMA(), { id: 'pl', name: 'Place', type: 'place', position: 'a5' }];

    await mountExact(page, top(DB([view('mp', 'map', 'a0', { mapBy: 'pl' }), TABLE({ position: 'a1' })], schema)));

    // The pin opens the row page; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndoE2E(page, async () => {
      await callTool(page, 'db', 'addMapPin', 'mp', { lng: 2.35, lat: 48.85 });
    }, { via: 'api', dataOnly: true });

    expect(JSON.stringify(after.saved)).toContain('48.85');
  });

  test('DB-92 toolbar New opens the new row; undo through the API (top)', async ({ page }) => {
    await mountExact(page, top(DB()));

    // New opens the row page and redo does not; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndoE2E(page, async () => {
      await callTool(page, 'db', 'newRow');
    }, { via: 'api', dataOnly: true });

    expect(rowIds(after)).toHaveLength(3);
  });

  // Notion (notion-run2 case 5): a submitted answer is not an undo step; Cmd+Z leaves it.
  for (const anonymous of [false, true]) {
    test(`DB-91 form: a submitted${anonymous ? ' anonymous' : ''} answer is not an undo step (top)`, async ({ page }) => {
      await mountExact(page, top(DB([view('f', 'form', 'a0', { form: anonymous ? { anonymous: true } : {} }), TABLE({ position: 'a1' })])));

      await callTool(page, 'db', 'submitForm', 'f', { t: 'Answer' });
      await pause(page);
      const after = await snapshotExact(page);

      expect(rowIds(after)).toHaveLength(3);
      expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'the submit left an undo step').toBe(false);
      await page.evaluate(() => window.blokInstance?.history.undo());
      await pause(page, 300);
      const undone = await snapshotExact(page);

      expect(undone.saved, 'undo: saved').toEqual(after.saved);
      expect(undone.model, 'undo: model').toEqual(after.model);
    });
  }

  test('DB-93 add a sub-item: one undo leaves no link to it in the parent (top)', async ({ page }) => {
    await mountExact(page, top(DB()));
    await callTool(page, 'db', 'setSubItemsEnabled', true);
    await fence(page);

    // The parent stays expanded after undo: view state, which Notion keeps out of undo (notion-run case 9).
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await callTool(page, 'db', 'addSubItem', 'r1');
    }, { via: 'api', freshLoad: false, dataOnly: true });

    expect(rowIds(after)).toHaveLength(3);
    expect(rowIds(before)).toHaveLength(2);
  });
});
