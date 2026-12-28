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
/** Styles one block select or clear may cost. */
const SELECT_BUDGET = 60;
/** Styles a hover onto the next block may cost: the gutter and its fade (about 48), plus the copy that fades out (about 36). */
const GUTTER_BUDGET = 120;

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
  await page.waitForFunction(() => [...document.querySelectorAll('#blok-styles, style[data-blok-styles]')].some((tag) => tag.textContent?.includes('data-blok-database-dashboard-widget-header') === true));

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

test.describe('Tab and Shift+Tab', () => {
  const INSIDE = 300;

  test('moving the last child out of a parent restyles a few blocks, not the container before it', async ({ page }) => {
    // The callout is the paragraph's last child until "after" is indented under the paragraph.
    const blocks: OutputBlockData[] = [
      { id: 'parent', type: 'paragraph', data: { text: 'Parent' }, content: ['box'] },
      { id: 'box', type: 'callout', data: { emoji: '💡' }, parent: 'parent', content: Array.from({ length: INSIDE }, (_, index) => `in${index}`) },
      ...Array.from({ length: INSIDE }, (_, index) => ({ id: `in${index}`, type: 'paragraph', data: { text: `Line <b>${index}</b>` }, parent: 'box' })),
      { id: 'after', type: 'paragraph', data: { text: 'After' } },
    ];

    await page.evaluate(async ({ holder, data }) => {
      const container = document.createElement('div');

      container.id = holder;
      document.body.appendChild(container);
      window.blokInstance = new window.Blok({ holder, data: { blocks: data } });
      await window.blokInstance.isReady;
    }, { holder: HOLDER_ID, data: blocks });
    await page.locator('[data-blok-id="after"] [contenteditable="true"]').click();
    await page.keyboard.press('End');
    await settle(page);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press('Tab');
      await settle(page);
      await page.keyboard.press('Shift+Tab');
      await settle(page);
    });

    await expect(page.locator('[data-blok-id="after"]')).not.toHaveAttribute('data-blok-depth', '1');
    // Tab's own work is a fixed ~160 elements. The callout's subtree, about 6 per line, must not join it.
    expect(styled).toBeLessThan(INSIDE);
  });
});

test.describe('Block selection plate', () => {
  /** Selects the block with Escape, then clears it and waits out the plate's 200ms fade. */
  const selectAndClear = async (page: Page, id: string): Promise<{ select: number; clear: number }> => {
    await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
    await settle(page);

    const select = await countStyled(page, async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveAttribute('data-blok-selected', 'true');
      await settle(page);
    });
    const clear = await countStyled(page, async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator(`[data-blok-id="${id}"]`)).not.toHaveAttribute('data-blok-plate-leaving');
      await settle(page);
    });

    return { select, clear };
  };

  test('selecting and clearing a block restyles that block, not the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const elements = await mount(page);

    const { select, clear } = await selectAndClear(page, 'p100');

    // A whole-editor restyle styles about `elements`. The plate's own work is the holder,
    // its content, the plate, the toolbar and the caret's block: a few dozen.
    expect(select, `of ${elements}`).toBeLessThan(SELECT_BUDGET);
    expect(clear, `of ${elements}`).toBeLessThan(SELECT_BUDGET);
  });

  test('an arrow on a block selection restyles the two blocks it moves between, not the page', async ({ page }) => {
    const elements = await mount(page);

    await page.locator('[data-blok-id="p100"] [contenteditable="true"]').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="p100"]')).toHaveAttribute('data-blok-selected', 'true');
    await settle(page);

    // The keys' action table runs on every key on a selection (RULES K1).
    const styled = await countStyled(page, async () => {
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('[data-blok-id="p101"]')).toHaveAttribute('data-blok-selected', 'true');
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(SELECT_BUDGET * 2);
  });

  test('selecting a line in a big container restyles that line, not its siblings', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const INSIDE = 300;
    const blocks: OutputBlockData[] = [
      { id: 'box', type: 'callout', data: { emoji: '💡' }, content: Array.from({ length: INSIDE }, (_, index) => `in${index}`) },
      ...Array.from({ length: INSIDE }, (_, index) => ({ id: `in${index}`, type: 'paragraph', data: { text: `Line <b>${index}</b>` }, parent: 'box' })),
    ];

    await page.evaluate(async ({ holder, data }) => {
      const container = document.createElement('div');

      container.id = holder;
      document.body.appendChild(container);
      const blok = new window.Blok({ holder, data: { blocks: data } });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID, data: blocks });

    const { select, clear } = await selectAndClear(page, 'in0');

    // The callout's other 299 lines (about 6 elements each) stay put.
    expect(select).toBeLessThan(SELECT_BUDGET);
    expect(clear).toBeLessThan(SELECT_BUDGET);

    // The callout's plate itself: its content element's mark (selection-manager.ts). Its plate
    // covers the lines, but no line's style depends on it. The holder's data-blok-selected is
    // left out: tables.css keys a sibling rule on it, which restyles the whole callout.
    const mark = (on: boolean): Promise<void> => page.evaluate((selected) => {
      const content = document.querySelector('[data-blok-id="box"] > [data-blok-element-content]');

      if (selected) {
        content?.setAttribute('data-blok-plate', 'in');
      } else {
        content?.removeAttribute('data-blok-plate');
      }
    }, on);
    const container = await countStyled(page, async () => {
      await mark(true);
      await settle(page);
      await mark(false);
      await settle(page);
    });

    expect(container).toBeLessThan(SELECT_BUDGET);
  });
});

