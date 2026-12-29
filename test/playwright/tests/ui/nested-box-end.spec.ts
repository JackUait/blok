import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/*
 * Notion's nested block ends 6px further in on the inline-end side per level
 * (row boxes 720, 682, 644 wide, each starting 32 further in; child text boxes
 * end with them). A callout's card adds its own 15px and a quote's 16px.
 * The content, its selection plate and the drop line all follow.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const DOC: OutputData = {
  blocks: [
    { id: 'root', type: 'paragraph', data: { text: 'Top level' } },
    { id: 't1', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['t2'] },
    { id: 't2', type: 'toggle', data: { text: 'Toggle inside', isOpen: true }, parent: 't1', content: ['t2p'] },
    { id: 't2p', type: 'paragraph', data: { text: 'Two levels in' }, parent: 't2' },
    { id: 'h', type: 'header', data: { text: 'Toggle heading', level: 2, isToggleable: true, isOpen: true }, content: ['hp'] },
    { id: 'hp', type: 'paragraph', data: { text: 'Under the heading' }, parent: 'h' },
    { id: 'c', type: 'callout', data: { emoji: '💡' }, content: ['cp', 'cq'] },
    { id: 'cp', type: 'paragraph', data: { text: 'In the callout' }, parent: 'c' },
    { id: 'cq', type: 'quote', data: { text: 'Quote in the callout' }, parent: 'c', content: ['cqp'] },
    { id: 'cqp', type: 'paragraph', data: { text: 'In both' }, parent: 'cq' },
    { id: 'q', type: 'quote', data: { text: 'Quote' }, content: ['qp'] },
    { id: 'qp', type: 'paragraph', data: { text: 'In the quote' }, parent: 'q' },
    { id: 'l1', type: 'list', data: { text: 'Item', style: 'unordered', depth: 0 }, content: ['l2'] },
    { id: 'l2', type: 'list', data: { text: 'Item inside', style: 'unordered', depth: 1 }, parent: 'l1', content: ['l3', 'lp'] },
    { id: 'l3', type: 'list', data: { text: 'Item two levels in', style: 'unordered', depth: 2 }, parent: 'l2' },
    { id: 'lp', type: 'paragraph', data: { text: 'Text two levels in' }, parent: 'l2' },
    { id: 'p1', type: 'paragraph', data: { text: 'Parent line' }, content: ['p2'] },
    { id: 'p2', type: 'paragraph', data: { text: 'Child line' }, parent: 'p1', content: ['p3'] },
    { id: 'p3', type: 'paragraph', data: { text: 'Grandchild line' }, parent: 'p2' },
    { id: 'end', type: 'paragraph', data: { text: 'End' } },
  ],
};

/** A toggle runs in its own text's direction, so a right-to-left case needs right-to-left text. */
const HEBREW_DOC: OutputData = {
  blocks: DOC.blocks.map(block => ('text' in block.data ? { ...block, data: { ...block.data, text: 'שלום עולם' } } : block)),
};

/** How far in from the top level's end each block's box ends, in Notion. */
const ENDS: Record<string, number> = {
  t1: 0, t2: 6, t2p: 12, h: 0, hp: 6, c: 0, cp: 21, cq: 21, cqp: 43, q: 0, qp: 22,
  l1: 0, l2: 6, l3: 12, lp: 12, p1: 0, p2: 6, p3: 12, end: 0,
};

