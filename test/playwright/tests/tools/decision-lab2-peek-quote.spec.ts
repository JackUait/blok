import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

const QUOTE_WITH_KIDS = [
  P('a', 'Above'),
  { id: 'q', type: 'quote', data: { text: 'Quote text' }, content: ['q1', 'q2'] },
  P('q1', 'First nested line', 'q'),
  P('q2', 'Second nested line', 'q'),
  P('z', 'Below'),
];

const rowPage = (body: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: 'side' }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  {
    id: 'r1',
    type: 'database-row',
    parent: 'db',
    data: { properties: { t: 'Row' }, position: 'a0' },
    content: body.filter(block => block.parent === 'r1').map(block => String(block.id)),
  },
  ...body,
  P('out', 'outside'),
];

const lineOf = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

/** Left edge of a block's own text, in page px. */
const textLeft = (page: Page, id: string): Promise<number> => page.evaluate((blockId) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const editable = Array.from(holder?.querySelectorAll('[contenteditable="true"]') ?? [])
    .find(el => el.closest('[data-blok-id]') === holder);
  const range = document.createRange();

  if (editable === undefined) {
    return Number.NaN;
  }
  range.selectNodeContents(editable);

  return range.getBoundingClientRect().left;
}, id);

/** The quote's bar segments (any element in its holder, outside nested holders, with a 3px start border). */
const barsOf = (page: Page, id: string): Promise<Array<{ left: number; top: number; bottom: number }>> => page.evaluate((blockId) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);

  return Array.from(holder?.querySelectorAll('*') ?? [])
    .filter(el => el.parentElement?.closest('[data-blok-id]') === holder && getComputedStyle(el).borderInlineStartWidth === '3px')
    .map((el) => {
      const box = el.getBoundingClientRect();

      return { left: box.left, top: box.top, bottom: box.bottom };
    });
}, id);

/** Page point just before character `offset` of a block's own text. */
const pointAt = (page: Page, id: string, offset: number): Promise<{ x: number; y: number }> => page.evaluate(({ blockId, at }) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const editable = Array.from(holder?.querySelectorAll('[contenteditable="true"]') ?? [])
    .find(el => el.closest('[data-blok-id]') === holder);
  const walker = document.createTreeWalker(editable ?? document.body, NodeFilter.SHOW_TEXT);
  const text = walker.nextNode();
  const range = document.createRange();

  if (text === null) {
    throw new Error(`no text in ${blockId}`);
  }
  range.setStart(text, at);
  range.setEnd(text, at + 1);
  const box = range.getBoundingClientRect();

  return { x: box.left + 1, y: box.top + box.height / 2 };
}, { blockId: id, at: offset });

/** A real mouse drag from one character to another. */
const dragText = async (page: Page, from: [string, number], to: [string, number]): Promise<void> => {
  const start = await pointAt(page, ...from);
  const end = await pointAt(page, ...to);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 5 });
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
};

const savedTexts = (page: Page): Promise<Record<string, string>> => page.evaluate(async () => {
  const blocks = (await window.blokInstance?.save())?.blocks ?? [];
  const plain = (raw: unknown): string => {
    if (typeof raw === 'string') {
      return raw;
    }

    return Array.isArray(raw)
      ? raw.map((run: unknown) => (typeof run === 'object' && run !== null && 'text' in run ? String(run.text) : '')).join('')
      : '';
  };

  return Object.fromEntries(blocks.map(block => [String(block.id), plain((block.data as { text?: unknown } | undefined)?.text)]));
});

const selectedBlocks = (page: Page): Promise<number> => page.locator('[data-blok-selected="true"]').count();

