// spec: specs/table-tool-test-plan.md (Drag-to-Reorder Rows and Columns)
// seed: test/playwright/tests/tools/table.spec.ts

import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { countStyled } from '../../helpers/style-trace';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { BLOK_INTERFACE_SELECTOR } from '../../../../../src/components/constants';

const HOLDER_ID = 'blok';
const TABLE_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="table"]`;
const COL_GRIP_SELECTOR = '[data-blok-table-grip-col]';
const ROW_GRIP_SELECTOR = '[data-blok-table-grip-row]';
const ADD_ROW_SELECTOR = '[data-blok-table-add-row]';
const ADD_COL_SELECTOR = '[data-blok-table-add-col]';

/**
 * Assert a bounding box is non-null and return it with narrowed type.
 */
const assertBoundingBox = (
  box: { x: number; y: number; width: number; height: number } | null,
  label: string
): { x: number; y: number; width: number; height: number } => {
  expect(box, `${label} should have a bounding box`).toBeTruthy();
  return box as { x: number; y: number; width: number; height: number };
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

/**
 * Returns a locator for a specific cell in the table grid.
 */
const getCell = (page: Page, row: number, col: number): ReturnType<Page['locator']> =>
  page.locator(`${TABLE_SELECTOR} >> [data-blok-table-row] >> nth=${row}`)
    .locator(`[data-blok-table-cell] >> nth=${col}`);

test.describe('Drag-to-Reorder Rows and Columns', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('Dragging a row grip reorders rows', async ({ page }) => {
    await createBlok(page, {
      tools: defaultTools,
      data: {
        blocks: [
          {
            type: 'table',
            data: {
              withHeadings: false,
              content: [['R1C1', 'R1C2'], ['R2C1', 'R2C2'], ['R3C1', 'R3C2']],
            },
          },
        ],
      },
    });

    // Click first cell to reveal grips
    const firstCell = getCell(page, 0, 0);

    await firstCell.click();

    // Wait for row grip to appear
     
    const rowGrip = page.locator(ROW_GRIP_SELECTOR).first();

    await expect(rowGrip).toBeVisible({ timeout: 2000 });

    // Get bounding boxes for drag
    const gripBox = assertBoundingBox(await rowGrip.boundingBox(), 'Row grip');
    const row1Cell = getCell(page, 1, 0);
    const row1Box = assertBoundingBox(await row1Cell.boundingBox(), 'Row 1 cell');

    // Drag row 0 grip into row 1: moving down drops after the row under the pointer (Notion)
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      gripBox.x + gripBox.width / 2,
      row1Box.y + row1Box.height / 2,
      { steps: 10 }
    );
    await page.mouse.up();

    // After drag, R1C1 should have moved to row 1 position
    // Row 0 should now contain R2C1 content
    const cellAtRow0 = getCell(page, 0, 0);

    await expect(cellAtRow0).toContainText('R2C1');

    const cellAtRow1 = getCell(page, 1, 0);

    await expect(cellAtRow1).toContainText('R1C1');
  });

  test('A row grip drag restyles far fewer elements than the table holds', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await createBlok(page, {
      tools: defaultTools,
      data: {
        blocks: [{ type: 'table', data: { withHeadings: false, content: Array.from({ length: 40 }, () => Array.from({ length: 30 }, () => '')) } }],
      },
    });
    const elements = await page.locator(TABLE_SELECTOR).evaluate(table => table.querySelectorAll('*').length);

    await getCell(page, 2, 0).click();
    const rowGrip = page.locator(ROW_GRIP_SELECTOR).nth(2);

    await expect(rowGrip).toBeVisible({ timeout: 2000 });
    const gripBox = assertBoundingBox(await rowGrip.boundingBox(), 'Row grip');
    const x = gripBox.x + gripBox.width / 2;
    const y = gripBox.y + gripBox.height / 2;

    await page.mouse.move(x, y);
    const styled = await countStyled(page, async () => {
      await page.mouse.down();
      // Out past the drag threshold and back, so the row lands where it was.
      await page.mouse.move(x, y + 30, { steps: 3 });
      await page.mouse.move(x, y, { steps: 3 });
      await page.mouse.up();
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    });

    // An inherited style written on the grid restyles every cell at drag start and end.
    expect(styled).toBeLessThan(elements);
  });

  test('Dragging a column grip reorders columns', async ({ page }) => {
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

    // Click first cell to reveal grips
    const firstCell = getCell(page, 0, 0);

    await firstCell.click();

    // Wait for column grip to appear
     
    const colGrip = page.locator(COL_GRIP_SELECTOR).first();

    await expect(colGrip).toBeVisible({ timeout: 2000 });

    // Get bounding boxes for drag
    const gripBox = assertBoundingBox(await colGrip.boundingBox(), 'Column grip');
    const col1Cell = getCell(page, 0, 1);
    const col1Box = assertBoundingBox(await col1Cell.boundingBox(), 'Column 1 cell');

    // Drag column 0 grip right past column 1
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      col1Box.x + col1Box.width + 10,
      gripBox.y + gripBox.height / 2,
      { steps: 10 }
    );
    await page.mouse.up();

    // After drag, columns should be swapped
    // Row 0: B, A instead of A, B
    const cellAt00 = getCell(page, 0, 0);

    await expect(cellAt00).toContainText('B');

    const cellAt01 = getCell(page, 0, 1);

    await expect(cellAt01).toContainText('A');
  });

  test('Add controls are hidden during grip drag', async ({ page }) => {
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

    // Click first cell to show grips
    const firstCell = getCell(page, 0, 0);

    await firstCell.click();

     
    const rowGrip = page.locator(ROW_GRIP_SELECTOR).first();

    await expect(rowGrip).toBeVisible({ timeout: 2000 });

    const gripBox = assertBoundingBox(await rowGrip.boundingBox(), 'Row grip');

    // Start dragging
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      gripBox.x + gripBox.width / 2,
      gripBox.y + gripBox.height / 2 + 50,
      { steps: 5 }
    );

    // While dragging, add controls should not be visible (either hidden or removed from DOM)
    await expect(page.locator(ADD_ROW_SELECTOR)).not.toBeVisible();
    await expect(page.locator(ADD_COL_SELECTOR)).not.toBeVisible();

    await page.mouse.up();
  });

  test('Resize is disabled during grip drag', async ({ page }) => {
    await createBlok(page, {
      tools: defaultTools,
      data: {
        blocks: [
          {
            type: 'table',
            data: {
              withHeadings: false,
              content: [['A', 'B'], ['C', 'D']],
              colWidths: [200, 200],
            },
          },
        ],
      },
    });

    // Get initial column width
    const initialWidth = await page.evaluate(() => {
      const cell = document.querySelector('[data-blok-table-cell]');

      return cell ? (cell as HTMLElement).getBoundingClientRect().width : 0;
    });

    // Click first cell to show grips
    const firstCell = getCell(page, 0, 0);

    await firstCell.click();

     
    const rowGrip = page.locator(ROW_GRIP_SELECTOR).first();

    await expect(rowGrip).toBeVisible({ timeout: 2000 });

    const gripBox = assertBoundingBox(await rowGrip.boundingBox(), 'Row grip');

    // Start a grip drag
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      gripBox.x + gripBox.width / 2,
      gripBox.y + gripBox.height / 2 + 30,
      { steps: 5 }
    );
    await page.mouse.up();

    // Verify column widths are unchanged after drag
    const finalWidth = await page.evaluate(() => {
      const cell = document.querySelector('[data-blok-table-cell]');

      return cell ? (cell as HTMLElement).getBoundingClientRect().width : 0;
    });

    expect(finalWidth).toBeCloseTo(initialWidth, 0);
  });
});

test.describe('After a row or column drop, with the pointer still (Notion)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await createBlok(page, {
      tools: defaultTools,
      data: {
        blocks: [{
          type: 'table',
          data: {
            withHeadings: true,
            colWidths: [120, 120, 120],
            content: [['Col A', 'Col B', 'Col C'], ['a1', 'b1', 'c1'], ['a2', 'b2', 'c2'], ['a3', 'b3', 'c3']],
          },
        }],
      },
    });
  });

  /** Hover `from`, press its grip, carry it to `to`, release, and keep the pointer there. */
  const dropGrip = async (page: Page, grip: string, from: { row: number; col: number }, to: { x: number; y: number }): Promise<void> => {
    const cell = assertBoundingBox(await getCell(page, from.row, from.col).boundingBox(), 'source cell');

    await page.mouse.move(cell.x + 30, cell.y + 15, { steps: 4 });
    const handle = page.locator(grip);

    await expect(handle).toHaveAttribute('data-blok-table-grip-visible', '');
    const box = assertBoundingBox(await handle.boundingBox(), 'grip');

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
  };

  test('a row dropped near the bottom edge shows the add-row bar and the cell\'s column grip, and no pill', async ({ page }) => {
    const target = assertBoundingBox(await getCell(page, 3, 0).boundingBox(), 'a3');

    await dropGrip(page, `${ROW_GRIP_SELECTOR}[data-blok-table-grip-row="1"]`, { row: 1, col: 0 }, { x: target.x + 30, y: target.y + target.height * 0.75 });

    // Notion: the bar is there at full strength in the first frame after the release, with no fade.
    const firstFrame = await page.evaluate(() => new Promise<string>((resolve) => {
      requestAnimationFrame(() => resolve(getComputedStyle(document.querySelector('[data-blok-table-add-row]') ?? document.body).opacity));
    }));

    expect(firstFrame).toBe('1');
    await expect(getCell(page, 3, 0)).toContainText('a1');
    await expect(page.locator(ADD_ROW_SELECTOR)).toHaveCSS('opacity', '1');
    await expect(page.locator(`${COL_GRIP_SELECTOR}[data-blok-table-grip-col="0"]`)).toHaveAttribute('data-blok-table-grip-visible', '');
    await expect(page.locator('[data-blok-table-selection-overlay]')).toBeVisible();
    await expect(page.locator('[data-blok-table-selection-pill]')).toHaveCount(0);
  });

  test('a column dropped near the end edge shows the add-column bar and no hint for the hidden full screen button', async ({ page }) => {
    const target = assertBoundingBox(await getCell(page, 0, 2).boundingBox(), 'Col C');

    await dropGrip(page, `${COL_GRIP_SELECTOR}[data-blok-table-grip-col="0"]`, { row: 0, col: 0 }, { x: target.x + target.width * 0.75, y: target.y + 15 });

    await expect(getCell(page, 0, 2)).toContainText('Col A');
    await expect(page.locator(ADD_COL_SELECTOR)).toHaveCSS('opacity', '1');
    await expect(page.locator(`${ROW_GRIP_SELECTOR}[data-blok-table-grip-row="0"]`)).toHaveAttribute('data-blok-table-grip-visible', '');
    // Past the 500ms hint delay: a hint shows only for a control the pointer can see.
    await page.evaluate(() => new Promise<void>((resolve) => {
      setTimeout(resolve, 900);
    }));
    await expect(page.getByText('Open in full screen')).toBeHidden();
  });
});
