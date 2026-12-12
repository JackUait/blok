// spec: a playing audio drawing that is not rendered reads no box per frame
import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const HOLDER_ID = 'blok';
const PEAKS = Array.from({ length: 60 }, (_, i) => 0.2 + (i % 7) / 10);

/** An editor holding one full audio player with peaks and no cover, so it draws the ridgeline and the ink drop. */
const createAudioEditor = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder, peaks }) => {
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
      data: { blocks: [ { type: 'audio', data: { url: '/test/playwright/fixtures/audio/sample.mp3', title: 'Track', peaks } } ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, peaks: PEAKS });
};

/** Starts the drawings' frame loops the way a playing track does, without sound. */
const sendPlay = (page: Page): Promise<void> =>
  page.locator('[data-role="audio-media"]').evaluate((media) => {
    media.dispatchEvent(new Event('play'));
  });

/**
 * How many times the page reads a canvas box (getBoundingClientRect, clientWidth,
 * clientHeight) in `ms`. Each such read forces a style and layout flush when
 * anything is dirty, so a hidden drawing must make none.
 */
const canvasBoxReads = async (page: Page, ms: number): Promise<number> => page.evaluate(async (wait) => {
  const proto = HTMLCanvasElement.prototype;
  const counter = { reads: 0 };
  const rect = Element.prototype.getBoundingClientRect;
  const sizeOf = (key: 'clientWidth' | 'clientHeight'): ((this: Element) => number) | undefined =>
    Object.getOwnPropertyDescriptor(Element.prototype, key)?.get as ((this: Element) => number) | undefined;
  const width = sizeOf('clientWidth');
  const height = sizeOf('clientHeight');

  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element): DOMRect { counter.reads += 1; return rect.call(this); },
  });
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: Element): number { counter.reads += 1; return width?.call(this) ?? 0; } });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: Element): number { counter.reads += 1; return height?.call(this) ?? 0; } });
  await new Promise(resolve => setTimeout(resolve, wait));
  Reflect.deleteProperty(proto, 'getBoundingClientRect');
  Reflect.deleteProperty(proto, 'clientWidth');
  Reflect.deleteProperty(proto, 'clientHeight');

  return counter.reads;
}, ms);

test.describe('audio drawings in a hidden container', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await createAudioEditor(page);
    await expect(page.locator('[data-role="audio-waveform-canvas"]')).toBeAttached();
  });

  test('a playing track under display:none reads no canvas box', async ({ page }) => {
    await page.evaluate((holder) => {
      document.getElementById(holder)?.style.setProperty('display', 'none');
    }, HOLDER_ID);
    await sendPlay(page);

    await expect.poll(() => canvasBoxReads(page, 300)).toBe(0);
  });

  test('a playing track that is shown still draws its ridgeline every frame', async ({ page }) => {
    const canvas = page.locator('[data-role="audio-waveform-canvas"]');

    await sendPlay(page);

    await expect.poll(() => canvas.evaluate((el) => {
      const ctx = (el as HTMLCanvasElement).getContext('2d');
      const pixels = ctx?.getImageData(0, 0, (el as HTMLCanvasElement).width, (el as HTMLCanvasElement).height).data ?? [];

      return Array.from(pixels).some((value, i) => i % 4 === 3 && value > 0);
    })).toBe(true);
    // The loop still reads its box each frame when shown, so the hidden case is not vacuous.
    expect(await canvasBoxReads(page, 300)).toBeGreaterThan(10);
  });
});