test.describe('lab 2 cards 15 and 16: side peek ArrowDown, quote children', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('card 15: ArrowDown on the last line of a side peek keeps the caret on that line', async ({ page }) => {
    await createBlok(page, rowPage([P('b1', 'first', 'r1'), P('b2', 'last', 'r1')]));
    await page.locator('[data-row-id="r1"] [data-blok-database-table-open]').first().dispatchEvent('click');
    await expect(page.locator('[data-blok-database-drawer][data-peek-mode="side"]')).toBeVisible();
    await expect(lineOf(page, 'b2')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

    await lineOf(page, 'b2').click();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowDown');

    expect(await caretBlock(page), 'the caret left the side peek for the line beside it').toBe('b2');
  });

  test('card 16 (interpretation): a quote\'s nested lines sit behind its bar, on its text edge', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    const quoteLeft = await textLeft(page, 'q');

    for (const id of ['q1', 'q2']) {
      expect(Math.abs(await textLeft(page, id) - quoteLeft), `${id} is not on the quote's text edge`).toBeLessThanOrEqual(1);
    }

    const bars = await barsOf(page, 'q');
    const kidTop = (await page.locator('[data-blok-id="q1"]').boundingBox())?.y ?? Number.NaN;
    const lastKid = await page.locator('[data-blok-id="q2"]').boundingBox();
    const top = Math.min(...bars.map(bar => bar.top));
    const bottom = Math.max(...bars.map(bar => bar.bottom));

    // One bar line: every segment on the same x, each starting where the one above ends.
    expect(new Set(bars.map(bar => bar.left)).size).toBe(1);
    expect(bars.slice(1).every((bar, i) => Math.abs(bar.top - bars[i].bottom) < 0.5), 'the bar has a gap').toBe(true);
    expect(top).toBeLessThan(kidTop);
    expect(bottom).toBeGreaterThanOrEqual((lastKid?.y ?? 0) + (lastKid?.height ?? 0) - 0.5);
  });

  test('card 16: a quote without nested lines looks as before', async ({ page }) => {
    await createBlok(page, [P('a', 'Above'), { id: 'q', type: 'quote', data: { text: 'Quote text' } }, P('z', 'Below')]);

    // Measured before the change: the text 27px in from the holder, a 40px holder, one 24px bar.
    const holder = await page.locator('[data-blok-id="q"]').boundingBox();

    expect(await textLeft(page, 'q') - (holder?.x ?? 0)).toBeCloseTo(27, 0);
    expect(holder?.height).toBeCloseTo(40, 1);
    expect((await barsOf(page, 'q')).map(bar => bar.bottom - bar.top)).toEqual([24]);
  });

  test('card 16: Enter at the end of the quote text puts the new line first inside the quote', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    await lineOf(page, 'q').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('new');

    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []);
    const quote = saved.find(block => block.id === 'q') as { content?: string[] } | undefined;
    const added = saved.find(block => block.id !== undefined && !['a', 'q', 'q1', 'q2', 'z'].includes(block.id));

    expect(quote?.content).toEqual([added?.id, 'q1', 'q2']);
    expect(Math.abs(await textLeft(page, String(added?.id)) - await textLeft(page, 'q'))).toBeLessThanOrEqual(1);
  });

  test('card 16: a large quote\'s nested lines also start on its text edge', async ({ page }) => {
    await createBlok(page, [{ id: 'q', type: 'quote', data: { text: 'Quote text', size: 'large' }, content: ['q1'] }, P('q1', 'Nested', 'q')]);

    expect(Math.abs(await textLeft(page, 'q1') - await textLeft(page, 'q'))).toBeLessThanOrEqual(1);
  });

  test('card 16: Tab nests the line below into the quote, behind the bar; a second Tab indents it inside', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    await lineOf(page, 'z').click();
    await page.keyboard.press('Tab');

    const quoteLeft = await textLeft(page, 'q');

    expect(Math.abs(await textLeft(page, 'z') - quoteLeft), 'the Tab-nested line is not on the quote\'s text edge').toBeLessThanOrEqual(1);
    expect(await page.locator('[data-blok-id="q"] [data-blok-id="z"]').count(), 'the Tab-nested line sits outside the quote').toBe(1);

    await lineOf(page, 'q2').click();
    await page.keyboard.press('Tab');

    const bars = await barsOf(page, 'q');
    const last = await page.locator('[data-blok-id="z"]').boundingBox();

    expect(await textLeft(page, 'q2')).toBeGreaterThan(quoteLeft + 10);
    expect(bars).toHaveLength(1);
    expect(bars[0].bottom).toBeGreaterThanOrEqual((last?.y ?? 0) + (last?.height ?? 0) - 0.5);
  });

  // Lab 1 card 15: a mouse range inside content stays a text range of what was dragged.
  test('card 16: a mouse drag from a nested line to the line below the quote stays a text range', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    await dragText(page, ['q1', 6], ['z', 2]);

    expect(await selectedBlocks(page), 'the drag became a block selection').toBe(0);
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(false);
    await page.keyboard.press('Backspace');

    const texts = await savedTexts(page);

    expect(texts.q1).toBe('First low');
    expect(Object.keys(texts)).toEqual(['a', 'q', 'q1']);
  });

  test('card 16: a mouse drag between two nested lines stays a text range', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    await dragText(page, ['q1', 6], ['q2', 2]);

    expect(await selectedBlocks(page), 'the drag became a block selection').toBe(0);
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(false);
    await page.keyboard.press('Backspace');

    const texts = await savedTexts(page);

    expect(texts.q1).toBe('First cond nested line');
    expect(Object.keys(texts)).toEqual(['a', 'q', 'q1', 'z']);
  });

  test('card 16: a mouse drag from the quote text into a nested line stays a text range', async ({ page }) => {
    await createBlok(page, QUOTE_WITH_KIDS);
    await dragText(page, ['q', 6], ['q1', 6]);

    expect(await selectedBlocks(page), 'the drag became a block selection').toBe(0);
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(false);
    await page.keyboard.press('Backspace');

    const texts = await savedTexts(page);

    expect(texts.q).toBe('Quote nested line');
    expect(Object.keys(texts)).toEqual(['a', 'q', 'q2', 'z']);
  });
});
