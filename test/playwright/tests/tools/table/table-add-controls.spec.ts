 
// spec: specs/table-tool-test-plan.md
// seed: test/playwright/tests/tools/table.spec.ts

import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { savedAsHtml } from '../../helpers/saved-as-html';
import { BLOK_INTERFACE_SELECTOR } from '../../../../../src/components/constants';

const HOLDER_ID = 'blok';
const TABLE_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="table"]`;
const CELL_SELECTOR = '[data-blok-table-cell]';

/**
 * Assert a bounding box is non-null and return it with narrowed type.
 * Replaces conditional guards (`if (!box) throw`) to satisfy playwright/no-conditional-in-test.
 */
const assertBoundingBox = (
  box: { x: number; y: number; width: number; height: number } | null,
  label: string
): { x: number; y: number; width: number; height: number } => {
  expect(box, `${label} should have a bounding box`).toBeTruthy();

  return box as { x: number; y: number; width: number; height: number };
};

/**
 * Hover near the right edge of the table so the add-column button becomes visible.
 * The add-col button uses proximity-based visibility (within 40px of the right edge).
 */
const hoverNearRightEdge = async (
  page: Page,
  tableLocator: ReturnType<Page['locator']>
): Promise<void> => {
  const tableBox = assertBoundingBox(await tableLocator.boundingBox(), 'Table for right-edge hover');

  await page.mouse.move(
    tableBox.x + tableBox.width - 10,
    tableBox.y + tableBox.height / 2
  );
};

/**
 * Hover near the bottom edge of the table so the add-row button becomes visible.
 * The add-row button uses proximity-based visibility (within 40px of the bottom edge).
 */
const hoverNearBottomEdge = async (
  page: Page,
  tableLocator: ReturnType<Page['locator']>
): Promise<void> => {
  const tableBox = assertBoundingBox(await tableLocator.boundingBox(), 'Table for bottom-edge hover');

  await page.mouse.move(
    tableBox.x + tableBox.width / 2,
    tableBox.y + tableBox.height - 10
  );
};

type SerializableToolConfig = {
  className?: string;
  config?: Record<string, unknown>;
};

type CreateBlokOptions = {
  data?: OutputData;
  tools?: Record<string, SerializableToolConfig>;
};

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    container.style.border = '1px dotted #388AE5';

    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, options: CreateBlokOptions = {}): Promise<void> => {
  const { data = null, tools = {} } = options;

  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  const serializedTools = Object.entries(tools).map(([name, tool]) => ({
    name,
    className: tool.className ?? null,
    config: tool.config ?? {},
  }));

  await page.evaluate(
    async ({ holder, data: initialData, serializedTools: toolsConfig }) => {
      const blokConfig: Record<string, unknown> = {
        holder: holder,
      };

      if (initialData) {
        blokConfig.data = initialData;
      }

      if (toolsConfig.length > 0) {
        const resolvedTools = toolsConfig.reduce<
          Record<string, { class: unknown } & Record<string, unknown>>
        >((accumulator, { name, className, config }) => {
          let toolClass: unknown = null;

          if (className) {
            // Handle dot notation (e.g., 'Blok.Header')
            toolClass = className.split('.').reduce(
              (obj: unknown, key: string) => (obj as Record<string, unknown>)?.[key],
              window
            ) ?? null;
          }

          if (!toolClass) {
            throw new Error(`Tool "${name}" is not available globally`);
          }

          return {
            ...accumulator,
            [name]: {
              class: toolClass,
              ...config,
            },
          };
        }, {});

        blokConfig.tools = resolvedTools;
      }

      const blok = new window.Blok(blokConfig);

      window.blokInstance = blok;
      await blok.isReady;
    },
    {
      holder: HOLDER_ID,
      data,
      serializedTools,
    }
  );
};

const defaultTools: Record<string, SerializableToolConfig> = {
  table: {
    className: 'Blok.Table',
  },
};

const createTable2x2 = async (page: Page): Promise<void> => {
  await createBlok(page, {
    tools: defaultTools,
    data: {
      blocks: [
        {
          type: 'table',
          data: {
            withHeadings: false,
            content: [['A', 'B'], ['C', 'D']],
          },
        },
      ],
    },
  });
};

test.describe('Add Row and Column Controls', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('Add-row button becomes visible on hover near the bottom edge', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover within 40px of bottom edge to trigger proximity-based add-row button visibility
    await hoverNearBottomEdge(page, table);

    // 3. Verify data-blok-table-add-row is visible
    const addRowBtn = page.locator('[data-blok-table-add-row]');

    await expect(addRowBtn).toBeVisible();
  });

  test('Clicking the add-row button appends a new empty row', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near bottom edge to reveal the add-row button
    await hoverNearBottomEdge(page, table);

    const addRowBtn = page.locator('[data-blok-table-add-row]');

    await expect(addRowBtn).toBeVisible();

    // 3. Click the add-row button
    await addRowBtn.click();

    // 4. Verify a third row is added with empty cells
    const rows = page.locator('[data-blok-table-row]');

    await expect(rows).toHaveCount(3);

    const newRow = rows.nth(2);
    const newRowCells = newRow.locator(CELL_SELECTOR);

    await expect(newRowCells).toHaveCount(2);
  });

  test('Add-column button becomes visible on hover near the right edge', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover within 40px of the right edge to trigger proximity-based add-col button visibility
    await hoverNearRightEdge(page, table);

    // 3. Verify data-blok-table-add-col is visible
    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addColBtn).toBeVisible();
  });

  test('Clicking the add-column button appends a new empty column', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near right edge to reveal the add-column button
    await hoverNearRightEdge(page, table);

    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addColBtn).toBeVisible();

    // 3. Click the add-column button
    await addColBtn.click();

    // 4. Verify each row now has 3 cells
    const rows = page.locator('[data-blok-table-row]');

    await expect(rows).toHaveCount(2);

    const firstRow = rows.nth(0);

    await expect(firstRow.locator(CELL_SELECTOR)).toHaveCount(3);

    const secondRow = rows.nth(1);

    await expect(secondRow.locator(CELL_SELECTOR)).toHaveCount(3);
  });

  test('Dragging the add-row button downward adds multiple rows', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near bottom edge to reveal the add-row button
    await hoverNearBottomEdge(page, table);

    const addRowBtn = page.locator('[data-blok-table-add-row]');

    await expect(addRowBtn).toBeVisible();

    const addRowBox = assertBoundingBox(await addRowBtn.boundingBox(), 'Add-row button');
    const startX = addRowBox.x + addRowBox.width / 2;
    const startY = addRowBox.y + addRowBox.height / 2;

    // Measure a row height to know how far to drag
     
    const firstRowBox = assertBoundingBox(
      await page.locator('[data-blok-table-row] >> nth=0').boundingBox(),
      'First row'
    );
    const rowHeight = firstRowBox.height;

    // 3. Press and hold the pointer on the add-row button, drag downward by two row heights
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, startY + rowHeight * 2, { steps: 10 });
    await page.mouse.up();

    // 4. Verify two new rows are appended to the table (total 4 rows)
    const rows = page.locator('[data-blok-table-row]');

    await expect(rows).toHaveCount(4);
  });

  test('Dragging the add-column button rightward adds multiple columns', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near right edge to reveal the add-column button
    await hoverNearRightEdge(page, table);

    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addColBtn).toBeVisible();

    const addColBox = assertBoundingBox(await addColBtn.boundingBox(), 'Add-col button');
    const startX = addColBox.x + addColBox.width / 2;
    const startY = addColBox.y + addColBox.height / 2;

    // 3. Press and hold the pointer on the add-column button, drag rightward.
    // Notion adds a column per 120px after a 30px dead zone (036ed58ff5): 210px adds two.
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 210, startY, { steps: 10 });
    await page.mouse.up();

    // 4. Verify two new columns are appended (each row now has 4 cells)
    const firstRow = page.locator('[data-blok-table-row] >> nth=0');

    await expect(firstRow.locator(CELL_SELECTOR)).toHaveCount(4);
  });

  test('Dragging add-column button leftward removes empty columns that were added', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near right edge to reveal the add-column button
    await hoverNearRightEdge(page, table);

    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addColBtn).toBeVisible();

    const addColBox = assertBoundingBox(await addColBtn.boundingBox(), 'Add-col button');
    const startX = addColBox.x + addColBox.width / 2;
    const startY = addColBox.y + addColBox.height / 2;

    // Measure a column width to know how far to drag
     
    const firstCellBox = assertBoundingBox(
      await page.locator(`${CELL_SELECTOR} >> nth=0`).boundingBox(),
      'First cell'
    );
    const colWidth = firstCellBox.width;

    // 3. Drag rightward to add two columns, then drag leftward past original position
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    // Drag rightward by two column widths to add two columns
    await page.mouse.move(startX + colWidth * 2, startY, { steps: 10 });
    // Drag leftward past the original position to remove the newly added empty columns
    await page.mouse.move(startX - colWidth, startY, { steps: 10 });
    await page.mouse.up();

    // 4. Verify the newly added columns are removed — back to original 2 columns
    const firstRow = page.locator('[data-blok-table-row] >> nth=0');

    await expect(firstRow.locator(CELL_SELECTOR)).toHaveCount(2);
  });

  test('The add-column button stays on the grid edge and adds a column per 120px after 30px while dragging', async ({ page }) => {
    // Explicit widths keep the table inside its container, so nothing scrolls.
    await createBlok(page, {
      tools: defaultTools,
      data: {
        blocks: [
          {
            type: 'table',
            data: { withHeadings: false, colWidths: [120, 120], content: [['A', 'B'], ['C', 'D']] },
          },
        ],
      },
    });

    const table = page.locator(TABLE_SELECTOR);

    await hoverNearRightEdge(page, table);

    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addColBtn).toBeVisible();

    const box = assertBoundingBox(await addColBtn.boundingBox(), 'Add-col button');
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const measure = (): Promise<{ gridWidth: number; gridRight: number; buttonLeft: number }> => page.evaluate(() => {
      const grid = document.querySelector('[data-blok-tool="table"] table');
      const button = document.querySelector('[data-blok-table-add-col]');
      const gridRect = grid?.getBoundingClientRect();
      const buttonRect = button?.getBoundingClientRect();

      return { gridWidth: gridRect?.width ?? 0, gridRight: gridRect?.right ?? 0, buttonLeft: buttonRect?.left ?? 0 };
    });
    const start = await measure();
    const positions: Array<{ travel: number; growth: number; gap: number }> = [];

    await page.mouse.move(startX, startY);
    await page.mouse.down();

    for (const travel of [70, 150, 230, 160, 90, 20]) {
      await page.mouse.move(startX + travel, startY, { steps: 4 });

      const now = await measure();

      positions.push({ travel, growth: now.gridWidth - start.gridWidth, gap: now.buttonLeft - now.gridRight });
    }

    await page.mouse.up();

    // Notion's steps (036ed58ff5): a column per 120px after 30px. A new column is as wide as the 120px ones.
    positions.forEach(({ travel, growth, gap }) => {
      expect(Math.abs(growth - Math.max(0, Math.ceil((travel - 30) / 120)) * 120), `growth after ${travel}px`).toBeLessThanOrEqual(1);
      expect(Math.abs(gap - (start.buttonLeft - start.gridRight)), `button gap after ${travel}px`).toBeLessThanOrEqual(1);
    });
  });

  test('The size readout sits where Notion puts it while a bar is dragged', async ({ page }) => {
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);
    const readout = page.locator('[data-blok-interface="tooltip"]');
    const measure = (axis: 'row' | 'col'): Promise<{ bar: DOMRect; readout: DOMRect }> => page.evaluate((k) => {
      const bar = document.querySelector(`[data-blok-table-add-${k}] > div`)?.getBoundingClientRect() ?? new DOMRect();
      const tip = document.querySelector('[data-blok-interface="tooltip"]')?.getBoundingClientRect() ?? new DOMRect();

      return { bar: bar.toJSON() as DOMRect, readout: tip.toJSON() as DOMRect };
    }, axis);

    await hoverNearBottomEdge(page, table);
    const rowBox = assertBoundingBox(await page.locator('[data-blok-table-add-row]').boundingBox(), 'Add-row button');

    await page.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2 + 50, { steps: 6 });
    await expect(readout).toHaveText(/\d+ × \d+/);
    const row = await measure('row');

    await page.mouse.up();

    // Notion (r9-audit-media): the readout's top 6px under the bar's 1px ring, centred on the bar.
    expect(row.readout.top - row.bar.bottom).toBeCloseTo(7, 0);
    expect(row.readout.left + row.readout.width / 2).toBeCloseTo(row.bar.left + row.bar.width / 2, 0);

    await hoverNearRightEdge(page, table);
    const colBox = assertBoundingBox(await page.locator('[data-blok-table-add-col]').boundingBox(), 'Add-col button');

    await page.mouse.move(colBox.x + colBox.width / 2, colBox.y + colBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(colBox.x + colBox.width / 2 + 60, colBox.y + colBox.height / 2, { steps: 6 });
    await expect(readout).toHaveText(/\d+ × \d+/);
    const col = await measure('col');

    await page.mouse.up();

    // Notion: 6px under the ring, its centre 4px before the bar's.
    expect(col.readout.top - col.bar.bottom).toBeCloseTo(7, 0);
    expect(col.readout.left + col.readout.width / 2).toBeCloseTo(col.bar.left + col.bar.width / 2 - 4, 0);
  });

  test('Add controls are absent in read-only mode', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    // 2. Toggle read-only mode via readOnly.toggle()
    await page.evaluate(async () => {
      await window.blokInstance?.readOnly.toggle();
    });

    // 3. Verify neither the add-row nor the add-column buttons exist in the DOM
    const addRowBtn = page.locator('[data-blok-table-add-row]');
    const addColBtn = page.locator('[data-blok-table-add-col]');

    await expect(addRowBtn).toHaveCount(0);
    await expect(addColBtn).toHaveCount(0);
  });

  test('New row data is saved and editable', async ({ page }) => {
    // 1. Initialize editor with a 2x2 table
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);

    // 2. Hover near bottom edge and click the add-row button
    await hoverNearBottomEdge(page, table);

    const addRowBtn = page.locator('[data-blok-table-add-row]');

    await expect(addRowBtn).toBeVisible();
    await addRowBtn.click();

    // 3. Click into the first cell of the new row and type 'NewContent'
    await page.evaluate(() => {
      const rows = document.querySelectorAll('[data-blok-table-row]');
      const newRow = rows[2];
      const cell = newRow.querySelector('[data-blok-table-cell]');
      const editable = cell?.querySelector('[contenteditable="true"]') as HTMLElement | null;

      editable?.focus();
      editable?.click();
    });
    await page.keyboard.type('NewContent');

    // 4. Call save() and verify saved output
    const savedData = savedAsHtml(await page.evaluate(async () => {
      return window.blokInstance?.save();
    }));

    const tableBlock = savedData?.blocks.find((b: { type: string }) => b.type === 'table');

     
    const content = tableBlock?.data.content as { blocks: string[] }[][];

    // 5. Verify saved data content array has 3 rows
    expect(content).toHaveLength(3);

    // Third row's first cell should reference a paragraph block
    const newCellBlockId = content[2][0].blocks[0];

    expect(newCellBlockId).toBeDefined();

    // Find the paragraph block and verify it contains 'NewContent'
    const cellParagraph = savedData?.blocks.find(
      (b: { id?: string }) => b.id === newCellBlockId
    );

    expect((cellParagraph as unknown as { data: { text: string } })?.data.text).toBe('NewContent');
  });

  test('Add-row button appears when approaching from below the table', async ({ page }) => {
    // Regression: hovering from outside (below) the table should reveal the add-row button.
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);
    const tableBox = assertBoundingBox(await table.boundingBox(), 'Table');
    const addRowBtn = page.locator('[data-blok-table-add-row]');

    // 1. Confirm button starts hidden (opacity 0)
    await expect(addRowBtn).toHaveCSS('opacity', '0');

    // 2. Move cursor well below the table (outside any hover zone)
    await page.mouse.move(
      tableBox.x + tableBox.width / 2,
      tableBox.y + tableBox.height + 200
    );

    // 3. Still hidden after moving outside
    await expect(addRowBtn).toHaveCSS('opacity', '0');

    // 4. Move cursor upward into the hover zone below the table
    //    (within 40px of the grid's bottom edge, but below the wrapper box)
    await page.mouse.move(
      tableBox.x + tableBox.width / 2,
      tableBox.y + tableBox.height + 15,
      { steps: 5 }
    );

    // 5. The add-row button should become visible (opacity 1)
    await expect(addRowBtn).toHaveCSS('opacity', '1');
  });

  test('Add-column button appears when approaching from the right of the table', async ({ page }) => {
    // Regression: hovering from outside (right) the table should reveal the add-column button.
    await createTable2x2(page);

    const table = page.locator(TABLE_SELECTOR);
    const tableBox = assertBoundingBox(await table.boundingBox(), 'Table');
    const addColBtn = page.locator('[data-blok-table-add-col]');

    // 1. Confirm button starts hidden (opacity 0)
    await expect(addColBtn).toHaveCSS('opacity', '0');

    // 2. Move cursor well to the right of the table (outside any hover zone)
    await page.mouse.move(
      tableBox.x + tableBox.width + 200,
      tableBox.y + tableBox.height / 2
    );

    // 3. Still hidden after moving outside
    await expect(addColBtn).toHaveCSS('opacity', '0');

    // 4. Move cursor leftward into the table — stopping just inside the right edge
    await page.mouse.move(
      tableBox.x + tableBox.width - 5,
      tableBox.y + tableBox.height / 2,
      { steps: 5 }
    );

    // 5. The add-column button should become visible (opacity 1)
    await expect(addColBtn).toHaveCSS('opacity', '1');
  });
});
