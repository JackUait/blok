import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const SCROLL_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-table-scroll]`;
const RIGHT_HAZE_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-table-haze="right"]`;
const RESIZE_HANDLE_SELECTOR = '[data-blok-table-resize]';
const HAZE_VISIBLE_ATTR = 'data-blok-table-haze-visible';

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

    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (
  page: Page,
  options: { data: OutputData; readOnly?: boolean; direction?: 'ltr' | 'rtl' }
): Promise<void> => {
  const { data, readOnly = false, direction = 'ltr' } = options;

  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  await page.evaluate(
    async ({ holder, data: initialData, readOnly: isReadOnly, dir }) => {
      const globalScope = window as unknown as Record<string, Record<string, unknown>>;
      const tableClass = globalScope.Blok?.Table;

      if (!tableClass) {
        throw new Error('Table tool is not available globally');
      }

      const blok = new window.Blok({
        holder,
        readOnly: isReadOnly,
        data: initialData,
        i18n: { direction: dir },
        tools: {
          table: { class: tableClass as never },
        },
      });

      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, data, readOnly, dir: direction }
  );

  await page.locator(SCROLL_SELECTOR).first().waitFor();
};

/** A 3-row table with `cols` columns in fluid (percent) mode — no colWidths. */
const fluidTable = (cols: number): OutputData => ({
  blocks: [
    {
      type: 'table',
      data: {
        withHeadings: false,
        content: Array.from({ length: 3 }, (_, r) =>
          Array.from({ length: cols }, (_, c) => `r${r}c${c}`)
        ),
      },
    },
  ],
});

type ScrollMetrics = {
  clientWidth: number;
  scrollWidth: number;
  overflowing: string[];
};

/**
 * Measure the scroll container and name every descendant whose right edge pokes
 * past the container's right edge. The list is what makes a failure actionable:
 * it names the element that inflated scrollWidth.
 */
const measureScroll = async (page: Page, selector: string): Promise<ScrollMetrics> =>
  page.evaluate((sel) => {
    const sc = document.querySelector(sel);

    if (!(sc instanceof HTMLElement)) {
      throw new Error('scroll container not found');
    }

    const scRight = sc.getBoundingClientRect().right + sc.scrollLeft;
    const overflowing = Array.from(sc.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.getBoundingClientRect().right > scRight + 1)
      .map(el => `${el.tagName.toLowerCase()}${Array.from(el.attributes).map(a => `[${a.name}]`).join('')}`);

    return {
      clientWidth: sc.clientWidth,
      scrollWidth: sc.scrollWidth,
      overflowing,
    };
  }, selector);

