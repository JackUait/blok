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
  direction?: 'ltr' | 'rtl';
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
  const { data = null, tools = {}, direction } = options;

  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  const serializedTools = Object.entries(tools).map(([name, tool]) => ({
    name,
    className: tool.className ?? null,
    config: tool.config ?? {},
  }));

  await page.evaluate(
    async ({ holder, data: initialData, serializedTools: toolsConfig, dir }) => {
      const blokConfig: Record<string, unknown> = {
        holder: holder,
      };

      if (dir !== undefined) {
        blokConfig.i18n = { direction: dir };
      }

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
      dir: direction,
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
const createPlacedTable = async (page: Page, placement: string, direction?: 'ltr' | 'rtl'): Promise<void> => {
  const texts = ['B2', 'a much longer paragraph that has to wrap across several lines inside this cell', '3rd'];
  const children = texts.map((text, i) => ({ id: `p${i}`, type: 'paragraph', data: { text }, parent: 't' }));

  await createBlok(page, {
    tools: defaultTools,
    direction,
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

  const NINE = ['Top left', 'Top center', 'Top right', 'Middle left', 'Center', 'Middle right', 'Bottom left', 'Bottom center', 'Bottom right'];

  /** Opens the cell menu on (row, col) and hovers Alignment until its nine rows show. */
  const openAlignment = async (page: Page, row: number, col: number): Promise<ReturnType<Page['locator']>> => {
    const cell = getCell(page, row, col);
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

    await expect(rows).toHaveCount(9);

    return rows;
  };

  const savedPlacement = async (page: Page, row: number, col: number): Promise<string | undefined> => {
    const saved = await page.evaluate(async () => {
      if (!window.blokInstance) {
        throw new Error('blokInstance is not initialized');
      }

      return window.blokInstance.save();
    });

    return (saved.blocks[0].data as { content: Array<Array<{ placement?: string }>> }).content[row][col].placement;
  };

  test('the Alignment submenu sets any of the nine spots, three across, beside the cell menu', async ({ page }) => {
    await createPlacedTable(page, 'middle-right');

    const rows = await openAlignment(page, 1, 1);

    await expect(rows).toHaveText(NINE);
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map(animation => animation.finished)));

    // Three rows of three: each row of the grid shares a top, each column shares a left.
    const boxes = await rows.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON() as DOMRect));

    for (let i = 0; i < 9; i++) {
      expect(Math.abs(boxes[i].top - boxes[i - (i % 3)].top)).toBeLessThan(1);
      expect(Math.abs(boxes[i].left - boxes[i % 3].left)).toBeLessThan(1);
    }
    expect(boxes[1].left).toBeGreaterThan(boxes[0].right - 1);
    expect(boxes[3].top).toBeGreaterThan(boxes[0].bottom - 1);

    // The outer columns sit 4px in from the card on both sides.
    const card = await rows.first().evaluate(item => item.closest('[data-blok-popover-container]')?.getBoundingClientRect().toJSON() as DOMRect);

    expect(Math.abs(boxes[0].left - card.left - 4)).toBeLessThan(0.5);
    expect(Math.abs(card.right - boxes[2].right - 4)).toBeLessThan(0.5);

    // It opens to the right of the cell menu, not under it.
    const menuBox = await page.locator('[data-blok-testid="popover-item"][data-blok-item-name="cellPlacement"]').boundingBox();

    expect(boxes[0].left).toBeGreaterThan((menuBox?.x ?? 0) + (menuBox?.width ?? 0));

    // The saved spot is marked by a neutral plate, with the ink of the other rows.
    const current = rows.nth(5);

    await expect(current).toHaveAttribute('aria-checked', 'true');
    const look = await rows.evaluateAll(items => items.map((item) => {
      const style = getComputedStyle(item);

      return { bg: style.backgroundColor, ink: style.color };
    }));
    const [r, g, b] = (look[5].bg.match(/[\d.]+/g) ?? []).map(Number);

    expect(look[5].bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(16);
    expect(look[5].ink).toBe(look[0].ink);

    await rows.nth(7).click();

    await expect(getCell(page, 1, 1).locator('[data-blok-table-cell-blocks]')).toHaveAttribute('data-blok-cell-placement', 'bottom-center');
    expect(await savedPlacement(page, 1, 1)).toBe('bottom-center');

    // The Alignment row's own icon is the picked spot's icon.
    const again = await openAlignment(page, 1, 1);
    const iconOf = (item: Element): string | undefined => item.querySelector('svg')?.outerHTML;
    const rowIcon = await page.locator('[data-blok-testid="popover-item"][data-blok-item-name="cellPlacement"]').evaluate(iconOf);

    expect(rowIcon).toBeDefined();
    expect(rowIcon).toBe(await again.nth(7).evaluate(iconOf));

    // Top left is the default and saves as no placement.
    await again.nth(0).click();
    await expect(getCell(page, 1, 1).locator('[data-blok-table-cell-blocks]')).not.toHaveAttribute('data-blok-cell-placement', /./);
    expect(await savedPlacement(page, 1, 1)).toBeUndefined();
  });

  test('arrow keys move around the nine spots as a grid', async ({ page }) => {
    await createPlacedTable(page, 'top-left');

    const cellBox = await getCell(page, 1, 0).boundingBox();

    await page.mouse.click((cellBox?.x ?? 0) + (cellBox?.width ?? 0) / 2, (cellBox?.y ?? 0) + 4);
    await page.locator('[data-blok-table-selection-pill]').click();
    // The caret stays in the cell after a pointer open, and the cell keeps the arrows; move it out.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    const focused = page.locator('[data-blok-testid="popover-item"][data-blok-focused="true"]');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(focused).toHaveText('Alignment');
    await page.keyboard.press('ArrowRight');

    const rows = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"]');
    const spot = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"][data-blok-focused="true"]');

    await expect(rows).toHaveCount(9);
    await expect(spot).toHaveText('Top left');
    await page.keyboard.press('ArrowRight');
    await expect(spot).toHaveText('Top center');
    await page.keyboard.press('ArrowDown');
    await expect(spot).toHaveText('Center');
    await page.keyboard.press('ArrowDown');
    await expect(spot).toHaveText('Bottom center');
    await page.keyboard.press('ArrowDown');
    await expect(spot).toHaveText('Bottom center');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(spot).toHaveText('Bottom right');
    await page.keyboard.press('ArrowUp');
    await expect(spot).toHaveText('Middle right');
    await page.keyboard.press('Enter');

    await expect(getCell(page, 1, 0).locator('[data-blok-table-cell-blocks]')).toHaveAttribute('data-blok-cell-placement', 'middle-right');
    await expect(rows).toHaveCount(0);
  });

  test('Left from the first column goes back to the cell menu', async ({ page }) => {
    await createPlacedTable(page, 'top-left');

    const cellBox = await getCell(page, 1, 0).boundingBox();

    await page.mouse.click((cellBox?.x ?? 0) + (cellBox?.width ?? 0) / 2, (cellBox?.y ?? 0) + 4);
    await page.locator('[data-blok-table-selection-pill]').click();
    // The caret stays in the cell after a pointer open, and the cell keeps the arrows; move it out.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');

    const rows = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"]');

    await expect(rows).toHaveCount(9);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(rows).toHaveCount(9);
    await page.keyboard.press('ArrowLeft');
    await expect(rows).toHaveCount(0);
    await expect(page.locator('[data-blok-testid="popover-item"][data-blok-focused="true"]')).toHaveText('Alignment');
  });

  test('a pick is one undo step', async ({ page }) => {
    await createPlacedTable(page, 'top-left');

    const rows = await openAlignment(page, 1, 0);

    await rows.nth(8).click();
    const blocks = getCell(page, 1, 0).locator('[data-blok-table-cell-blocks]');

    await expect(blocks).toHaveAttribute('data-blok-cell-placement', 'bottom-right');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect(blocks).not.toHaveAttribute('data-blok-cell-placement', /./);
  });

  test('in an RTL editor each spot sits in the column its name says', async ({ page }) => {
    await createPlacedTable(page, 'top-right', 'rtl');

    const rows = await openAlignment(page, 1, 1);

    await page.evaluate(() => Promise.allSettled(document.getAnimations().map(animation => animation.finished)));
    const spots = await rows.evaluateAll(items => items.map(item => ({
      name: item.textContent?.trim() ?? '',
      x: item.getBoundingClientRect().left,
      y: item.getBoundingClientRect().top,
    })));
    const at = (name: string): { x: number; y: number } => {
      const spot = spots.find(entry => entry.name === name);

      if (spot === undefined) {
        throw new Error(`no ${name}`);
      }

      return spot;
    };

    for (const row of [['Top left', 'Top center', 'Top right'], ['Middle left', 'Center', 'Middle right'], ['Bottom left', 'Bottom center', 'Bottom right']]) {
      expect(at(row[0]).x).toBeLessThan(at(row[1]).x);
      expect(at(row[1]).x).toBeLessThan(at(row[2]).x);
      expect(Math.abs(at(row[0]).y - at(row[2]).y)).toBeLessThan(1);
    }
    // Saved right is the grid's end, which an RTL table shows on the left.
    await expect(rows.filter({ hasText: 'Top left' })).toHaveAttribute('aria-checked', 'true');
  });

  test('in an RTL editor the arrows move the way they point', async ({ page }) => {
    await createPlacedTable(page, 'top-left', 'rtl');

    const cellBox = await getCell(page, 1, 0).boundingBox();

    await page.mouse.click((cellBox?.x ?? 0) + (cellBox?.width ?? 0) / 2, (cellBox?.y ?? 0) + 4);
    await page.locator('[data-blok-table-selection-pill]').click();
    // The caret stays in the cell after a pointer open, and the cell keeps the arrows; move it out.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowLeft');

    const rows = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"]');
    const spot = page.locator('[data-blok-testid="popover-item"][data-blok-item-name^="cellPlacement-"][data-blok-focused="true"]');

    await expect(rows).toHaveCount(9);
    await expect(spot).toHaveText('Top right');
    await page.keyboard.press('ArrowLeft');
    await expect(spot).toHaveText('Top center');
    await page.keyboard.press('ArrowRight');
    await expect(spot).toHaveText('Top right');
    await page.keyboard.press('ArrowRight');
    await expect(rows).toHaveCount(0);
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
