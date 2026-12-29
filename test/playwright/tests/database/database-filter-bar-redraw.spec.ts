/** The filter bar is drawn again with its view, but the chip a popover hangs from has to outlive that. */

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const option = (id: string, label: string): Record<string, string> => ({ id, label, color: 'red', position: id });
const ROWS = Array.from({ length: 40 }, (_, at) => `r${at}`);
const BLOCKS: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-stage', name: 'Stage', type: 'select', position: 'a1', config: { options: [option('a', 'Sown'), option('b', 'Ripe')] } },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [{ id: 'f1', propertyId: 'p-stage', operator: 'equals', value: [] }] }],
      activeViewId: 'v1',
    },
    content: ROWS,
  },
  ...ROWS.map((id, at) => ({ id, type: 'database-row', data: { position: `a${String(at).padStart(3, '0')}`, properties: { 'p-title': `Row ${at}`, 'p-stage': 'a' } } })),
];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    localStorage.clear();
    const scroller = document.createElement('div');
    const holder = document.createElement('div');

    scroller.id = 'blok';
    scroller.setAttribute('data-blok-testid', 'page-scroller');
    scroller.style.cssText = 'height:600px;overflow:auto';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    scroller.append(holder);
    document.body.append(scroller);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, BLOCKS);
  await expect(page.getByRole('grid')).toBeVisible();
});

test('a filter popover stays open when the page scrolls after a pick', async ({ page }) => {
  const popover = page.getByTestId('database-filter-popover');

  await page.getByTestId('database-filter-pill-f1').click();
  await page.getByTestId('database-filter-option-a').click();
  await expect(page.getByTestId('database-filter-option-a')).toHaveAttribute('aria-checked', 'true');
  const scrolled = await page.getByTestId('page-scroller').evaluate(async (el) => {
    el.scrollBy(0, 20);
    // The scroll is answered in the next frame. A closing popover fades, but is marked closed at once.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    return el.scrollTop;
  });

  expect(scrolled).toBe(20);
  await expect(page.locator('[data-blok-popover-opened="true"]').filter({ has: popover })).toHaveCount(1);
  await page.getByTestId('database-filter-option-b').click();
  await expect(page.getByTestId('database-filter-option-b')).toHaveAttribute('aria-checked', 'true');
});
