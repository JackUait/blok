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

  test.describe('the cell menu Alignment pad', () => {
    const PAD = '[data-blok-table-placement-pad]';
    const SHEET = '[data-blok-table-placement-sheet]';
    const BAR = '[data-blok-table-placement-bar]';
    const NAME = '[data-blok-table-placement-name]';

    /** Opens the cell menu on a cell and its Alignment submenu. */
    const openAlignment = async (page: Page, row: number, col: number): Promise<void> => {
      const cellBox = await getCell(page, row, col).boundingBox();

      if (cellBox === null) {
        throw new Error('no cell');
      }

      await page.mouse.click(cellBox.x + cellBox.width / 2, cellBox.y + 4);

      const pill = page.locator('[data-blok-table-selection-pill]');

      await expect(pill).toBeVisible();
      await pill.click();

      const alignment = page.locator('[data-blok-testid="popover-item"][data-blok-item-name="cellPlacement"]');

      await expect(alignment).toHaveText('Alignment');
      await alignment.hover();
      await expect(page.locator(PAD)).toBeVisible();
      // The submenu's open animation must finish before anything is measured.
      await expect.poll(async () => page.locator(PAD).evaluate(pad => pad.getAnimations({ subtree: false }).length
        + (pad.closest('[data-blok-popover-container]')?.getAnimations().length ?? 0))).toBe(0);
    };

    const box = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
      const rect = await page.locator(selector).first().boundingBox();

      if (rect === null) {
        throw new Error(`no box for ${selector}`);
      }

      return rect;
    };

    /** Presses the sheet's centre and moves the pointer to a point given as a share of the pad. */
    const dragSheetTo = async (page: Page, shareX: number, shareY: number): Promise<void> => {
      const sheet = await box(page, SHEET);
      const pad = await box(page, PAD);

      await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
      await page.mouse.down();
      await page.mouse.move(pad.x + pad.width * shareX, pad.y + pad.height * shareY, { steps: 6 });
    };

    const placementOf = (page: Page, row: number, col: number): Promise<string | null> =>
      getCell(page, row, col).locator('[data-blok-table-cell-blocks]').getAttribute('data-blok-cell-placement');

    const savedPlacement = async (page: Page, row: number, col: number): Promise<string | undefined> => {
      const saved = await page.evaluate(async () => {
        if (!window.blokInstance) {
          throw new Error('blokInstance is not initialized');
        }

        return window.blokInstance.save();
      });
      const content = (saved.blocks[0].data as { content: Array<Array<string | { placement?: string }>> }).content;
      const cell = content[row][col];

      return typeof cell === 'string' ? undefined : cell.placement;
    };

    test('a cell with spare height gets the nine-spot pad, built to the picked design', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      await openAlignment(page, 1, 0);

      const pad = await box(page, PAD);
      const sheet = await box(page, SHEET);
      const name = await box(page, NAME);
      const card = await box(page, '[data-blok-popover-container]:has([data-blok-table-placement-pad])');

      await expect(page.locator(PAD)).toHaveAttribute('data-blok-table-placement-axes', 'both');
      expect(card.width).toBeCloseTo(232, 0);
      expect([pad.width, pad.height]).toEqual([216, 132]);
      expect(pad.x - card.x).toBeCloseTo(8, 0);
      expect(card.x + card.width - pad.x - pad.width).toBeCloseTo(8, 0);
      expect(pad.y - card.y).toBeCloseTo(12, 0);
      // Top left: the sheet rests 6px inside the pad's 1px line.
      expect([sheet.width, sheet.height]).toEqual([76, 43]);
      expect(sheet.x - pad.x).toBeCloseTo(7, 0);
      expect(sheet.y - pad.y).toBeCloseTo(7, 0);
      expect(name.y - pad.y - pad.height).toBeCloseTo(4, 0);
      expect(name.height).toBeCloseTo(28, 0);
      expect(card.y + card.height - name.y - name.height).toBeCloseTo(4, 0);
      await expect(page.locator(NAME)).toHaveText('Top left');

      const bars = await page.locator(BAR).evaluateAll(nodes => nodes.map((node) => {
        const rect = node.getBoundingClientRect();

        return [rect.width, rect.height];
      }));

      expect(bars).toEqual([[40, 3], [26, 3], [34, 3]]);

      const textStart = await page.locator(NAME).evaluate((node) => {
        const range = document.createRange();

        range.selectNodeContents(node);

        return range.getBoundingClientRect().left;
      });

      expect(textStart - card.x).toBeCloseTo(12, 0);
    });

    test('dragging the sheet shows the spot in the cell, and letting go saves it in one undo step', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      await openAlignment(page, 1, 0);

      const restLook = await page.locator(SHEET).evaluate(node => [getComputedStyle(node).backgroundColor, getComputedStyle(node).boxShadow]);

      await expect(page.locator(SHEET)).toHaveCSS('cursor', 'grab');
      await dragSheetTo(page, 0.95, 0.95);

      // Held: shown in the cell, not saved yet.
      await expect(page.locator(NAME)).toHaveText('Bottom right');
      expect(await placementOf(page, 1, 0)).toBe('bottom-right');
      expect(await savedPlacement(page, 1, 0)).toBeUndefined();
      await expect(page.locator(PAD)).toHaveCSS('cursor', 'grabbing');
      await expect(page.locator(SHEET)).toHaveCSS('cursor', 'grabbing');

      // The held sheet turns gray; its shadow stays as it was.
      await expect.poll(async () => page.locator(SHEET).evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(restLook[0]);
      await expect(page.locator(SHEET)).toHaveCSS('box-shadow', restLook[1]);

      await page.mouse.up();

      expect(await placementOf(page, 1, 0)).toBe('bottom-right');
      expect(await savedPlacement(page, 1, 0)).toBe('bottom-right');
      await expect(page.locator(PAD)).toHaveCSS('cursor', 'pointer');
      await expect.poll(async () => page.locator(SHEET).evaluate(node => getComputedStyle(node).backgroundColor)).toBe(restLook[0]);

      // The sheet lands on the bottom-right spot, and the menu stays open.
      await expect.poll(async () => {
        const pad = await box(page, PAD);
        const sheet = await box(page, SHEET);

        return [Math.round(pad.x + pad.width - sheet.x - sheet.width), Math.round(pad.y + pad.height - sheet.y - sheet.height)];
      }).toEqual([7, 7]);

      // The bars end up on the sheet's right side.
      await expect.poll(async () => page.locator(BAR).evaluateAll((nodes) => {
        const sheetRight = nodes[0].parentElement?.getBoundingClientRect().right ?? 0;

        return nodes.map(node => Math.round(sheetRight - node.getBoundingClientRect().right));
      })).toEqual([10, 10, 10]);

      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.blokInstance?.history.undo());

      await expect.poll(async () => savedPlacement(page, 1, 0)).toBeUndefined();
    });

    test('the lines of the cell move together', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      // The middle column's first row: one line, shorter than its row.
      await openAlignment(page, 1, 0);
      await dragSheetTo(page, 0.95, 0.95);

      const flights = await getCell(page, 1, 0).locator('[data-blok-table-cell-blocks]').evaluate(container =>
        Array.from(container.children).map((block) => {
          const [flight] = block.getAnimations();
          const timing = flight?.effect?.getComputedTiming();

          return { count: block.getAnimations().length, duration: timing?.duration, delay: timing?.delay, easing: timing?.easing };
        }));

      await page.mouse.up();

      expect(flights.length).toBeGreaterThan(0);
      for (const flight of flights) {
        expect(flight).toEqual({ count: 1, duration: 240, delay: 0, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
    });

    test('the tallest cell of a row gets one row: left, center and right only', async ({ page }) => {
      await createPlacedTable(page, 'bottom-left');
      await openAlignment(page, 1, 1);

      const pad = await box(page, PAD);

      await expect(page.locator(PAD)).toHaveAttribute('data-blok-table-placement-axes', 'horizontal');
      expect([pad.width, pad.height]).toEqual([216, 57]);
      await expect(page.locator(NAME)).toHaveText('Left');

      // Far below the pad: the sheet only slides sideways.
      await dragSheetTo(page, 0.95, 4);
      await expect(page.locator(NAME)).toHaveText('Right');

      const sheet = await box(page, SHEET);

      expect(sheet.y - pad.y).toBeCloseTo(7, 0);
      await page.mouse.up();

      // The saved row is kept.
      expect(await savedPlacement(page, 1, 1)).toBe('bottom-right');
    });

    test('closing the menu mid-drag puts the saved alignment back', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      await openAlignment(page, 1, 0);
      await dragSheetTo(page, 0.5, 0.95);

      expect(await placementOf(page, 1, 0)).toBe('bottom-center');

      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.locator(PAD)).toHaveCount(0);
      await page.mouse.up();

      expect(await placementOf(page, 1, 0)).toBeNull();
      expect(await savedPlacement(page, 1, 0)).toBeUndefined();
    });

    test('a press on the empty pad sends the sheet there', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      await openAlignment(page, 1, 0);

      const pad = await box(page, PAD);

      await page.mouse.click(pad.x + pad.width / 2, pad.y + pad.height - 6);

      await expect(page.locator(NAME)).toHaveText('Bottom center');
      expect(await savedPlacement(page, 1, 0)).toBe('bottom-center');
    });

    test('arrow keys move the sheet one spot and save it', async ({ page }) => {
      await createPlacedTable(page, 'top-left');
      await openAlignment(page, 1, 0);

      await page.locator(PAD).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator(NAME)).toHaveText('Top center');
      await page.keyboard.press('ArrowDown');
      await expect(page.locator(NAME)).toHaveText('Center');

      expect(await savedPlacement(page, 1, 0)).toBe('middle-center');
      // The menu is still open on the pad.
      await expect(page.locator(PAD)).toBeFocused();
    });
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
