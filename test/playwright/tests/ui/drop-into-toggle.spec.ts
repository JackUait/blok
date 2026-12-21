import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/*
 * A drop into an empty toggle, as in Notion's "Onto" drop: a square fill over
 * the whole toggle (rgba(35, 131, 226, 0.14)) and nothing else. No drop line,
 * no side bar, no list lead-in, no container tint, and no flash when a
 * closed toggle springs open under the pointer. It holds for the toggle list
 * item and for toggle headings 1, 2 and 3, closed or open, and from the left
 * part of the block too, where a side (new column) drop would otherwise win.
 */

const SETTINGS_BUTTON = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const INTO_BG = 'rgba(35, 131, 226, 0.14)';

declare global {
  interface Window {
    flashesSeen?: number;
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type ToggleBlock = OutputData['blocks'][number];

const toggleOf = (kind: string, isOpen: boolean): ToggleBlock => kind === 'toggle'
  ? { id: 't', type: 'toggle', data: { text: 'Toggle', isOpen } }
  : { id: 't', type: 'header', data: { text: 'Toggle heading', level: Number(kind.slice(1)), isToggleable: true, isOpen } };

const createBlok = async (page: Page, toggle: ToggleBlock): Promise<void> => {
  await page.evaluate(async (target) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById('blok')?.remove();

    const container = document.createElement('div');

    container.id = 'blok';
    document.body.appendChild(container);

    const blok = new window.Blok({
      holder: 'blok',
      data: {
        blocks: [
          { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
          { id: 'mid', type: 'paragraph', data: { text: 'Between' } },
          target,
          { id: 'end', type: 'paragraph', data: { text: 'End' } },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, toggle);
};

const box = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const rect = await page.locator(selector).first().boundingBox();

  if (!rect) {
    throw new Error(`missing box for ${selector}`);
  }

  return rect;
};

/** Counts every flash from now on: one lasts 950ms, so a later read could miss it. */
const watchFlashes = async (page: Page): Promise<void> => page.evaluate(() => {
  window.flashesSeen = 0;
  new MutationObserver((records) => {
    window.flashesSeen = (window.flashesSeen ?? 0)
      + records.filter(record => record.target instanceof Element && record.target.hasAttribute('data-blok-flash')).length;
  }).observe(document.body, { attributes: true, attributeFilter: ['data-blok-flash'], subtree: true });
});

const startDrag = async (page: Page): Promise<void> => {
  const source = await box(page, '[data-blok-id="src"] [data-blok-element-content]');

  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);

  const handle = page.locator(SETTINGS_BUTTON);

  await expect(handle).toBeVisible();

  const handleBox = await box(page, SETTINGS_BUTTON);

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
};

/** Moves over the toggle's title row, `fx` across its content box. */
const hoverToggle = async (page: Page, fx: number): Promise<void> => {
  const content = await box(page, '[data-blok-id="t"] [data-blok-element-content]');
  const title = await box(page, '[data-blok-id="t"] [contenteditable="true"]');

  await page.mouse.move(content.x + content.width * fx, title.y + title.height / 2, { steps: 15 });
};

/** What the drag paints: every indicator, lead-in and tint on the page, and the fill's look. */
const paint = async (page: Page): Promise<{ indicators: string[]; leads: number; tints: number; flashes: number; background: string; radius: string }> =>
  page.evaluate(() => {
    const indicators = Array.from(document.querySelectorAll('[data-drop-indicator]'))
      .map(el => `${el.getAttribute('data-blok-id') ?? el.tagName}:${el.getAttribute('data-drop-indicator') ?? ''}`);
    const holder = document.querySelector('[data-blok-id="t"]');
    const before = holder === null ? null : getComputedStyle(holder, '::before');

    return {
      indicators,
      leads: document.querySelectorAll('[data-drop-indicator-lead]').length,
      tints: document.querySelectorAll('[data-blok-drop-parent]').length,
      flashes: window.flashesSeen ?? 0,
      background: before?.backgroundColor ?? '',
      radius: before?.borderTopLeftRadius ?? '',
    };
  });

const FILL_ONLY = { indicators: ['t:into'], leads: 0, tints: 0, flashes: 0, background: INTO_BG, radius: '0px' };

test.describe('drop into an empty toggle', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
  });

  for (const kind of ['toggle', 'h1', 'h2', 'h3']) {
    for (const isOpen of [false, true]) {
      test(`an empty ${isOpen ? 'open' : 'closed'} ${kind} shows only the fill, and the drop lands inside`, async ({ page }) => {
        await createBlok(page, toggleOf(kind, isOpen));
        await watchFlashes(page);

        const toggleState = page.locator('[data-blok-id="t"] [data-blok-toggle-open]').first();
        const stateBefore = await toggleState.getAttribute('data-blok-toggle-open');

        await startDrag(page);
        // A quarter across: inside the side (new column) zone of other blocks.
        await hoverToggle(page, 0.25);

        await expect.poll(() => paint(page)).toEqual(FILL_ONLY);

        // Notion never opens a toggle under a drag (no spring-open); the drop still
        // goes into it, with the fill alone.
        await hoverToggle(page, 0.5);
        await expect(toggleState).toHaveAttribute('data-blok-toggle-open', stateBefore ?? '');

        await expect.poll(() => paint(page)).toEqual(FILL_ONLY);

        await page.mouse.up();

        const saved = await page.evaluate(async () => window.blokInstance?.save());

        expect(saved?.blocks.find(block => block.id === 'src')?.parent).toBe('t');
      });
    }
  }

  test('an open empty toggle takes the drop from its title\'s middle, and its last 21px drop after it, as Notion\'s', async ({ page }) => {
    await createBlok(page, toggleOf('toggle', true));
    await openFixtureToggles(page, { blocks: [toggleOf('toggle', true)] });
    await startDrag(page);

    const content = await box(page, '[data-blok-id="t"] [data-blok-element-content]');
    const title = await box(page, '[data-blok-id="t"] [contenteditable="true"]');
    const holder = await box(page, '[data-blok-id="t"]');
    const x = content.x + content.width / 2;
    const middle = title.y + title.height / 2;
    const bottom = holder.y + holder.height;

    await page.mouse.move(x, middle - 3, { steps: 15 });
    await expect.poll(() => paint(page).then(p => p.indicators)).toEqual(['mid:bottom']);

    await page.mouse.move(x, middle + 2, { steps: 4 });
    await expect.poll(() => paint(page)).toEqual(FILL_ONLY);

    await page.mouse.move(x, bottom - 23, { steps: 4 });
    await expect.poll(() => paint(page)).toEqual(FILL_ONLY);

    await page.mouse.move(x, bottom - 19, { steps: 4 });
    await expect.poll(() => paint(page).then(p => [p.indicators, p.tints])).toEqual([['t:bottom'], 0]);

    await page.mouse.up();

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks.map(block => [block.id, block.parent ?? null])).toEqual([['mid', null], ['t', null], ['src', null], ['end', null]]);
  });

  test('the top edge of an empty toggle still drops above it, with a line', async ({ page }) => {
    await createBlok(page, toggleOf('h2', false));
    await startDrag(page);

    const content = await box(page, '[data-blok-id="t"] [data-blok-element-content]');

    await page.mouse.move(content.x + content.width / 2, content.y + 2, { steps: 15 });

    await expect.poll(() => paint(page).then(p => p.indicators)).toEqual(['mid:bottom']);

    await page.mouse.up();

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks.map(block => block.id)).toEqual(['mid', 'src', 't', 'end']);
  });
});
