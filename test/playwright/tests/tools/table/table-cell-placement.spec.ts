// spec: Cell Placement via Pill Popover
// seed: test/playwright/tests/tools/table/table-cell-color.spec.ts

import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { BLOK_INTERFACE_SELECTOR } from '../../../../../src/components/constants';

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

const HOLDER_ID = 'blok';
const TABLE_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="table"]`;

/**
 * Returns a locator for a specific cell in the table grid.
 */
const getCell = (page: Page, row: number, col: number): ReturnType<Page['locator']> =>
  page
    .locator(`${TABLE_SELECTOR} >> [data-blok-table-row] >> nth=${row}`)
    .locator(`[data-blok-table-cell] >> nth=${col}`);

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
            // Handle dot notation (e.g., 'Blok.Table')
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
  paragraph: {
    className: 'Blok.Paragraph',
  },
};

/**
 * A 3x3 table whose cell (1,1) holds three paragraphs and the given placement.
 */
const createPlacedTable = async (page: Page, placement: string): Promise<void> => {
  const texts = ['B2', 'a much longer paragraph that has to wrap across several lines inside this cell', '3rd'];
  const children = texts.map((text, i) => ({ id: `p${i}`, type: 'paragraph', data: { text }, parent: 't' }));

  await createBlok(page, {
    tools: defaultTools,
    data: {
      blocks: [
        {
          id: 't',
          type: 'table',
          data: {
            withHeadings: false,
            content: [
              ['A1', 'B1', 'C1'],
              ['A2', { blocks: children.map(child => child.id), placement }, 'C2'],
              ['A3', 'B3', 'C3'],
            ],
          },
          content: children.map(child => child.id),
        },
        ...children,
      ],
    },
  });

  await expect(page.locator(TABLE_SELECTOR)).toBeVisible();
};

test.describe('Cell Placement', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test.afterEach(async ({ page }) => {
    await resetBlok(page);
  });

  for (const [placement, edge] of [['top-right', 'right'], ['middle-center', 'center']] as const) {
    test(`${placement} aligns every line of a wrapped paragraph, not just its box`, async ({ page }) => {
      await createPlacedTable(page, placement);

      const cell = getCell(page, 1, 1);

      const lines = await cell.evaluate((element, side) => {
        const wrapped = Array.from(element.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
          .find(editable => (editable.textContent ?? '').startsWith('a much longer'));

        if (wrapped === undefined) {
          return null;
        }

        const range = document.createRange();

        range.selectNodeContents(wrapped);
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0);
        const box = wrapped.getBoundingClientRect();

        return {
          count: new Set(rects.map(rect => Math.round(rect.top))).size,
          offsets: rects.map(rect => side === 'right'
            ? Math.round(box.right - rect.right)
            : Math.round((rect.left + rect.right) / 2 - (box.left + box.right) / 2)),
        };
      }, edge);

      expect(lines).not.toBeNull();
      expect(lines?.count).toBeGreaterThan(1);
      for (const offset of lines?.offsets ?? []) {
        expect(Math.abs(offset)).toBeLessThanOrEqual(1);
      }
    });
  }

  test('the cell menu Alignment rows are Left, Center and Right, and keep a saved top, middle or bottom', async ({ page }) => {
    await createPlacedTable(page, 'bottom-left');

    const cell = getCell(page, 1, 0);
    const cellBox = await cell.boundingBox();

    expect(cellBox).not.toBeNull();
    await page.mouse.click((cellBox?.x ?? 0) + (cellBox?.width ?? 0) / 2, (cellBox?.y ?? 0) + 4);

    const pill = page.locator('[data-blok-table-selection-pill]');

    await expect(pill).toBeVisible();
    await pill.click();

    const alignment = page.locator('[data-blok-testid="popover-item"][data-blok-item-name="cellPlacement"]');

    await expect(alignment).toHaveText('Alignment');
    await alignment.hover();

    const rows = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"]');

    await expect(rows).toHaveText(['Left', 'Center', 'Right']);
    await rows.nth(2).click();

    await expect(cell.locator('[data-blok-table-cell-blocks]')).toHaveAttribute('data-blok-cell-placement', 'top-right');

    // The Alignment row's own icon is the picked side's icon.
    await expect(pill).toBeVisible();
    await pill.click();
    await alignment.hover();
    await expect(rows).toHaveCount(3);
    const iconOf = (item: Element): string | undefined => item.querySelector('svg')?.outerHTML;
    const rowIcon = await alignment.evaluate(iconOf);

    expect(rowIcon).toBeDefined();
    expect(rowIcon).toBe(await rows.nth(2).evaluate(iconOf));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // A cell an older client saved as bottom-left keeps its bottom.
    const placed = getCell(page, 1, 1);
    const placedBox = await placed.boundingBox();

    await page.mouse.click((placedBox?.x ?? 0) + (placedBox?.width ?? 0) / 2, (placedBox?.y ?? 0) + 4);
    await expect(pill).toBeVisible();
    await pill.click();
    await alignment.hover();
    await expect(rows).toHaveCount(3);
    await rows.nth(1).click();

    await expect(placed.locator('[data-blok-table-cell-blocks]')).toHaveAttribute('data-blok-cell-placement', 'bottom-center');

    const saved = await page.evaluate(async () => {
      if (!window.blokInstance) {
        throw new Error('blokInstance is not initialized');
      }

      return window.blokInstance.save();
    });
    const content = (saved.blocks[0].data as { content: Array<Array<{ placement?: string }>> }).content;

    expect(content[1][0].placement).toBe('top-right');
    expect(content[1][1].placement).toBe('bottom-center');
  });

  test('placement persists through save', async ({ page }) => {
    await createPlacedTable(page, 'middle-center');

    // Save and verify the placement is in the saved data
    const savedData = await page.evaluate(async () => {
      if (!window.blokInstance) {
        throw new Error('blokInstance is not initialized');
      }

      return window.blokInstance.save();
    });

    const tableBlock = savedData.blocks[0];

    expect(tableBlock.type).toBe('table');

    type CellData = { placement?: string; blocks?: string[] };
    const content = (tableBlock.data as { content: CellData[][] }).content;
    const cell11 = content[1][1];

    expect(cell11).toHaveProperty('placement');
    expect(cell11.placement).toBe('middle-center');
  });
});
