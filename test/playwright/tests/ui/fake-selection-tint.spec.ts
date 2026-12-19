import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * The fake selection (a menu input has focus) is Notion's gray, not the native blue
 * (USER 2026-12-15). It covers the same text as the native one. Both are translucent,
 * so a fake line that overlaps its neighbour, or two spans that overlap, shows as a
 * darker seam. Checked on pixels against a shot with nothing selected.
 */

const HOLDER_ID = 'blok';
/** Per channel, in levels. */
const TOLERANCE = 4;
const TEXT = 'A long line of text that wraps across several lines, with <b>bold words in the middle of it</b> and <i>italic ones</i> after them, so the selection runs over many spans and line breaks before it ends here.';

type Counts = { once: number; twice: number };

const shot = async (page: Page): Promise<string> => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  // The inline toolbar opens on the selection, on its own timing, and covers some of the
  // selected lines in one shot but not the other. Count the text, not the toolbar.
  return (await page.locator(`#${HOLDER_ID} [contenteditable]`).first().screenshot({
    caret: 'hide',
    animations: 'disabled',
    style: '[data-blok-testid="inline-toolbar"], [data-blok-popover] { visibility: hidden !important; }',
  })).toString('base64');
};

/** Pixels carrying the tint once and twice, against the bare shot. */
const tinted = (page: Page, bare: string, painted: string, token: string): Promise<Counts> => page.evaluate(async ({ a, b, tolerance, color }) => {
  const decode = async (image: string): Promise<ImageData> => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;

    context.drawImage(bitmap, 0, 0);

    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  };
  const probe = document.createElement('div');

  probe.style.backgroundColor = `var(${color})`;
  document.querySelector('[data-blok-interface]')?.appendChild(probe);
  const [ r, g, bl, alpha = 1 ] = (getComputedStyle(probe).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);

  probe.remove();
  const [ base, seen ] = await Promise.all([ decode(a), decode(b) ]);
  const tint = (pixel: number[]): number[] => pixel.map((v, i) => v * (1 - alpha) + [ r, g, bl ][i] * alpha);
  const near = (x: number[], y: number[]): boolean => x.every((v, i) => Math.abs(v - y[i]) <= tolerance);
  const counts = { once: 0, twice: 0 };
  const paper = Array.from(base.data.slice(0, 3));

  for (let i = 0; i < base.data.length; i += 4) {
    const before = Array.from(base.data.slice(i, i + 3));
    const after = Array.from(seen.data.slice(i, i + 3));

    // Only bare paper, away from glyphs in either shot: wrapped text can move a glyph
    // edge by a pixel, and a light glyph edge on dark paper can match a doubled gray tint.
    const pixel = i / 4;
    const x = pixel % base.width;
    const neighbours = [ pixel - 1, pixel + 1, pixel - base.width, pixel + base.width ]
      .filter((n) => n >= 0 && n < base.width * base.height && (n !== pixel - 1 || x > 0) && (n !== pixel + 1 || x < base.width - 1));
    const isPaper = (rgb: number[]): boolean => near(rgb, paper) || near(rgb, tint(paper)) || near(rgb, tint(tint(paper)));
    const nearGlyph = neighbours.some((n) => !isPaper(Array.from(base.data.slice(n * 4, n * 4 + 3))) || !isPaper(Array.from(seen.data.slice(n * 4, n * 4 + 3))));

    if (!near(before, paper) || nearGlyph) {
      continue;
    }
    if (near(after, tint(before))) {
      counts.once++;
    } else if (near(after, tint(tint(before)))) {
      counts.twice++;
    }
  }

  return counts;
}, { a: bare, b: painted, tolerance: TOLERANCE, color: token });

test.describe('the fake text selection is gray over the same text', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.setViewportSize({ width: 700, height: 600 });
  });

  for (const scheme of [ 'light', 'dark' ] as const) {
    test(`gray tint, no darker seams between lines or spans (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(async ({ holder, text }) => {
        const host = document.createElement('div');

        host.id = holder;
        host.style.width = '420px';
        document.body.appendChild(host);
        const blok = new window.Blok({ holder, data: { blocks: [ { type: 'paragraph', data: { text } } ] } });

        window.blokInstance = blok;
        await blok.isReady;
      }, { holder: HOLDER_ID, text: TEXT });

      const editable = page.locator(`#${HOLDER_ID} [contenteditable]`).first();
      const select = (): Promise<void> => editable.evaluate((el) => {
        const range = document.createRange();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nodes: Text[] = [];

        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          nodes.push(node as Text);
        }
        range.setStart(nodes[0], 2);
        range.setEnd(nodes[nodes.length - 1], 20);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
      });

      await editable.click();
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      const bare = await shot(page);

      await select();
      const native = await tinted(page, bare, await shot(page), '--blok-blue-fill-text-selection-overlay');

      await page.evaluate(() => {
        window.blokInstance?.selection.setFakeBackground();
        window.getSelection()?.removeAllRanges();
      });
      const painted = await shot(page);
      const fake = await tinted(page, bare, painted, '--blok-gray-fill-soft-overlay');
      const blue = await tinted(page, bare, painted, '--blok-blue-fill-text-selection-overlay');

      expect(blue.once).toBeLessThan(native.once / 20);
      expect(native.once).toBeGreaterThan(1000);
      expect(fake.twice).toBe(0);
      // The same area, give or take the ends of the lines and lighter gray AA edges.
      expect(Math.abs(fake.once - native.once) / native.once, JSON.stringify({ native, fake })).toBeLessThan(0.1);
    });
  }
});
