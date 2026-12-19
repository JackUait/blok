// test/playwright/tests/ui/gutter-notion-place-and-fade.spec.ts

import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * The block gutter as measured in Notion (USER 2026-12-15): the ⋮⋮ handle starts 36px and the
 * "+" 60px left of a paragraph's text, at the same place for every block. It fades in over
 * 200ms ease-out, fades in again on each new block, and the old one fades out where it was.
 */

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
    gutterSamples?: Array<{ t: number; actions: number; ghosts: number[] }>;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const create = async (page: Page): Promise<void> => {
  await page.evaluate(async (holder) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({
      holder,
      data: {
        blocks: [
          { type: 'paragraph', data: { text: 'Plain paragraph' } },
          { type: 'list', data: { style: 'checklist', text: 'A to-do', checked: false } },
          { type: 'header', data: { text: 'A heading', level: 1 } },
          { type: 'list', data: { style: 'unordered', text: 'A bullet' } },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, HOLDER_ID);
};

const textBox = async (page: Page, text: string): Promise<{ left: number; top: number; height: number }> =>
  page.getByText(text, { exact: true }).evaluate((el) => {
    const range = document.createRange();

    range.selectNodeContents(el);

    const rect = range.getClientRects()[0];

    return { left: rect.left, top: rect.top, height: rect.height };
  });

const hover = async (page: Page, text: string): Promise<void> => {
  const box = await textBox(page, text);

  await page.mouse.move(box.left + 20, box.top + box.height / 2);
};

/** Records the gutter's opacity, and any fading copy of it, every frame for `ms`. */
const startSampling = async (page: Page, ms: number): Promise<void> => {
  await page.evaluate((duration) => {
    window.gutterSamples = [];
    (window as Window & { gutterSamplingDone?: boolean }).gutterSamplingDone = false;
    const start = performance.now();
    const tick = (): void => {
      // What the eye sees: the element's opacity times every ancestor's.
      const seen = (element: Element): number => {
        let opacity = 1;

        for (let node: Element | null = element; node !== null; node = node.parentElement) {
          opacity *= Number(getComputedStyle(node).opacity);
        }

        return opacity;
      };
      const actions = document.querySelector('[data-blok-testid="toolbar-actions"]');
      const ghosts = [...document.querySelectorAll('[data-blok-toolbar-ghost]')].map(seen);

      window.gutterSamples?.push({
        t: performance.now() - start,
        actions: actions === null ? -1 : seen(actions),
        ghosts,
      });
      if (performance.now() - start < duration) {
        requestAnimationFrame(tick);
      } else {
        (window as Window & { gutterSamplingDone?: boolean }).gutterSamplingDone = true;
      }
    };

    requestAnimationFrame(tick);
  }, ms);
};

const samples = async (page: Page): Promise<Array<{ t: number; actions: number; ghosts: number[] }>> => {
  await page.waitForFunction(() => (window as Window & { gutterSamplingDone?: boolean }).gutterSamplingDone === true);

  return page.evaluate(() => window.gutterSamples ?? []);
};

const waitForGutterVisible = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => {
    const actions = document.querySelector('[data-blok-testid="toolbar-actions"]');

    if (actions === null) {
      return false;
    }

    return Number(getComputedStyle(actions).opacity) === 1;
  });
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('the handle starts 36px and the "+" 60px left of the paragraph text, for every block', async ({ page }) => {
  await create(page);

  const paragraph = (await textBox(page, 'Plain paragraph')).left;

  for (const text of ['Plain paragraph', 'A to-do', 'A heading', 'A bullet']) {
    await hover(page, text);

    const handle = await page.getByTestId('settings-toggler').boundingBox();
    const plus = await page.getByTestId('plus-button').boundingBox();

    expect({ text, handle: (handle?.x ?? 0) - paragraph, plus: (plus?.x ?? 0) - paragraph })
      .toEqual({ text, handle: expect.closeTo(-36, 0) as unknown as number, plus: expect.closeTo(-60, 0) as unknown as number });
    expect(handle?.width).toBe(18);
    expect(plus?.width).toBe(24);
  }
});

test('the gutter fades in, and fades in again on the next block while the old one fades out', async ({ page }) => {
  await create(page);

  await startSampling(page, 400);
  await hover(page, 'Plain paragraph');

  const first = await samples(page);

  expect(first.some((sample) => sample.actions > 0.05 && sample.actions < 0.95)).toBe(true);
  expect(first.at(-1)?.actions).toBe(1);

  await startSampling(page, 400);
  await hover(page, 'A to-do');

  const second = await samples(page);

  expect(second.some((sample) => sample.actions > 0.05 && sample.actions < 0.95)).toBe(true);
  expect(second.some((sample) => sample.ghosts.some((opacity) => opacity > 0.05 && opacity < 0.95))).toBe(true);
  expect(second.at(-1)?.actions).toBe(1);
  expect(second.at(-1)?.ghosts).toEqual([]);
});

test('leaving the blocks fades the gutter out where it was', async ({ page }) => {
  await create(page);

  await hover(page, 'Plain paragraph');
  await waitForGutterVisible(page);
  await startSampling(page, 400);
  await page.mouse.move(5, 5);

  const all = await samples(page);

  expect(all.some((sample) => sample.ghosts.some((opacity) => opacity > 0.05 && opacity < 0.95))).toBe(true);
  expect(all.at(-1)?.ghosts).toEqual([]);
});

test('with reduced motion the gutter shows at once and leaves no fading copy', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await create(page);

  await hover(page, 'Plain paragraph');
  await waitForGutterVisible(page);
  await startSampling(page, 200);
  await hover(page, 'A to-do');

  const all = await samples(page);

  expect(all.every((sample) => sample.actions === 1 || sample.actions === -1 || sample.actions === 0)).toBe(true);
  expect(all.every((sample) => sample.ghosts.length === 0)).toBe(true);
});