test.describe('table horizontal overflow', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('a default table that fits its container does not scroll and shows no haze', async ({ page }) => {
    await createBlok(page, { data: fluidTable(3) });

    const metrics = await measureScroll(page, SCROLL_SELECTOR);

    expect(metrics.overflowing, 'no chrome element may poke past the scroll container').toEqual([]);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);

    await expect(page.locator(RIGHT_HAZE_SELECTOR)).not.toHaveAttribute(HAZE_VISIBLE_ATTR, '');
  });

  test('a table wider than the editor still scrolls, with a haze at the editor edge', async ({ page }) => {
    await createBlok(page, { data: fluidTable(30) });

    const metrics = await measureScroll(page, SCROLL_SELECTOR);

    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth + 1);

    await expect(page.locator(RIGHT_HAZE_SELECTOR)).toHaveAttribute(HAZE_VISIBLE_ATTR, '');
  });

  for (const direction of ['ltr', 'rtl'] as const) {
    test(`a wide ${direction} table never makes the page scroll sideways`, async ({ page }) => {
      // Wider than the viewport, so a column out of view lies past the page edge.
      await createBlok(page, { data: fluidTable(40), direction });

      const pageOverflow = (): Promise<number> => page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth
      );

      expect(await pageOverflow()).toBeLessThanOrEqual(0);

      // Scrolling to the far end brings the other side's columns out of view.
      // Grips follow on the scroll event, so wait one frame past it.
      await page.evaluate(({ sel, dir }) => new Promise<void>((resolve, reject) => {
        const sc = document.querySelector<HTMLElement>(sel);

        if (!sc) {
          reject(new Error('scroll container not found'));

          return;
        }

        sc.addEventListener('scroll', () => requestAnimationFrame(() => resolve()), { once: true });
        sc.scrollLeft = dir === 'rtl' ? -sc.scrollWidth : sc.scrollWidth;
      }), { sel: SCROLL_SELECTOR, dir: direction });

      expect(await pageOverflow()).toBeLessThanOrEqual(0);
    });
  }

  test('a read-only wide table still scrolls', async ({ page }) => {
    await createBlok(page, { data: fluidTable(30), readOnly: true });

    const metrics = await measureScroll(page, SCROLL_SELECTOR);

    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth + 1);
  });

  test('the last column resize handle stays grabbable at the grid right edge', async ({ page }) => {
    await createBlok(page, { data: fluidTable(3) });

    const handles = page.locator(`${SCROLL_SELECTOR} ${RESIZE_HANDLE_SELECTOR}`);

    await expect(handles).toHaveCount(3);

    const lastHandleBox = await handles.last().boundingBox();

    expect(lastHandleBox).not.toBeNull();

    // The grid is the scroll container's only child element.
    const gridRight = await page.evaluate((sel) => {
      const grid = document.querySelector(sel)?.firstElementChild;

      if (!(grid instanceof HTMLElement)) {
        throw new Error('grid not found');
      }

      return grid.getBoundingClientRect().right;
    }, SCROLL_SELECTOR);

    if (!lastHandleBox) {
      return;
    }

    const handleRight = lastHandleBox.x + lastHandleBox.width;

    // Must not poke out past the grid...
    expect(handleRight).toBeLessThanOrEqual(gridRight + 1);
    // ...but must still reach the grid's right border, or the last column could
    // never be dragged.
    expect(handleRight).toBeGreaterThanOrEqual(gridRight - 2);
  });

  test('the cell pill of a last-column cell sits whole on the border', async ({ page }) => {
    await createBlok(page, { data: fluidTable(3) });

    await page.locator(`${SCROLL_SELECTOR} [data-blok-table-cell]`).nth(2).click();

    const pill = page.locator(`${SCROLL_SELECTOR} [data-blok-table-selection-pill]`);

    await expect(pill).toBeVisible();

    const measure = async (): Promise<{ pillLeft: number; pillRight: number; borderX: number; clipRight: number }> =>
      pill.evaluate((el) => {
        const sc = el.closest('[data-blok-table-scroll]');
        const overlay = sc?.querySelector('[data-blok-table-selection-overlay]');

        if (!(sc instanceof HTMLElement) || !(overlay instanceof HTMLElement)) {
          throw new Error('scroll container or overlay not found');
        }

        const pillRect = el.getBoundingClientRect();
        const scRect = sc.getBoundingClientRect();

        return {
          pillLeft: pillRect.left,
          pillRight: pillRect.right,
          // The 2px box border's middle.
          borderX: overlay.getBoundingClientRect().right - 1,
          // Content past the padding box is clipped.
          clipRight: scRect.left + sc.clientLeft + sc.clientWidth,
        };
      });

    const expectWholeOnBorder = (m: Awaited<ReturnType<typeof measure>>): void => {
      expect(m.pillRight).toBeLessThanOrEqual(m.clipRight);
      expect(Math.abs((m.pillLeft + m.pillRight) / 2 - m.borderX)).toBeLessThanOrEqual(1);
    };

    expectWholeOnBorder(await measure());

    await pill.hover();
    await expect.poll(async () => (await pill.boundingBox())?.width ?? 0).toBeGreaterThan(4);

    expectWholeOnBorder(await measure());
  });
});