const mount = async (page: Page, options: { width: number; align: 'left' | 'center' | 'right'; dir?: 'rtl' }, doc: OutputData = options.dir === undefined ? DOC : HEBREW_DOC): Promise<void> => {
  await page.evaluate(async ({ data, width, align, dir }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();

    const host = document.createElement('div');

    host.id = 'blok';
    host.style.width = `${width}px`;
    host.style.margin = '20px auto';
    document.body.appendChild(host);

    const blok = new window.Blok({
      holder: 'blok',
      data,
      style: { contentAlign: align },
      ...(dir === undefined ? {} : { i18n: { direction: dir } }),
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { data: doc, ...options });
  await openFixtureToggles(page, doc);
};

/** How far in from the top level's inline end each block's content ends. */
const contentEnds = (page: Page): Promise<Record<string, number>> => page.evaluate(() => {
  const content = (id: string): DOMRect => {
    const element = document.querySelector(`[data-blok-id="${id}"] > [data-blok-element-content]`);

    if (element === null) {
      throw new Error(`missing content of ${id}`);
    }

    return element.getBoundingClientRect();
  };
  const isRtl = document.querySelector('[data-blok-rtl="true"]') !== null;
  const root = content('root');
  const ids = Array.from(document.querySelectorAll('#blok [data-blok-id]'), holder => holder.getAttribute('data-blok-id') ?? '');

  return Object.fromEntries(ids.filter(id => id !== 'root').map((id) => {
    const box = content(id);

    return [id, Math.round((isRtl ? box.left - root.left : root.right - box.right) * 10) / 10];
  }));
});

const wrongEnds = (ends: Record<string, number>): string[] => Object.entries(ENDS)
  .filter(([id, end]) => Math.abs(ends[id] - end) > 0.3)
  .map(([id, end]) => `${id}: ${ends[id]}, not ${end}`);

test.describe('a nested block ends 6px further in per level, as in Notion', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.setViewportSize({ width: 1300, height: 1200 });
  });

  for (const [name, options] of [
    ['a narrow editor', { width: 700, align: 'left' }],
    ['a wide editor, content at the start', { width: 1100, align: 'left' }],
    ['a wide editor, content in the middle', { width: 1100, align: 'center' }],
    ['a wide editor, content at the end', { width: 1100, align: 'right' }],
    ['a right-to-left editor', { width: 1100, align: 'center', dir: 'rtl' }],
  ] as const) {
    test(`in ${name}`, async ({ page }) => {
      await mount(page, options);
      expect(wrongEnds(await contentEnds(page))).toEqual([]);
    });
  }

  test('a nested block still starts where it did', async ({ page }) => {
    await mount(page, { width: 1100, align: 'center' });

    const starts = await page.evaluate(() => {
      const left = (id: string): number => document.querySelector(`[data-blok-id="${id}"] > [data-blok-element-content]`)?.getBoundingClientRect().left ?? Number.NaN;

      return ['l2', 'p2', 'p3', 't2'].map(id => Math.round(left(id) - left('root')));
    });

    // A list item indents its own row, not its box.
    expect(starts).toEqual([0, 30, 60, 32]);
  });

  test('a selected parent and its flat children still read as one plate, as wide as the parent', async ({ page }) => {
    await mount(page, { width: 1100, align: 'center' });

    for (const [parent, ids] of [['p1', ['p1', 'p2', 'p3']], ['l1', ['l1', 'l2', 'l3', 'lp']]] as const) {
      await page.evaluate(id => window.blokInstance?.blocks.scrollToBlock?.(id, { select: true }), parent);
      await expect(page.locator(`[data-blok-id="${parent}"]`)).toHaveAttribute('data-blok-selected', 'true');

      const ends = await page.evaluate(wanted => wanted.map((id) => {
        const content = document.querySelector(`[data-blok-id="${id}"] > [data-blok-element-content]`);

        if (content === null) {
          throw new Error(`missing content of ${id}`);
        }

        return Math.round((content.getBoundingClientRect().right - parseFloat(getComputedStyle(content, '::after').right)) * 10) / 10;
      }), ids);

      expect(new Set(ends).size, `${parent}: ${ends.join(', ')}`).toBe(1);
    }
  });

  for (const id of ['t2p', 'cp', 'qp', 'cqp']) {
    test(`the drop line under ${id} is as wide as its box`, async ({ page }) => {
      await mount(page, { width: 1100, align: 'center' });

      const handle = page.getByTestId('settings-toggler');
      const contentOf = (blockId: string): Promise<{ x: number; y: number; width: number; height: number } | null> =>
        page.locator(`[data-blok-id="${blockId}"]`).evaluate((element) => {
          const rect = element.querySelector('[data-blok-element-content]')?.getBoundingClientRect();

          return rect === undefined ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        });

      await page.locator('[data-blok-id="root"]').hover();
      await expect(handle).toBeVisible();

      const grip = await handle.boundingBox();
      const target = await contentOf(id);

      if (grip === null || target === null) {
        throw new Error('missing box');
      }

      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + 100, target.y + target.height - 8, { steps: 12 });

      const holder = page.locator(`[data-blok-id="${id}"]`);

      await expect(holder).toHaveAttribute('data-drop-indicator', 'bottom');

      const line = await holder.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element, '::before');

        return { left: box.left + parseFloat(style.left), right: box.right - parseFloat(style.right) };
      });

      await page.keyboard.press('Escape');
      await page.mouse.up();

      expect(line.left).toBeCloseTo(target.x - 6, 0);
      expect(line.right).toBeCloseTo(target.x + target.width + 6, 0);
    });
  }
});

