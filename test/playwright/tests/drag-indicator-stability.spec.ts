import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { expect, gotoTestPage, test } from './helpers/shared-page';

const SETTINGS_BUTTON_SELECTOR = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

interface IndicatorLogEntry {
  t: number;
  id: string | null;
  edge: string | null;
}

declare global {
  interface Window {
    __indicatorLog?: IndicatorLogEntry[];
    __fadeStarts?: number;
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const FIXTURE: OutputData = {
  blocks: [
    { type: 'header', data: { text: 'Grade description', level: 2 } },
    { type: 'paragraph', data: { text: 'a paragraph with bold, italic and colored text.' } },
    { type: 'list', data: { style: 'unordered', items: [{ content: 'An unordered list item', items: [] }] } },
    { type: 'list', data: { style: 'ordered', items: [{ content: 'An ordered list item', items: [] }] } },
    { type: 'list', data: { style: 'ordered', items: [{ content: 'A second ordered list item', items: [] }] } },
    { type: 'paragraph', data: { text: 'A trailing paragraph' } },
  ],
};

const createBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async (initialData) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById('blok')?.remove();

    const container = document.createElement('div');

    container.id = 'blok';
    document.body.appendChild(container);

    const blok = new window.Blok({ holder: 'blok', data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, FIXTURE);
};

/**
 * Records the indicator state at the end of every animation frame, so the log
 * shows what the USER sees (a paint-time sample), not the intra-task attribute
 * churn that never reaches the screen.
 */
const installIndicatorProbe = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    window.__indicatorLog = [];

    const sample = (): void => {
      const el = document.querySelector('[data-drop-indicator]');
      const log = window.__indicatorLog;

      if (log) {
        log.push({
          t: Math.round(performance.now()),
          id: el?.getAttribute('data-blok-id') ?? null,
          edge: el?.getAttribute('data-drop-indicator') ?? null,
        });
      }
      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  });
};

test.describe('drop indicator stability', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('indicator stays visible while the cursor jiggles inside one drop slot', async ({ page }) => {
    await createBlok(page);

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Grade description' }).first();
    const sourceBox = await source.boundingBox();

    if (!sourceBox) {
      throw new Error('missing bounding box for the source block');
    }

    // A raw mouse move, not locator.hover(): Firefox never settles the hover
    // action on a block holder, and all this needs is the pointer over the block
    // so the drag handle appears.
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);

    const settings = page.locator(SETTINGS_BUTTON_SELECTOR);

    await expect(settings).toBeVisible();

    const settingsBox = await settings.boundingBox();
    const above = page.getByTestId('block-wrapper').filter({ hasText: 'An ordered list item' }).first();
    const target = page.getByTestId('block-wrapper').filter({ hasText: 'A second ordered list item' }).first();
    const aboveBox = await above.boundingBox();
    const targetBox = await target.boundingBox();

    if (!settingsBox || !aboveBox || !targetBox) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(settingsBox.x + settingsBox.width / 2, settingsBox.y + settingsBox.height / 2);
    await page.mouse.down();

    // Park on the seam BETWEEN two blocks — exactly where the drop line is
    // painted, so this is the position a user naturally hovers when aiming at
    // that line. Two list items overlap by 10px (block-gaps.css); the seam is
    // the middle of that overlap.
    const x = targetBox.x + 40;
    const y = Math.round((aboveBox.y + aboveBox.height + targetBox.y) / 2);

    await page.mouse.move(x, y, { steps: 15 });

    await page.waitForFunction(
      () => document.querySelector('[data-drop-indicator]') !== null,
      { timeout: 2000 }
    );

    await installIndicatorProbe(page);

    // Jiggle by 1px — a hand holding the block still, not aiming somewhere new.
    // Each move waits for the probe to sample several more frames, so the log
    // covers the paints that follow every move.
    for (let i = 0; i < 40; i++) {
      await page.mouse.move(x + (i % 2), y + ((i >> 1) % 2));

      const sampledSoFar = await page.evaluate(() => window.__indicatorLog?.length ?? 0);

      await page.waitForFunction(
        target => (window.__indicatorLog?.length ?? 0) >= target,
        sampledSoFar + 3
      );
    }

    const log = await page.evaluate(() => window.__indicatorLog ?? []);

    await page.mouse.up();

    // Every sampled frame must still show the line on the same block and edge:
    // no frame without an indicator, and no thrash between targets.
    const distinctStates = new Set(log.map(entry => `${entry.id}:${entry.edge}`));

    expect(log.length).toBeGreaterThan(40);
    expect(log.filter(entry => entry.edge === null)).toHaveLength(0);
    expect([...distinctStates]).toHaveLength(1);
  });

  test('the line fades in again on every move, also inside one drop slot', async ({ page }) => {
    await createBlok(page);

    const boxOf = async (text: string): Promise<{ x: number; y: number; width: number; height: number }> => {
      const box = await page.getByTestId('block-wrapper').filter({ hasText: text }).first().boundingBox();

      if (box === null) {
        throw new Error(`no box for "${text}"`);
      }

      return box;
    };
    const sourceBox = await boxOf('Grade description');

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);

    const settings = page.locator(SETTINGS_BUTTON_SELECTOR);

    await expect(settings).toBeVisible();

    const settingsBox = await settings.boundingBox();
    const target = await boxOf('A trailing paragraph');

    if (settingsBox === null) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(settingsBox.x + settingsBox.width / 2, settingsBox.y + settingsBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 40, target.y + target.height - 4, { steps: 10 });
    await expect(page.locator('[data-drop-indicator="bottom"]')).toHaveCount(1);

    /** How far the line's fade got: 0 to 200 ms, null once it ended. */
    const fade = (): Promise<number | null> => page.evaluate(() => {
      const line = document.querySelector('[data-drop-indicator]')?.getAnimations({ subtree: true })
        .find(animation => animation instanceof CSSAnimation && animation.animationName === 'blok-drop-fade-in');

      return line === undefined ? null : Number(line.currentTime);
    });

    for (const step of [1, 2, 3]) {
      await expect.poll(fade).toBeNull();
      await page.evaluate(() => {
        window.__fadeStarts = 0;
        document.addEventListener('animationstart', event => {
          if (event.animationName === 'blok-drop-fade-in') {
            window.__fadeStarts = (window.__fadeStarts ?? 0) + 1;
          }
        }, { once: true });
      });
      await page.mouse.move(target.x + 40 + step, target.y + target.height - 4);
      await expect.poll(() => page.evaluate(() => window.__fadeStarts)).toBe(1);
    }

    await page.mouse.up();
  });
});
