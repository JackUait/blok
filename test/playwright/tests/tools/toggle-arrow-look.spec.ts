import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const DATA: OutputData = {
  blocks: [
    { id: 'full', type: 'toggle', data: { text: 'Three blocks inside' }, content: ['full-child'] },
    { id: 'full-child', type: 'paragraph', data: { text: 'A child' }, parent: 'full' },
    { id: 'empty', type: 'toggle', data: { text: 'Nothing inside' } },
    { id: 'full-heading', type: 'header', data: { text: 'Heading with content', level: 2, isToggleable: true }, content: ['heading-child'] },
    { id: 'heading-child', type: 'paragraph', data: { text: 'A child' }, parent: 'full-heading' },
    { id: 'empty-heading', type: 'header', data: { text: 'Empty heading', level: 2, isToggleable: true } },
    { id: 'heading-1', type: 'header', data: { text: 'Heading 1', level: 1, isToggleable: true } },
    { id: 'heading-3', type: 'header', data: { text: 'Heading 3', level: 3, isToggleable: true } },
    { id: 'plain', type: 'paragraph', data: { text: 'Plain text' } },
  ],
};

const createBlok = async (page: Page, readOnly: boolean): Promise<void> => {
  await page.evaluate(async ({ holder, data, readOnlyMode }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data, readOnly: readOnlyMode });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: DATA, readOnlyMode: readOnly });
};

