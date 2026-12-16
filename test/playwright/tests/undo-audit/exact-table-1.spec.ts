import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

/**
 * Area TABLE, part 1, real gestures: column resize, add buttons, the corner,
 * full screen, grip menus. Each must undo to the exact document. The jsdom
 * half is test/unit/undo-audit/exact-table-1.test.ts.
 */

type B = { id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Ctx = 'top' | 'toggle' | 'callout' | 'column' | 'tab';

const P = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const OUT = P('out', 'outside');

/** `inner` (its roots get the container as parent) inside the container `ctx`. */
const inCtx = (ctx: Ctx, inner: B[]): B[] => {
  const roots = inner.filter(b => b.parent === undefined).map(b => b.id);
  const inBox = inner.map(b => (b.parent === undefined ? { ...b, parent: 'box' } : b));

  switch (ctx) {
    case 'top':
      return [P('before', 'before'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: roots }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: roots }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: roots },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: roots },
        ...inBox,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

/** A rows x cols table `tbl` whose cells hold c<r><c> paragraphs; `empty` cells hold an empty one. */
const table = (rows: number, cols: number, extra: Record<string, unknown> = {}, empty: (r: number, c: number) => boolean = () => false): B[] => {
  const ids = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => `c${r}${c}`));
  const content = ids.map(row => row.map(id => ({ blocks: [id] })));

  return [
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content, ...extra }, content: ids.flat() },
    ...ids.flatMap((row, r) => row.map((id, c) => P(id, empty(r, c) ? '' : `R${r}C${c}`, 'tbl'))),
  ];
};

const T = (page: Page): Locator => page.locator('[data-blok-id="tbl"]');

const cell = (page: Page, row: number, col: number): Locator =>
  T(page).locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`).first();

const box = async (locator: Locator, what: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await locator.boundingBox();

  if (b === null) {
    throw new Error(`${what} has no box`);
  }

  return b;
};

const rowCount = (page: Page): Promise<number> => T(page).locator('[data-blok-table-row]').count();
const colCount = (page: Page): Promise<number> => T(page).locator('[data-blok-table-row]').first().locator('[data-blok-table-cell]').count();

const dragFrom = async (page: Page, x: number, y: number, dx: number, dy: number): Promise<void> => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
};

const centre = async (locator: Locator, what: string): Promise<{ x: number; y: number }> => {
  const b = await box(locator, what);

  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

const resizeHandle = (page: Page, col: number): Locator => T(page).locator(`[data-blok-table-resize][data-col="${col}"]`);

const hoverCell = async (page: Page, row: number, col: number): Promise<void> => {
  await cell(page, row, col).hover();
  await pause(page, 200);
};

const addButton = async (page: Page, axis: 'row' | 'col'): Promise<Locator> => {
  const rows = await rowCount(page);
  const cols = await colCount(page);

  await hoverCell(page, rows - 1, cols - 1);
  const btn = T(page).locator(`[data-blok-table-add-${axis}]`);

  await expect(btn).toBeVisible();

  return btn;
};

/**
 * Moves the real mouse onto a visible part of `locator` (its centre first, then
 * other spots) and returns the first point where the pointer lands on it.
 */
const hitCentre = async (page: Page, locator: Locator, what: string): Promise<{ x: number; y: number }> => {
  const b = await box(locator, what);
  const seen: string[] = [];

  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.5, 0.25], [0.25, 0.25], [0.75, 0.5], [0.5, 0.75]]) {
    const at = { x: b.x + b.width * fx, y: b.y + b.height * fy };

    await page.mouse.move(at.x, at.y, { steps: 4 });
    await pause(page, 200);
    const hit = await locator.evaluate((el, p) => {
      const top = document.elementFromPoint(p.x, p.y);

      return top !== null && (el === top || el.contains(top)) ? 'hit' : (top?.outerHTML.slice(0, 100) ?? 'nothing');
    }, at);

    if (hit === 'hit') {
      return at;
    }
    seen.push(hit);
  }
  expect(seen, `${what} is under the pointer somewhere`).toEqual([]);

  return { x: 0, y: 0 };
};

const mouseClick = async (page: Page, locator: Locator, what: string): Promise<void> => {
  const at = await hitCentre(page, locator, what);

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
};

/**
 * Hover the table first: the toolbar marks a wide (scrolling) table it rides
 * with data-blok-toolbar-target and keeps it after it closes, so the before
 * snapshot must already have been taken with the pointer over the table.
 */
const hoverTable = async (page: Page): Promise<void> => {
  await hoverCell(page, 0, 0);
  await pause(page);
};

const corner = async (page: Page): Promise<Locator> => {
  const rows = await rowCount(page);
  const cols = await colCount(page);

  await hoverCell(page, rows - 1, cols - 1);
  const el = T(page).locator('[data-blok-table-corner-drag]');

  await expect(el).toBeAttached();

  return el;
};

const openGrip = async (page: Page, kind: 'row' | 'col', index: number, at: [number, number]): Promise<void> => {
  await cell(page, ...at).locator('[contenteditable="true"]').first().click();
  const grip = T(page).locator(`[data-blok-table-grip-${kind}="${index}"]`);

  await expect(grip).toBeVisible();
  await grip.click();
  await expect(page.locator('[data-blok-item-name^="table-"]').first()).toBeVisible();
};

const savedJson = (snap: { saved: unknown }): string => JSON.stringify(snap.saved);
const tableData = (snap: { saved: unknown }): Record<string, unknown> =>
  ((snap.saved as Array<{ id: string; data: Record<string, unknown> }>).find(b => b.id === 'tbl')?.data ?? {});

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

/** Hover the table until its ⋮⋮ shows, click it, and wait for the table's own menu. */
const openTableMenu = async (page: Page): Promise<void> => {
  const b = await box(T(page).locator('[data-blok-element-content]').first(), 'table');

  for (const [fx, fy] of [[0.02, 0.1], [0.5, 0.5], [0.1, 0.05], [0.9, 0.5]]) {
    await page.mouse.move(b.x + b.width * fx, b.y + Math.min(b.height * fy, b.height - 2));
    const handle = page.locator(HANDLE);

    if (!(await handle.isVisible())) {
      continue;
    }
    await handle.click();
    await expect(page.locator(TUNES_POPOVER)).toBeVisible();
    if (await page.locator(`${TUNES_POPOVER} [data-blok-item-name="table-heading-row"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  throw new Error('could not open the table block menu');
};