const LAST_ROWS: OutputData = {
  blocks: [
    { id: 'src', type: 'paragraph', data: { text: 'Source' } },
    { id: 'bul', type: 'list', data: { text: 'A bullet', style: 'unordered' }, content: ['bulKid'] },
    { id: 'bulKid', type: 'list', data: { text: 'Last in a bullet', style: 'unordered', depth: 1 }, parent: 'bul' },
    { id: 'mid', type: 'paragraph', data: { text: 'Between' } },
    { id: 'tog', type: 'toggle', data: { text: 'A toggle', isOpen: true }, content: ['togOne', 'togKid'] },
    { id: 'togOne', type: 'list', data: { text: 'First in a toggle', style: 'unordered' }, parent: 'tog' },
    { id: 'togKid', type: 'list', data: { text: 'Last in a toggle', style: 'unordered' }, parent: 'tog' },
    { id: 'end', type: 'paragraph', data: { text: 'After' } },
  ],
};

test.describe('a list row that ends a list item or a toggle is its 30px row, as in Notion', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.setViewportSize({ width: 1300, height: 1200 });
    await mount(page, { width: 1100, align: 'center' }, LAST_ROWS);
  });

  for (const id of ['bulKid', 'togKid']) {
    test(`the plate of ${id}`, async ({ page }) => {
      await page.evaluate(wanted => window.blokInstance?.blocks.scrollToBlock?.(wanted, { select: true }), id);

      const holder = page.locator(`[data-blok-id="${id}"]`);

      await expect(holder).toHaveAttribute('data-blok-selected', 'true');

      const height = await holder.evaluate(element =>
        parseFloat(getComputedStyle(element.querySelector(':scope > [data-blok-element-content]') ?? element, '::after').height));

      // Notion: 678x30 under a bullet, the 682x29 row under a toggle.
      expect(height).toBeGreaterThanOrEqual(28.5);
      expect(height).toBeLessThanOrEqual(30.5);
    });
  }

  // A bullet's nested row is a flat child: its side belongs to the bullet, so only the toggle's row has a bar.
  test('the side bar beside the last row of a toggle', async ({ page }) => {
    const handle = page.getByTestId('settings-toggler');
    const contentOf = (id: string): ReturnType<ReturnType<Page['locator']>['boundingBox']> =>
      page.locator(`[data-blok-id="${id}"]`).locator('[data-blok-element-content]').first().boundingBox();

    await page.locator('[data-blok-id="src"]').hover();
    await expect(handle).toBeVisible();

    const grip = await handle.boundingBox();
    const target = await contentOf('togKid');
    const column = await contentOf('src');

    if (grip === null || target === null || column === null) {
      throw new Error('missing box');
    }

    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(column.x + column.width + 14, target.y + target.height / 2, { steps: 12 });

    const holder = page.locator('[data-blok-id="togKid"]');

    await expect(holder).toHaveAttribute('data-drop-indicator', 'right');

    const height = await holder.evaluate(element => parseFloat(getComputedStyle(element, '::before').height));

    await page.keyboard.press('Escape');
    await page.mouse.up();

    // Notion: 29.
    expect(height).toBeGreaterThanOrEqual(28.5);
    expect(height).toBeLessThanOrEqual(30.5);
  });
});