test.describe('Gutter', () => {
  test('hovering the next block restyles the gutter and its fading copy, not the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const elements = await mount(page);
    await page.locator('[data-blok-id="p101"]').scrollIntoViewIfNeeded();
    const line = async (id: string): Promise<{ x: number; y: number }> => {
      const box = await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().boundingBox();

      return { x: (box?.x ?? 0) + 20, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
    };
    const first = await line('p100');
    const next = await line('p101');

    await page.mouse.move(first.x, first.y);
    await expect(page.getByTestId('settings-toggler')).toBeVisible();
    await settle(page);

    const styled = await countStyled(page, async () => {
      await page.mouse.move(next.x, next.y);
      await expect(page.locator('[data-blok-id="p101"] [data-blok-toolbar]')).not.toHaveCount(0);
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(GUTTER_BUDGET);
  });
});

/** Styles moving into a to-do's box may cost: measured 36 to 64, against 12 for a move inside the text. A page restyle is thousands. */
const TODO_BOX_BUDGET = 100;

test.describe('To-do box', () => {
  test('moving into a to-do\'s assignee and due date box restyles its buttons, not the page', async ({ page }) => {
    await page.evaluate(async ({ holder }) => {
      if (window.blokInstance) {
        await window.blokInstance.destroy?.();
        window.blokInstance = undefined;
      }
      document.getElementById(holder)?.remove();
      const container = document.createElement('div');

      container.id = holder;
      document.body.appendChild(container);
      const blocks = Array.from({ length: 200 }, (_, index) => ({ id: `t${index}`, type: 'list', data: { text: `To-do ${index}`, style: 'checklist' } }));
      const blok = new window.Blok({ holder, data: { blocks }, people: { list: () => [] } });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID });
    const elements = await page.evaluate(() => document.querySelectorAll('*').length);
    const text = page.locator('[data-blok-id="t100"] [contenteditable="true"]');
    const box = page.locator('[data-blok-id="t100"] [data-blok-todo-box]');

    await text.scrollIntoViewIfNeeded();
    await text.hover();
    await settle(page);

    const styled = await countStyled(page, async () => {
      await box.hover();
      await expect(box.getByRole('button', { name: 'Add due date' })).toBeVisible();
      await settle(page);
    });

    expect(styled, `of ${elements}`).toBeLessThan(TODO_BOX_BUDGET);
  });
});
