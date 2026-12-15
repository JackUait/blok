import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * A flash is the selection plate shown for a moment: one tint drawn OVER the
 * block, so an opaque card shows it too, and never a second tint on a child.
 * Checked on pixels, with the browser clock paused so the plate holds still.
 */

const HOLDER_ID = 'blok';
const TOLERANCE = 5;

type Rgba = { r: number; g: number; b: number; a: number };
type Counts = { ok: number; untinted: number; double: number; other: number };

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

const selectionColor = async (page: Page): Promise<Rgba> => {
  const color = await page.evaluate(() => {
    const probe = document.createElement('div');

    probe.style.backgroundColor = 'var(--blok-blue-fill-selection-overlay)';
    document.querySelector('[data-blok-interface]')?.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;

    probe.remove();

    return value;
  });
  const [ r, g, b, a = 1 ] = (color.match(/[\d.]+/g) ?? []).map(Number);

  return { r, g, b, a };
};

const shot = async (page: Page): Promise<string> => (await page.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64');

/** Viewport box of a block's content wrapper, inset so its rounded corners are left out. */
const contentBox = (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => page.evaluate((blockId) => {
  const rect = document.querySelector(`[data-blok-id="${blockId}"] > [data-blok-element-content]`)?.getBoundingClientRect();

  if (rect === undefined) {
    throw new Error(`no content for ${blockId}`);
  }

  return { x: rect.left + 6, y: rect.top + 6, width: rect.width - 12, height: rect.height - 12 };
}, id);

/** How a grid of pixels in `box` changed from `before` to `after`: one tint, none, two, or something else. */
const compare = (page: Page, before: string, after: string, box: { x: number; y: number; width: number; height: number }, color: Rgba): Promise<Counts> => page.evaluate(async ({ a, b, area, sel, tolerance }) => {
  const decode = async (image: string): Promise<CanvasRenderingContext2D> => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;

    context.drawImage(bitmap, 0, 0);

    return context;
  };
  const [ first, second ] = await Promise.all([ decode(a), decode(b) ]);
  const scale = first.canvas.width / window.innerWidth;
  const tint = (base: number[]): number[] => base.map((v, i) => v * (1 - sel.a) + [ sel.r, sel.g, sel.b ][i] * sel.a);
  const near = (x: number[], y: number[]): boolean => x.every((v, i) => Math.abs(v - y[i]) <= tolerance);
  const counts = { ok: 0, untinted: 0, double: 0, other: 0 };

  for (let k = 0; k < 12 * 6; k++) {
    const x = Math.floor((area.x + (((k % 12) + 0.5) / 12) * area.width) * scale);
    const y = Math.floor((area.y + ((Math.floor(k / 12) + 0.5) / 6) * area.height) * scale);
    const base = Array.from(first.getImageData(x, y, 1, 1).data.slice(0, 3));
    const seen = Array.from(second.getImageData(x, y, 1, 1).data.slice(0, 3));
    const once = tint(base);

    if (near(seen, once)) {
      counts.ok++;
    } else if (near(seen, base)) {
      counts.untinted++;
    } else if (near(seen, tint(once))) {
      counts.double++;
    } else {
      counts.other++;
    }
  }

  return counts;
}, { a: before, b: after, area: box, sel: color, tolerance: TOLERANCE });

const expectOneTint = (counts: Counts, label: string): void => {
  const total = counts.ok + counts.untinted + counts.double + counts.other;

  expect(counts.ok / total, `${label} ${JSON.stringify(counts)}`).toBeGreaterThanOrEqual(0.8);
  expect(counts.double, `${label} ${JSON.stringify(counts)}`).toBe(0);
};

test.describe('a flash is the selection plate for a moment', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoTestPage(page);
  });

  const opaqueBlocks: Array<[string, OutputData['blocks'][number]]> = [
    [ 'code', { id: 'opaque', type: 'code', data: { code: 'const answer = 42;\nconst more = 43;', language: 'javascript' } } ],
    [ 'callout', { id: 'opaque', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: 'gray' }, content: [ 'opaque-p' ] } ],
  ];

  for (const [ tool, block ] of opaqueBlocks) {
    test(`a flash on a ${tool} card is drawn over the card, and gone after 750ms`, async ({ page }) => {
      const blocks: OutputData['blocks'] = [
        { id: 'top', type: 'paragraph', data: { text: 'Above' } },
        block,
        ...(tool === 'callout' ? [ { id: 'opaque-p', type: 'paragraph', data: { text: 'Inside the callout' }, parent: 'opaque' } ] : []),
      ];

      await page.clock.install();
      await mount(page, blocks);
      await page.mouse.move(1, 1);

      const color = await selectionColor(page);
      const box = await contentBox(page, 'opaque');
      const before = await shot(page);

      await page.evaluate(() => window.blokInstance?.blocks.scrollToBlock?.('opaque', { select: false }));

      const holder = page.locator('[data-blok-id="opaque"]');

      await expect(holder.locator('[data-blok-element-content]').first()).toHaveAttribute('data-blok-flash', '');
      await expect(holder).not.toHaveAttribute('data-blok-selected', 'true');

      expectOneTint(await compare(page, before, await shot(page), box, color), tool);

      await page.clock.runFor(750);
      await expect(holder.locator('[data-blok-element-content]').first()).not.toHaveAttribute('data-blok-flash');

      const after = await compare(page, before, await shot(page), box, color);

      expect(after.untinted, JSON.stringify(after)).toBeGreaterThanOrEqual(after.ok + after.untinted + after.double + after.other - 2);
    });
  }

  test('the spring-loaded toggle flashes once: its child is not tinted twice', async ({ page }) => {
    await mount(page, [
      { id: 'tog', type: 'toggle', data: { text: 'Closed toggle', isOpen: false }, content: [ 'tog-child' ] },
      { id: 'tog-child', type: 'paragraph', data: { text: 'A child line inside the toggle' }, parent: 'tog' },
      { id: 'drag', type: 'paragraph', data: { text: 'Drag me' } },
    ]);

    const color = await selectionColor(page);
    const dragBlock = page.locator('[data-blok-id="drag"]');

    await dragBlock.hover();
    const handle = page.locator('[data-blok-interface] [data-blok-testid="settings-toggler"]');

    await expect(handle).toBeVisible();
    const handleBox = await handle.boundingBox();
    const toggleTitle = await page.locator('[data-blok-id="tog"]').boundingBox();

    if (handleBox === null || toggleTitle === null) {
      throw new Error('no box');
    }

    await page.clock.install();
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    // The right end of the title row keeps the drag ghost off the child line.
    await page.mouse.move(toggleTitle.x + toggleTitle.width - 20, toggleTitle.y + 12, { steps: 15 });
    await expect(page.locator('[data-blok-interface="blok"]')).toHaveAttribute('data-blok-dragging', 'true');

    await page.clock.runFor(500);
    const toggle = page.locator('[data-blok-id="tog"]');

    await expect(toggle.locator('[data-blok-element-content]').first()).toHaveAttribute('data-blok-flash', '');
    await expect(page.locator('[data-blok-id="tog-child"]')).toBeVisible();

    const child = await contentBox(page, 'tog-child');
    const during = await shot(page);

    await page.clock.runFor(750);
    await expect(toggle.locator('[data-blok-element-content]').first()).not.toHaveAttribute('data-blok-flash');
    const after = await shot(page);

    // `after` is the open toggle with no tint; the child must carry exactly one tint during the flash.
    expectOneTint(await compare(page, after, during, child, color), 'toggle child');

    await page.mouse.up();
  });
});
