import { createBlok, ensureBlokBundleBuilt} from './_helpers';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

/**
 * Notion puts a fixed min(46px, 4vw) spacer between two column boxes, the same
 * for every column count. A box is the content box plus 6px on each side, so
 * two contents sit 12px further apart. The resize separator fills that gap.
 */
test.describe('column gutter matches Notion spacing', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  const seedColumns = async (
    page: Parameters<typeof createBlok>[0],
    count: number
  ): Promise<void> => {
    const columnIds = Array.from({ length: count }, (_, i) => `c${i + 1}`);
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: columnIds },
        ...columnIds.flatMap((columnId, i) => [
          { id: columnId, type: 'column', data: {}, parent: 'cl1', content: [`p${i + 1}`] },
          { id: `p${i + 1}`, type: 'paragraph', data: { text: `Col ${i + 1}` }, parent: columnId },
        ]),
      ],
    });
  };

  test('column boxes sit 46px apart on wide viewports, as measured in Notion (two columns)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await seedColumns(page, 2);

    const box = await page.getByTestId('column-resizer').first().boundingBox();

    expect(box?.width).toBeCloseTo(58, 0);
  });

  test('text in every column starts 8px into its box, as in Notion (two, three and five columns)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    // Notion's second column box starts this far from the first one, on its 720px row.
    for (const [count, pitch] of [[2, 383], [3, 255.33], [5, 153.2]] as const) {
      await seedColumns(page, count);

      const starts = await page.locator('[data-blok-column] [data-blok-element-content]').evaluateAll(
        els => els.map(el => el.getBoundingClientRect().left)
      );

      expect(starts).toHaveLength(count);
      starts.forEach((start, index) => {
        expect(Math.abs(start - starts[0] - index * pitch)).toBeLessThan(0.1);
      });
    }
  });

  test('every gap is the same regardless of column count (four columns)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await seedColumns(page, 4);

    const resizers = page.getByTestId('column-resizer');
    await expect(resizers).toHaveCount(3);

    const widths = await resizers.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    for (const width of widths) {
      expect(width).toBeCloseTo(58, 0);
    }
  });

  test('gutter tracks 4vw on narrow (non-stacked) viewports', async ({ page }) => {
    // 700px is above the 651px stacking breakpoint, so columns stay side by
    // side and the box gap follows 4vw (28px), plus 6px on each side.
    await page.setViewportSize({ width: 700, height: 800 });
    await seedColumns(page, 2);

    const box = await page.getByTestId('column-resizer').first().boundingBox();

    expect(box?.width).toBeGreaterThan(38);
    expect(box?.width).toBeLessThan(42);
  });
});
