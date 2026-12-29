import type { Locator, Page } from '@playwright/test';

import { expect } from './shared-page';

interface WidthStep {
  /** Right after the move, then in every frame until the step has ended. */
  widths: number[];
  /** The width 0.1s into the easing. Null: the step does not ease. */
  middle: number | null;
}

/**
 * Moves the held handle and records the step inside the page. A call from the test can arrive
 * after the whole 0.2s on a slow machine, and then sees only the last width.
 */
const recordStep = async (page: Page, handle: Locator, x: number, y: number): Promise<WidthStep> => {
  // The handle's own listener is older, so the new width is set when this one runs.
  const recording = await handle.evaluateHandle((el, to) => {
    const box = el.parentElement;

    if (box === null) throw new Error('the handle is not in its figure');
    const width = (): number => box.getBoundingClientRect().width;
    const step = new Promise<WidthStep>((resolve) => {
      const onMove = (event: Event): void => {
        if (!(event instanceof PointerEvent) || Math.abs(event.clientX - to) > 1) return;
        el.removeEventListener('pointermove', onMove);
        const widths = [width()];
        const easing = box.getAnimations().at(0);
        const at = (time: Animation['currentTime']): number => {
          if (easing !== undefined) easing.currentTime = time;

          return width();
        };
        const began = easing?.currentTime ?? 0;
        const middle = easing === undefined ? null : at(100);

        at(began);
        const frame = (): void => {
          widths.push(width());
          if (box.getAnimations().length === 0) {
            resolve({ widths, middle });
          } else {
            requestAnimationFrame(frame);
          }
        };

        requestAnimationFrame(frame);
      };

      el.addEventListener('pointermove', onMove);
    });

    return { step };
  }, x);

  await page.mouse.move(x, y);

  return recording.evaluate(({ step }) => step);
};

/**
 * r12-notion item 4: Notion eases each width step over 0.2s while a side handle is held. A change made by the
 * gesture's first pointermove jumps in one frame; the release drops the transition.
 */
export const resizeEaseCheck = async (page: Page, figure: Locator): Promise<void> => {
  await figure.hover();
  const handle = figure.locator('[data-role="resize-handle"][data-edge="right"]').first();
  const box = await handle.boundingBox();

  if (!box) {
    throw new Error('no handle box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const transition = (): Promise<string> => figure.evaluate((el) => `${getComputedStyle(el).transitionProperty} ${getComputedStyle(el).transitionDuration} ${getComputedStyle(el).transitionTimingFunction}`);
  const start = await figure.evaluate((el) => el.getBoundingClientRect().width);

  await page.mouse.move(x, y);
  await page.mouse.down();
  const jump = await recordStep(page, handle, x - 40, y);
  const first = jump.widths[jump.widths.length - 1];

  expect(first).toBeLessThan(start - 1);
  expect(jump.middle).toBeNull();
  expect(Math.max(...jump.widths.map((width) => Math.abs(width - first)))).toBeLessThan(0.5);

  const eased = await recordStep(page, handle, x - 100, y);
  const second = eased.widths[eased.widths.length - 1];

  // Stays until the release, so asking late is safe.
  expect(await transition()).toBe('width 0.2s ease');
  expect(second).toBeLessThan(first - 1);
  expect(Math.abs(eased.widths[0] - first)).toBeLessThan(0.5);
  expect(eased.middle).toBeLessThan(first - 1);
  expect(eased.middle).toBeGreaterThan(second + 1);
  await page.mouse.up();
  expect(await transition()).toBe('all 0s ease');
};
