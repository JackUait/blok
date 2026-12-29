/**
 * The page scrolls under a mouse at rest. The browser sends no mouse event for
 * that, so the table itself keeps the row grip on the row under the mouse.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const SIZE = 40;
const STEP = 30;
const FRAMES = 20;

interface Frame {
  /** The row and column of the table at the mouse, by the boxes of the first column and row. */
  row: number;
  col: number;
  rowGrips: number[];
  colGrips: number[];
}

const table = (): OutputBlockData[] => {
  const ids = Array.from({ length: SIZE }, (_, row) => Array.from({ length: SIZE }, (_cell, col) => `r${row}c${col}`));

  return [
    {
      id: 'table',
      type: 'table',
      data: { withHeadings: false, colWidths: Array.from({ length: SIZE }, () => 120), content: ids.map((row) => row.map((id) => ({ blocks: [id] }))) },
      content: ids.flat(),
    },
    ...ids.flat().map((id) => ({ id, type: 'paragraph', data: { text: id }, parent: 'table' })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: `end${i}`, type: 'paragraph', data: { text: 'end' } })),
  ];
};

const cell = (page: Page, row: number, col: number) => page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

/** Rests the mouse in a cell, on its text or on its end border, and waits for its grips. */
const restIn = async (page: Page, row: number, col: number, spot: 'text' | 'border' = 'text'): Promise<{ x: number; y: number }> => {
  const target = cell(page, row, col);

  await target.hover();
  await expect(page.locator(`[data-blok-table-grip-row="${row}"]`)).toHaveAttribute('data-blok-table-grip-visible');

  const box = await target.boundingBox();

  expect(box).not.toBeNull();
  const at = { x: Math.round((box?.x ?? 0) + (spot === 'text' ? 40 : (box?.width ?? 0) - 1)), y: Math.round((box?.y ?? 0) + (box?.height ?? 0) / 2) };

  await page.mouse.move(at.x, at.y);

  return at;
};

/** Scrolls the page by `step` on each frame and reads, on the next frame, which grips show. The last one is read a frame after the stop. */
const scroll = (page: Page, at: { x: number; y: number }, step: number, frames = FRAMES): Promise<Frame[]> =>
  page.evaluate(async ({ x, y, by, count }) => {
    const nextFrame = (): Promise<unknown> => new Promise((resolve) => requestAnimationFrame(resolve));
    const under = (axis: 'row' | 'col'): number => Array.from(document.querySelectorAll(`[data-blok-table-cell-${axis === 'row' ? 'col' : 'row'}="0"]`))
      .findIndex((element) => {
        const box = element.getBoundingClientRect();

        return axis === 'row' ? y >= box.top && y < box.bottom : x >= box.left && x < box.right;
      });
    const shown = (axis: 'row' | 'col'): number[] => Array.from(document.querySelectorAll(`[data-blok-table-grip-${axis}][data-blok-table-grip-visible]`))
      .map((grip) => Number(grip.getAttribute(`data-blok-table-grip-${axis}`)));

    return Array.from({ length: count }).reduce<Promise<Frame[]>>(async (before) => {
      const read = await before;

      window.scrollBy(0, by);
      await nextFrame();
      await nextFrame();

      return [...read, { row: under('row'), col: under('col'), rowGrips: shown('row'), colGrips: shown('col') }];
    }, Promise.resolve([]));
  }, { ...at, by: step, count: frames });

const expectToFollow = (frames: Frame[]): void => {
  expect(frames.map(({ rowGrips }) => rowGrips)).toEqual(frames.map(({ row }) => [row]));
  expect(frames.map(({ colGrips }) => colGrips)).toEqual(frames.map(({ col }) => [col]));
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, table());
  await expect(page.locator('[data-blok-table-cell]')).toHaveCount(SIZE * SIZE);
});

test('the row grip stays with a still mouse, down and back up', async ({ page }) => {
  const at = await restIn(page, 3, 2);
  const down = await scroll(page, at, STEP);

  expect(new Set(down.map(({ row }) => row)).size).toBeGreaterThanOrEqual(15);
  expectToFollow(down);
  expectToFollow(await scroll(page, at, -STEP));
});

test('the row grip stays with a still mouse while a person scrolls', async ({ page }) => {
  // A scroll by script makes Chromium look for the element under the mouse. A real one does not.
  const at = await restIn(page, 3, 2);
  const input = await page.context().newCDPSession(page);
  const shown = await page.evaluateHandle(() => {
    const seen = new Set<string>();
    const read = (): void => {
      const grip = document.querySelector('[data-blok-table-grip-row][data-blok-table-grip-visible]');

      seen.add(grip?.getAttribute('data-blok-table-grip-row') ?? 'none');
      requestAnimationFrame(read);
    };

    read();

    return seen;
  });

  await input.send('Input.synthesizeScrollGesture', { ...at, yDistance: -STEP * FRAMES, speed: 800, gestureSourceType: 'mouse', preventFling: true });

  expect(await shown.evaluate((seen) => seen.size)).toBeGreaterThanOrEqual(15);
});

test('the row grip stays with a still mouse after a press and a key', async ({ page }) => {
  const at = await restIn(page, 3, 2);

  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift');

  // The cell with the caret keeps its own grips too.
  const frames = await scroll(page, at, STEP);

  expect(frames.filter(({ row, rowGrips }) => !rowGrips.includes(row))).toEqual([]);
});

test('the row grip is right where the page can scroll no further', async ({ page }) => {
  const at = await restIn(page, 3, 2);

  const frames = await scroll(page, at, -400, 3);

  expect(frames.map(({ row }) => row)).toEqual([3, 3, 3]);
  expectToFollow(frames);
});

test('a mouse on a column border shows no other row grip', async ({ page }) => {
  const at = await restIn(page, 3, 2, 'border');

  expect(new Set((await scroll(page, at, STEP)).map(({ rowGrips }) => rowGrips.join()))).toEqual(new Set(['3']));
});

test('the grips go when the table scrolls away from the mouse and come back with it', async ({ page }) => {
  const at = await restIn(page, 3, 2);

  await scroll(page, at, 3000, 1);
  await expect(page.locator('[data-blok-table-grip-visible]')).toHaveCount(0);

  expectToFollow(await scroll(page, at, -3000, 1));
  expectToFollow(await scroll(page, at, STEP));
});

test('no grip shows under a card that lies over the table', async ({ page }) => {
  const at = await restIn(page, 3, 2);

  await page.evaluate(({ x, y }) => {
    const card = document.createElement('div');

    card.style.cssText = `position:fixed;left:${x - 50}px;top:${y - 50}px;width:100px;height:100px;background:#fff;z-index:99999`;
    document.body.appendChild(card);
  }, at);
  await page.mouse.move(at.x + 1, at.y);
  await expect(page.locator('[data-blok-table-grip-visible]')).toHaveCount(0);

  const frames = await scroll(page, at, STEP);

  expect(frames.flatMap(({ rowGrips, colGrips }) => [...rowGrips, ...colGrips])).toEqual([]);
});

test('an open row menu keeps its own grip while the page scrolls', async ({ page }) => {
  const at = await restIn(page, 3, 2);

  await page.locator('[data-blok-table-grip-row="3"]').click();
  await page.mouse.move(at.x, at.y);

  const frames = await scroll(page, at, STEP, 5);

  expect(new Set(frames.map(({ rowGrips }) => rowGrips.join()))).toEqual(new Set(['3']));
});
