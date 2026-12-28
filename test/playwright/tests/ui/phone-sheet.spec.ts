import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { Finger, PHONE, holdForMenu, openBlok, openInsertSheet } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

interface Box { x: number; y: number; width: number; height: number }

const box = async (target: Locator): Promise<Box> => {
  const found = await target.boundingBox();

  if (found === null) throw new Error('not on screen');

  return found;
};
const still = (sheet: Locator): Promise<unknown> =>
  sheet.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
/** What a listener wrote on the page. It must be set before the finger lifts, so its `evaluate` is awaited and the result is read later. */
const kept = (page: Page, name: string): Promise<number> => page.evaluate((key) => Number(document.body.dataset[key] ?? NaN), name);
const openMenu = async (page: Page): Promise<Locator> => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: 'A line' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await holdForMenu(page, page.locator('[contenteditable="true"]').first());
  const sheet = page.getByTestId('block-tunes-popover').locator('[data-blok-popover-container]').first();

  await expect(sheet).toBeVisible();
  await still(sheet);

  return sheet;
};
const rows = (sheet: Locator): Locator => sheet.locator('[data-blok-popover-item]:not([data-blok-popover-item-html], [data-blok-hidden])');

test('the block menu is a half sheet from edge to edge, with a handle, its name and a close word', async ({ page }) => {
  const sheet = await openMenu(page);
  const at = await box(sheet);

  expect(at).toMatchObject({ x: 0, width: 390 });
  expect(at.y + at.height).toBeCloseTo(844, 0);
  expect(at.y / 844).toBeGreaterThanOrEqual(0.5);
  await expect(sheet).toHaveCSS('border-radius', '12px 12px 0px 0px');

  const handle = await box(sheet.getByTestId('popover-sheet-handle'));

  expect(handle).toMatchObject({ width: 38, height: 5 });
  expect(handle.x + handle.width / 2).toBeCloseTo(195, 0);
  expect(handle.y - at.y).toBeCloseTo(6, 0);

  const head = sheet.getByTestId('popover-header');
  const name = head.getByTestId('popover-header-text');

  expect((await box(head)).height).toBe(44);
  await expect(name).toHaveText('Actions');
  await expect(name).toHaveCSS('font-size', '16px');
  const named = await box(name);

  expect(named.x + named.width / 2).toBeCloseTo(195, 0);
  await expect(head.getByTestId('popover-header-back-button')).toHaveCount(0);
  const close = head.getByRole('button', { name: 'Close' });

  expect((await box(close)).height).toBe(44);
  await close.tap();
  await expect(sheet).toBeHidden();
});

test('rows of 45 stand in cards 16 from the edges, 16 apart', async ({ page }) => {
  const sheet = await openMenu(page);
  const first = rows(sheet).first();
  const at = await box(first);

  expect(at).toMatchObject({ x: 16, width: 358, height: 45 });
  await expect(first).toHaveCSS('border-start-start-radius', '10px');
  const icon = await box(first.locator('[data-blok-popover-item-icon] svg').first());
  const label = await box(first.locator('[data-blok-popover-item-title]'));

  expect(icon.x).toBeCloseTo(29, 0);
  expect(icon.width).toBe(20);
  expect(label.x).toBeCloseTo(62, 0);
  await expect(first.locator('[data-blok-popover-item-title]')).toHaveCSS('font-size', '17px');
  await expect(first.locator('[data-blok-popover-item-title]')).toHaveCSS('font-weight', '400');

  const boxes = await rows(sheet).evaluateAll((nodes) => nodes.map((node) => {
    const { top, bottom } = node.getBoundingClientRect();

    return { top, bottom, last: getComputedStyle(node).borderEndEndRadius === '10px' };
  }));
  const steps = boxes.slice(1).map((next, index) => ({ gap: Math.round(next.top - boxes[index].bottom), apart: boxes[index].last }));

  expect(steps.filter(({ apart }) => apart).map(({ gap }) => gap)).toContain(16);
  expect(steps.filter(({ apart }) => !apart).every(({ gap }) => gap === 0)).toBe(true);
  await expect(sheet.locator('[data-blok-popover-item-secondary-title]:visible')).toHaveCount(0);
});