const block = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`);
const arrow = (page: Page, id: string) => block(page, id).locator('[data-blok-toggle-arrow]').first();

const paint = async (page: Page, id: string): Promise<{ fill: string; stroke: string; ink: string }> =>
  arrow(page, id).evaluate((pill) => {
    const path = pill.querySelector('path');

    if (path === null) {
      throw new Error('The arrow has no drawing');
    }

    const style = getComputedStyle(path);

    const inkHost = pill.closest('[data-blok-interface="blok"]') ?? document.body;

    return { fill: style.fill, stroke: style.stroke, ink: getComputedStyle(inkHost).color };
  });

// Notion's caret, measured 2026-12-15 in a toggle and in toggle headings 1-3:
// ink 8.361 by 9.541 at every level, its centre on the box centre across the
// arrow and 0.381 px past it toward the tip.
const NOTION_INK = { across: 8.361, along: 9.541, towardTip: 0.381 };
const LINE = 1.25;

const ink = async (page: Page, id: string): Promise<{ width: number; height: number; dx: number; dy: number }> =>
  arrow(page, id).evaluate((pill, line) => {
    const svg = pill.querySelector('svg');
    const path = svg?.querySelector('path');

    if (!svg || !path) {
      throw new Error('The arrow has no drawing');
    }

    const box = svg.getBoundingClientRect();
    const shape = path.getBoundingClientRect();

    return {
      width: shape.width + line,
      height: shape.height + line,
      dx: shape.left + shape.width / 2 - (box.left + box.width / 2),
      dy: shape.top + shape.height / 2 - (box.top + box.height / 2),
    };
  }, LINE);

test.describe('Toggle arrow look', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const [name, full, empty] of [
    ['toggle', 'full', 'empty'],
    ['toggle heading', 'full-heading', 'empty-heading'],
  ] as const) {
    test(`${name}: a filled triangle with content, a hollow one when empty, the same ink`, async ({ page }) => {
      await createBlok(page, false);
      await expect(block(page, full).locator('[data-blok-toggle-empty="false"]').first()).toBeAttached();

      const withContent = await paint(page, full);
      const withNothing = await paint(page, empty);

      expect(withContent.fill).toBe(withContent.stroke);
      expect(withNothing.fill).toBe('none');
      expect(withNothing.stroke).toBe(withContent.stroke);
      expect(withContent.stroke).toBe(withContent.ink);
    });
  }

  for (const id of ['full', 'full-heading', 'heading-1', 'heading-3']) {
    test(`${id}: the triangle is Notion's size and place, closed and open`, async ({ page }) => {
      await createBlok(page, false);

      const closed = await ink(page, id);

      expect(closed.width).toBeCloseTo(NOTION_INK.across, 1);
      expect(closed.height).toBeCloseTo(NOTION_INK.along, 1);
      expect(closed.dx).toBeCloseTo(NOTION_INK.towardTip, 1);
      expect(closed.dy).toBeCloseTo(0, 1);

      await arrow(page, id).click();
      await expect(arrow(page, id)).toHaveAttribute('aria-expanded', 'true');
      // The svg turns in a 200ms transition. dy nears its end value before the
      // turn ends, so wait for the turn itself, or the width is read mid-turn.
      await arrow(page, id).evaluate(async (pill) => {
        await Promise.all((pill.querySelector('svg')?.getAnimations() ?? []).map(async (turn) => turn.finished));
      });

      const open = await ink(page, id);

      expect(open.width).toBeCloseTo(NOTION_INK.along, 1);
      expect(open.height).toBeCloseTo(NOTION_INK.across, 1);
      expect(open.dx).toBeCloseTo(0, 1);
    });
  }

  // Notion, 2026-12-15: the title starts 13.44 px past the closed caret's tip in a
  // toggle list and 9.44 px in toggle headings 1-4.
  for (const [id, gap] of [['full', 13.44], ['full-heading', 9.44], ['heading-1', 9.44], ['heading-3', 9.44]] as const) {
    test(`${id}: the title starts ${gap} px past the arrow's tip, as in Notion`, async ({ page }) => {
      await createBlok(page, false);

      const measured = await block(page, id).evaluate((holder, line) => {
        const path = holder.querySelector('[data-blok-toggle-arrow] path');
        const title = holder.querySelector('[data-blok-toggle-content], h1, h2, h3, h4, h5, h6');

        if (!path || !title) {
          throw new Error('Missing arrow or title');
        }

        const range = document.createRange();

        range.selectNodeContents(title);

        return range.getClientRects()[0].left - (path.getBoundingClientRect().right + line / 2);
      }, LINE);

      expect(measured).toBeCloseTo(gap, 1);
    });
  }

  // Notion, 2026-12-16, toggle list and toggle headings 1-4: the arrow's hover
  // box is 24 x 24, starts on the text edge and is centred on the title's first line.
  for (const id of ['full', 'full-heading', 'heading-1', 'heading-3']) {
    test(`${id}: the arrow's hover box is Notion's 24 px square on the text edge`, async ({ page }) => {
      await createBlok(page, false);

      const measured = await page.evaluate((blockId) => {
        const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
        const pill = holder?.querySelector('[data-blok-toggle-arrow]');
        const title = holder?.querySelector('[data-blok-toggle-content], h1, h2, h3, h4, h5, h6');
        const plain = document.querySelector('[data-blok-id="plain"] [contenteditable="true"]');

        if (!pill || !title || !plain) {
          throw new Error('Missing arrow, title or plain paragraph');
        }

        const range = document.createRange();

        range.selectNodeContents(plain);

        const textEdge = range.getClientRects()[0].left;
        const style = getComputedStyle(title);
        const lineCentre = title.getBoundingClientRect().top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2;
        const box = pill.getBoundingClientRect();

        return {
          width: box.width,
          height: box.height,
          left: box.left - textEdge,
          centre: box.top + box.height / 2 - lineCentre,
        };
      }, id);

      expect(measured.width).toBeCloseTo(24, 1);
      expect(measured.height).toBeCloseTo(24, 1);
      expect(measured.left).toBeCloseTo(0, 1);
      expect(Math.abs(measured.centre)).toBeLessThan(0.6);
    });
  }

  test('read-only: a click on the title opens and closes the toggle', async ({ page }) => {
    await createBlok(page, true);

    const title = block(page, 'full').locator('[data-blok-toggle-content]').first();
    const child = block(page, 'full-child');

    await expect(child).toBeHidden();
    await title.click();
    await expect(child).toBeVisible();
    await expect(arrow(page, 'full')).toHaveAttribute('aria-expanded', 'true');
    await title.click();
    await expect(child).toBeHidden();
    await expect(title).toHaveCSS('cursor', 'pointer');
  });

  test('read-only: a click on a toggle heading title opens and closes it', async ({ page }) => {
    await createBlok(page, true);

    const title = block(page, 'full-heading').getByRole('heading', { name: 'Heading with content' });
    const child = block(page, 'heading-child');

    await expect(child).toBeHidden();
    await title.click();
    await expect(child).toBeVisible();
    await title.click();
    await expect(child).toBeHidden();
    await expect(title).toHaveCSS('cursor', 'pointer');
  });

  test('editable: a click on the title does not open the toggle', async ({ page }) => {
    await createBlok(page, false);

    await block(page, 'full').locator('[data-blok-toggle-content]').first().click();

    await expect(arrow(page, 'full')).toHaveAttribute('aria-expanded', 'false');
    await expect(block(page, 'full-child')).toBeHidden();
  });
});
