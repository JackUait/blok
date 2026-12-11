// spec: adding or removing a block restyles only what it touches, not every block after it
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PARAGRAPHS = 200;

/**
 * A `+`/`~` rule whose subject has no tag, class, id or attribute makes Chrome
 * restyle every later sibling's whole subtree on any insert, once the page has
 * shown MathML (an equation). The database comes first so its lazy sheet loads.
 */
const BLOCKS: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'p-title', name: 'Task', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', data: { position: 'a0', properties: { 'p-title': 'Write' } } },
  { id: 'eq', type: 'paragraph', data: { text: 'Energy <span data-latex="E = mc^2"></span>' } },
  ...Array.from({ length: PARAGRAPHS }, (_, index) => ({
    id: `p${index}`,
    type: 'paragraph',
    data: { text: `Paragraph <b>${index}</b> with some <i>inline</i> text` },
  })),
];

/** Mounts the blocks; returns how many elements the page holds. */
const mount = async (page: Page): Promise<number> => {
  await page.evaluate(async ({ holder, blocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const toolsUrl = '/dist/tools.mjs';
    const { Equation } = await import(toolsUrl) as { Equation: unknown };
    const blok = new window.Blok({ holder, data: { blocks }, tools: { equation: { class: Equation } } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS });
  await expect(page.locator('[data-blok-element]')).toHaveCount(BLOCKS.length);
  await expect(page.locator('math')).not.toHaveCount(0);
  await page.waitForFunction(() => document.getElementById('blok-styles')?.textContent?.includes('data-blok-database-dashboard-widget-header') === true);

  return page.evaluate(() => document.querySelectorAll('*').length);
};

/** Waits two frames, so the style recalc a change scheduled has run. */
const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  // KaTeX's stylesheet comes from a CDN; the test needs only its MathML.
  await page.route(/cdn\.jsdelivr\.net\//, route => route.abort());
  await gotoTestPage(page);
});

test.describe('Block insert and remove', () => {
  test('restyle only the changed block, not every block after it', async ({ page }) => {
    const elements = await mount(page);

    await settle(page);

    const styled = await countStyled(page, async () => {
      await page.evaluate(async () => {
        const blocks = window.blokInstance?.blocks;

        if (blocks === undefined) {
          throw new Error('no editor');
        }
        blocks.insert('paragraph', { text: 'new' }, {}, 4, false);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        await blocks.delete(4);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
    });

    // A whole-editor restyle styles every element after the insert point,
    // twice. A good one styles a few blocks around it.
    expect(styled).toBeLessThan(elements / 10);
  });
});