test('delete is red at rest', async ({ page }) => {
  const sheet = await openMenu(page);
  const [remove, other] = await Promise.all(['delete', 'convert-to'].map((name) =>
    sheet.locator(`[data-blok-item-name="${name}"] [data-blok-popover-item-title]`).evaluate((node) => getComputedStyle(node).color)));

  expect(remove).not.toBe(other);
});

test('a list inside opens over the full height with a back button, and goes back', async ({ page }) => {
  const sheet = await openMenu(page);

  await sheet.locator('[data-blok-item-name="convert-to"]').tap();
  await expect(sheet.locator('[data-blok-convert-item]').first()).toBeVisible();
  await still(sheet);
  expect((await box(sheet)).y).toBeCloseTo(10, 0);
  const back = sheet.getByRole('button', { name: 'Back' });

  expect(await box(back)).toMatchObject({ x: 0, width: 58, height: 44 });
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Turn into');
  await back.tap();
  await expect(sheet.getByTestId('popover-header-text')).toHaveText('Actions');
  await expect(back).toHaveCount(0);
});

for (const [theme, strength] of [['light', '0.2'], ['dark', '0.5']] as const) {
  test(`the page behind goes darker by ${strength} in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openMenu(page);
    const overlay = page.getByTestId('block-tunes-popover').getByTestId('popover-overlay');

    const paint = await overlay.evaluate((node) => getComputedStyle(node).backgroundColor);

    expect(paint).toMatch(new RegExp(`[ ,]${strength}\\)$`));
    await expect(overlay).toHaveCSS('opacity', '1');
  });
}

const pull = async (page: Page, sheet: Locator, by: number, steps = 12): Promise<Finger> => {
  const at = await box(sheet.getByTestId('popover-sheet-handle'));
  const finger = await Finger.down(page, { x: at.x + 19, y: at.y + 2 });

  await finger.move({ x: at.x + 19, y: at.y + 2 + by }, steps);

  return finger;
};

test('the sheet follows the finger, goes back after a short pull and closes after a long one', async ({ page }) => {
  const sheet = await openMenu(page);
  const { y } = await box(sheet);
  const short = await pull(page, sheet, 100);

  expect((await box(sheet)).y).toBeCloseTo(y + 100, 0);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  await short.up();
  await expect.poll(async () => (await box(sheet)).y).toBeCloseTo(y, 0);

  const long = await pull(page, sheet, 300);

  await long.up();
  await expect(sheet).toBeHidden();
  await expect(page.locator('[contenteditable="true"]').first()).toBeVisible();
});

test('a sheet that goes back after a short pull slides once and then stands still', async ({ page }) => {
  const sheet = await openMenu(page);
  const { y } = await box(sheet);
  const finger = await pull(page, sheet, 100);

  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  // The page watches itself: from outside, a second slide is over before anyone looks.
  await sheet.evaluate((node) => {
    node.addEventListener('transitionend', (event) => {
      if (event.target !== node) {
        return;
      }
      const places: number[] = [];
      const look = (): void => {
        places.push(node.getBoundingClientRect().y);
        if (places.length === 10) {
          document.body.dataset.lowest = String(Math.max(...places));
        } else {
          requestAnimationFrame(look);
        }
      };

      requestAnimationFrame(look);
    }, { once: true });
  });

  await finger.up();
  await expect.poll(() => kept(page, 'lowest')).toBeCloseTo(y, 0);
});

test('a sheet that a pull closes slides on from the finger', async ({ page }) => {
  const sheet = await openMenu(page);
  const finger = await pull(page, sheet, 300);
  const { y, x, width } = await box(sheet);

  await sheet.evaluate((node) => {
    node.addEventListener('transitionrun', (event) => {
      if (event instanceof TransitionEvent && event.target === node && event.propertyName === 'transform') {
        const { x: left, y: top, width: wide } = node.getBoundingClientRect();

        document.body.dataset.left ??= String(left);
        document.body.dataset.top ??= String(top);
        document.body.dataset.wide ??= String(wide);
      }
    });
  });

  await finger.up();
  await expect.poll(() => kept(page, 'top')).toBeCloseTo(y, 0);
  expect(await kept(page, 'left')).toBe(x);
  expect(await kept(page, 'wide')).toBe(width);
  await expect(sheet).toBeHidden();
});

test('a pull up opens the sheet to its full height', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await openInsertSheet(page);
  const sheet = page.getByTestId('toolbox-popover').locator('[data-blok-popover-container]').first();

  await expect(sheet).toBeVisible();
  await still(sheet);
  const finger = await pull(page, sheet, -300);

  await finger.up();
  await expect.poll(async () => (await box(sheet)).y).toBeCloseTo(10, 0);
});

test('the sheet slides in from under the window and out again, and not with reduced motion', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: 'A line' } }]);
  // The page keeps the list: a slow machine would miss a movement it looks for from outside.
  await page.evaluate(() => {
    document.addEventListener('transitionrun', (event) => {
      const node = event.target as HTMLElement;

      if (event.propertyName === 'transform' && node.matches('[data-blok-popover-sheet] > [data-blok-popover-container]')) {
        document.body.dataset.slides = String(Number(document.body.dataset.slides ?? 0) + 1);
      }
    }, true);
  });
  const slides = (): Promise<number> => page.evaluate(() => Number(document.body.dataset.slides ?? 0));
  const sheet = page.getByTestId('block-tunes-popover').locator('[data-blok-popover-container]').first();

  await page.locator('[contenteditable="true"]').first().tap();
  await holdForMenu(page, page.locator('[contenteditable="true"]').first());
  await expect(sheet).toBeVisible();
  await still(sheet);
  expect(await slides()).toBe(1);
  await page.touchscreen.tap(195, 100);
  await expect(sheet).toBeHidden();
  expect(await slides()).toBe(2);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[contenteditable="true"]').first().tap();
  await holdForMenu(page, page.locator('[contenteditable="true"]').first());
  await expect(sheet).toBeVisible();
  await still(sheet);
  expect(await slides()).toBe(2);
});

test('a sheet still open when it is destroyed slides out before it leaves the page', async ({ page }) => {
  await openBlok(page, [{ id: 'a', type: 'paragraph', data: { text: '' } }]);
  await page.locator('[contenteditable="true"]').first().tap();
  await openInsertSheet(page);
  const sheet = page.getByTestId('toolbox-popover').locator('[data-blok-popover-container]');

  await expect(sheet).toBeVisible();
  await still(sheet);
  const moves = await sheet.evaluate((node) => {
    window.blokInstance?.destroy?.();

    return { inPage: node.isConnected, plays: node.getAnimations().map((one) => one instanceof CSSTransition ? one.transitionProperty : '') };
  });

  expect(moves).toEqual({ inPage: true, plays: ['transform'] });
  await expect(sheet).toHaveCount(0);
});

test('colors are one column of rows of 45 with a tick at the current one', async ({ page }) => {
  const sheet = await openMenu(page);

  await sheet.locator('[data-blok-item-name="block-color"]').tap();
  const text = sheet.getByTestId('block-color-swatch-textColor-default');
  const fill = sheet.getByTestId('block-color-swatch-backgroundColor-default');

  await expect(text).toBeVisible();
  await still(sheet);
  expect(await box(text)).toMatchObject({ x: 16, width: 358, height: 45 });
  expect(await box(fill)).toMatchObject({ x: 16, width: 358, height: 45 });
  await expect(text.getByTestId('block-color-name')).toHaveCSS('font-size', '17px');
  expect((await box(text.getByTestId('block-color-name'))).x).toBeCloseTo(62, 0);
  await expect(text).toHaveCSS('border-start-start-radius', '10px');
  await expect(text.getByTestId('block-color-check')).toBeVisible();

  await sheet.getByTestId('block-color-swatch-textColor-red').tap();
  await expect(page.locator('[data-blok-id="a"] [contenteditable="true"]')).not.toHaveCSS('color', await page.evaluate(() => getComputedStyle(document.body).color));
});