const tune = (page: Page, name: string): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-item-name="${name}"]`);

test.describe('TABLE part 1 (e2e): table edits undo exactly', () => {
  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-1 insert a table from the slash menu (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, [P('p', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="p"] [contenteditable="true"]').click();
        await page.keyboard.type('/table');
        await pause(page, 300);
        await page.keyboard.press('Enter');
        await expect(page.getByRole('table')).toBeVisible();
      });

      expect(savedJson(after)).toContain('"type":"table"');
    });
  }

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-4 block menu Header row switch, real click (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTableMenu(page);
        await tune(page, 'table-heading-row').click();
        await pause(page, 300);
        await page.keyboard.press('Escape');
      }, { via: 'api' });

      expect(tableData(after).withHeadings).toBe(true);
    });

    test(`TABLE-8 block menu Full width, real click (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTableMenu(page);
        // Blok's own rows sit under More options (selection lab RULES M7).
        await page.locator('[data-blok-testid="block-tunes-popover"] [data-blok-item-name="more-options"]').click();
        await tune(page, 'table-full-width').click();
      }, { via: 'api' });

      expect(tableData(after).stretched).toBe(true);
    });
  }

  for (const ctx of ['top', 'column', 'toggle'] as Ctx[]) {
    test(`TABLE-10 drag a column resize handle on a pixel table (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2, { colWidths: [180, 180] })));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await hoverCell(page, 0, 0);
        const at = await hitCentre(page, resizeHandle(page, 0), 'resize handle');

        await dragFrom(page, at.x, at.y, 60, 0);
      }, { via: 'api' });

      expect(tableData(after).colWidths).not.toEqual([180, 180]);
    });
  }

  for (const ctx of ['top', 'column'] as Ctx[]) {
    test(`TABLE-11 drag the first resize handle on a percent table (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await hoverCell(page, 0, 0);
        const at = await hitCentre(page, resizeHandle(page, 0), 'resize handle');

        await dragFrom(page, at.x, at.y, 40, 0);
      }, { via: 'api' });

      expect(Array.isArray(tableData(after).colWidths)).toBe(true);
    });
  }

  test('TABLE-12 click without drag on a resize handle of a percent table', async ({ page }) => {
    const click = async (): Promise<void> => {
      const at = await hitCentre(page, resizeHandle(page, 0), 'resize handle');

      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.move(at.x, at.y + 200);
    };

    // Probe first: does a bare click write at all?
    await mountExact(page, table(2, 2));
    await hoverTable(page);
    const probeBefore = await snapshotExact(page);

    await click();
    await pause(page);
    const writes = JSON.stringify((await snapshotExact(page)).saved) !== JSON.stringify(probeBefore.saved);

    test.info().annotations.push({ type: 'branch', description: writes ? 'the click writes colWidths' : 'the click writes nothing' });

    await mountExact(page, table(2, 2));
    await hoverTable(page);
    if (!writes) {
      await click();
      await pause(page);
    }
    const noOpStep = writes ? false : await page.evaluate(() => window.blokInstance?.history.canUndo());

    expect(noOpStep, 'a no-op click left an undo step').toBe(false);
    if (!writes) {
      return;
    }
    const { after } = await expectExactUndoE2E(page, click, { via: 'api' });

    expect(Array.isArray(tableData(after).colWidths)).toBe(true);
  });

  test('TABLE-13 double-click a resize handle resets a pixel table to page width', async ({ page }) => {
    await mountExact(page, table(2, 2, { colWidths: [180, 180] }));
    await hoverTable(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await hoverCell(page, 0, 0);
      const at = await hitCentre(page, resizeHandle(page, 0), 'resize handle');

      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.down();
      await page.mouse.up();
    }, { via: 'api' });

    expect(tableData(after).colWidths).toBeUndefined();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab'] as Ctx[]) {
    test(`TABLE-14 click the add-row button (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await (await addButton(page, 'row')).click();
        await expect.poll(() => rowCount(page)).toBe(3);
      }, { via: 'api' });

      expect((tableData(after).content as unknown[]).length).toBe(3);
    });
  }

  for (const ctx of ['top', 'column', 'toggle'] as Ctx[]) {
    test(`TABLE-15 click the add-column button (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      test.info().annotations.push({ type: 'initialColWidth', description: String(tableData(await snapshotExact(page)).initialColWidth) });
      const { after } = await expectExactUndoE2E(page, async () => {
        await mouseClick(page, await addButton(page, 'col'), 'add-column button');
        await expect.poll(() => colCount(page)).toBe(3);
      }, { via: 'api' });

      expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBe(3);
    });
  }

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    test(`TABLE-17 drag the add-row button down two rows (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        const btn = await addButton(page, 'row');
        const rowH = (await box(cell(page, 1, 0), 'row')).height;
        const at = await centre(btn, 'add-row button');

        await dragFrom(page, at.x, at.y, 0, rowH * 2.5);
        await expect.poll(() => rowCount(page)).toBeGreaterThan(2);
      }, { via: 'api' });

      expect((tableData(after).content as unknown[]).length).toBeGreaterThan(2);
    });
  }

  test('TABLE-17 drag the add-row button down and back up again', async ({ page }) => {
    await mountExact(page, table(2, 2));
    const before = await snapshotExact(page);
    const btn = await addButton(page, 'row');
    const rowH = (await box(cell(page, 1, 0), 'row')).height;
    const at = await centre(btn, 'add-row button');

    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x, at.y + rowH * 2.5, { steps: 12 });
    await expect.poll(() => rowCount(page), 'rows were added mid-drag').toBeGreaterThan(2);
    await page.mouse.move(at.x, at.y, { steps: 12 });
    await page.mouse.up();
    await pause(page);
    const after = await snapshotExact(page);

    expect(after, 'a drag that nets zero rows leaves the document as it was').toEqual(before);
    // With no undo step the document already equals before.
    if (await page.evaluate(() => window.blokInstance?.history.canUndo())) {
      await page.evaluate(() => window.blokInstance?.history.undo());
      await pause(page, 300);
    }
    expect(await snapshotExact(page), 'undo of the net-zero drag').toEqual(before);
  });

  for (const ctx of ['top', 'column'] as Ctx[]) {
    test(`TABLE-18 drag the add-column button right two columns (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2)));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        const btn = await addButton(page, 'col');
        const colW = (await box(cell(page, 0, 1), 'col')).width;
        const at = await hitCentre(page, btn, 'add-col button');

        await dragFrom(page, at.x, at.y, Math.min(colW, 120) * 2.2, 0);
        await expect.poll(() => colCount(page)).toBeGreaterThan(2);
      }, { via: 'api' });

      expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBeGreaterThan(2);
    });
  }

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    test(`TABLE-19 corner drag outward adds rows and columns (${ctx})`, async ({ page }) => {
      await mountExact(page, inCtx(ctx, table(2, 2, { colWidths: [120, 120] })));
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        const at = await centre(await corner(page), 'corner');

        await dragFrom(page, at.x, at.y, 150, 50);
        await expect.poll(() => colCount(page)).toBeGreaterThan(2);
        await expect.poll(() => rowCount(page)).toBeGreaterThan(2);
      }, { via: 'api' });

      expect((tableData(after).content as unknown[]).length).toBeGreaterThan(2);
      expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBeGreaterThan(2);
    });
  }

  test('TABLE-20 corner drag inward removes the empty last row and column', async ({ page }) => {
    await mountExact(page, table(4, 4, { colWidths: [100, 100, 100, 100] }, (r, c) => r === 3 || c === 3));
    await hoverTable(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      const at = await centre(await corner(page), 'corner');
      const rowH = (await box(cell(page, 3, 0), 'row')).height;

      await dragFrom(page, at.x, at.y, -110, -rowH - 10);
      await expect.poll(() => rowCount(page)).toBe(3);
      await expect.poll(() => colCount(page)).toBe(3);
    }, { via: 'api' });

    expect((tableData(after).content as unknown[]).length).toBe(3);
    expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBe(3);
  });

  test('TABLE-21 click the corner adds one row and one column', async ({ page }) => {
    await mountExact(page, table(2, 2, { colWidths: [120, 120] }));
    await hoverTable(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await (await corner(page)).click();
      await expect.poll(() => rowCount(page)).toBe(3);
      await expect.poll(() => colCount(page)).toBe(3);
    }, { via: 'api' });

    expect((tableData(after).content as unknown[]).length).toBe(3);
    expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBe(3);
  });

  test('TABLE-22 full-screen size field grows rows and shrinks columns in one edit', async ({ page }) => {
    await mountExact(page, table(2, 3, {}, (_r, c) => c === 2));
    await hoverTable(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await T(page).getByRole('table').first().hover();
      await page.getByRole('button', { name: 'Open in full screen' }).click();
      await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
      await page.getByRole('button', { name: 'Change table size' }).click();
      await page.getByRole('spinbutton', { name: 'Columns' }).fill('2');
      await page.getByRole('spinbutton', { name: 'Rows' }).fill('4');
      await page.keyboard.press('Enter');
      await pause(page, 300);
      await page.getByRole('button', { name: 'Close full screen' }).click();
      await expect(page.getByRole('dialog', { name: 'Table' })).toBeHidden();
      await expect.poll(() => rowCount(page)).toBe(4);
    }, { via: 'api' });

    expect((tableData(after).content as unknown[]).length).toBe(4);
    expect(((tableData(after).content as unknown[][])[0] ?? []).length).toBe(2);
  });

  test('TABLE-30 Cmd/Ctrl+D in an open row grip menu duplicates the row', async ({ page }) => {
    await mountExact(page, table(2, 2));
    await hoverTable(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await openGrip(page, 'row', 0, [0, 0]);
      await page.keyboard.press('ControlOrMeta+d');
      await pause(page, 300);
      await page.keyboard.press('Escape');
    }, { via: 'api' });

    expect(savedJson(after).match(/R0C0/g)).toHaveLength(2);
  });

  const MERGED: B[] = [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [
          [{ blocks: ['m'], rowspan: 2 }, { blocks: ['b'] }],
          [{ blocks: [], mergedInto: [0, 0] }, { blocks: ['d'] }],
          [{ blocks: ['e'] }, { blocks: ['f'] }],
        ],
      },
      content: ['m', 'b', 'd', 'e', 'f'],
    },
    P('m', 'MERGED', 'tbl'), P('b', 'B', 'tbl'), P('d', 'D', 'tbl'), P('e', 'E', 'tbl'), P('f', 'F', 'tbl'),
  ];

  for (const [item, rowsAfter] of [['table-delete-row', 1], ['table-duplicate-row', 5]] as const) {
    test(`TABLE-31 merged cell grip: ${item} acts on both rows`, async ({ page }) => {
      await mountExact(page, MERGED);
      await hoverTable(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openGrip(page, 'row', 0, [0, 0]);
        await page.locator(`[data-blok-item-name="${item}"]`).last().click();
        await expect.poll(() => rowCount(page)).not.toBe(3);
      }, { via: 'api' });

      // Two rows acted on, not one: the merged grip stands for both rows it spans.
      expect((tableData(after).content as unknown[]).length).toBe(rowsAfter);
    });
  }
});
