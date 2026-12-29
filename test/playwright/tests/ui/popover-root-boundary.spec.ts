import type { Locator, Page } from '@playwright/test';

import type { Blok } from '@/types';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { holdBack } from '../helpers/hold-back';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const BOOKMARK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="bookmark"]`;
const SETTINGS_TRIGGER_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`;
const MENU_SELECTOR = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const SCROLL_HOST_ID = 'root-boundary-scroll-host';

type BoundingBox = { x: number; y: number; width: number; height: number };

const requireBoundingBox = async (locator: Locator, label: string): Promise<BoundingBox> => {
  const box = await locator.boundingBox();

  expect(box, `${label} has no bounding box`).not.toBeNull();

  return box as BoundingBox;
};

const createBookmarkFixture = async (
  page: Page,
  options: {
    rootCss?: string;
    nestedScroll?: boolean;
    transformedHost?: boolean;
    horizontalScroll?: boolean;
  } = {}
): Promise<void> => {
  const {
    rootCss = '',
    nestedScroll = false,
    transformedHost = false,
    horizontalScroll = false,
  } = options;
  const transformCss = transformedHost ? 'transform: translate3d(0, 0, 0);' : '';
  const documentCss = horizontalScroll
    ? `
      html, body { margin: 0 }
      ${rootCss}
      body { min-width: 4000px }
      #blok {
        width: 1200px;
        margin-left: 2200px;
        padding-top: 900px;
        padding-bottom: 1200px;
      }
    `
    : `
      html, body { margin: 0 }
      ${rootCss}
      #blok { padding-top: 2200px; padding-bottom: 1200px }
    `;

  await page.addStyleTag({
    content: nestedScroll
      ? `
        html, body { margin: 0 }
        #${SCROLL_HOST_ID} {
          height: 520px;
          margin: 80px 40px;
          overflow: auto;
          border: 1px solid transparent;
          ${transformCss}
        }
        #blok { padding-top: 1400px; padding-bottom: 1000px }
      `
      : documentCss,
  });

  await page.evaluate(async ({ hostId, useNestedScroll }) => {
    const holder = document.createElement('div');

    holder.id = 'blok';

    if (useNestedScroll) {
      const scrollHost = document.createElement('div');

      scrollHost.id = hostId;
      scrollHost.appendChild(holder);
      document.body.appendChild(scrollHost);
    } else {
      document.body.appendChild(holder);
    }

    const blok = new window.Blok({
      holder: 'blok',
      readOnly: true,
      data: {
        blocks: [
          {
            id: 'recipes-heading',
            type: 'header',
            data: { text: 'Рецепты прямоугольной пиццы кусочками', level: 2 },
          },
          {
            id: 'deep-bookmark',
            type: 'bookmark',
            data: {
              url: 'https://drive.google.com/file/d/example/preview',
              title: 'drive.google.com',
            },
            lastEditedAt: Date.UTC(2026, 5, 30, 12, 4),
          },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { hostId: SCROLL_HOST_ID, useNestedScroll: nestedScroll });
};

const openBookmarkMenu = async (
  page: Page,
  nestedScroll = false
): Promise<{ bookmark: Locator; menu: Locator; triggerBox: BoundingBox; menuBox: BoundingBox }> => {
  const bookmark = page.locator(BOOKMARK_SELECTOR);

  await bookmark.scrollIntoViewIfNeeded();

  if (nestedScroll) {
    await page.evaluate((hostId) => {
      const host = document.getElementById(hostId);

      host?.scrollBy(0, -120);
    }, SCROLL_HOST_ID);
  } else {
    await page.evaluate(() => window.scrollBy(0, -120));
  }

  await bookmark.hover();

  const trigger = page.locator(SETTINGS_TRIGGER_SELECTOR);

  await expect(trigger).toBeVisible();
  const triggerBox = await requireBoundingBox(trigger, 'Settings trigger');

  // The toolbar is body-mounted. Inside an overflow fixture its visual button
  // can be occluded by the host's clipping layer even though the toolbar is the
  // real event owner; invoke its mousedown→document mouseup click/drag contract
  // directly for this fixture.
  if (nestedScroll) {
    await trigger.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const eventInit = {
        bubbles: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      };

      element.dispatchEvent(new MouseEvent('mousedown', eventInit));
      document.dispatchEvent(new MouseEvent('mouseup', eventInit));
    });
  } else {
    await trigger.click();
  }

  const menu = page.locator(MENU_SELECTOR);

  await expect(menu).toBeVisible();
  // The container opens from scale(0.98) over 120ms. Bounding boxes during
  // that transition differ by a few pixels across engines.
  await expect(menu).toHaveCSS('transform', 'none');
  const menuBox = await requireBoundingBox(menu, 'Block settings menu');

  return { bookmark, menu, triggerBox, menuBox };
};

const expectMenuBesideTrigger = (menuBox: BoundingBox, triggerBox: BoundingBox): void => {
  const offset = 8;
  const fitsLeftOfTrigger = menuBox.width <= triggerBox.x - offset;

  if (fitsLeftOfTrigger) {
    // The menu is vertically centered on its trigger (the six-dots handle),
    // shifted up/down only as far as the screen edge requires. The margin is
    // a small unconditional gap: the menu never touches the screen border,
    // even when the handle itself sits at the very edge.
    const viewportMargin = 8;
    const desiredTop = triggerBox.y + triggerBox.height / 2 - menuBox.height / 2;
    const maxTop = 720 - viewportMargin - menuBox.height;
    const expectedTop = maxTop < viewportMargin
      ? viewportMargin
      : Math.max(viewportMargin, Math.min(desiredTop, maxTop));

    expect(Math.abs(menuBox.y - expectedTop)).toBeLessThanOrEqual(2);
    // The six-dots handle stays fully visible to the menu's right.
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(triggerBox.x);
  } else {
    // Not enough room on the left: the menu opens below (or above) the
    // trigger instead of sliding over it — the handle must stay visible.
    const opensBelow = menuBox.y >= triggerBox.y + triggerBox.height;
    const opensAbove = menuBox.y + menuBox.height <= triggerBox.y;

    expect(opensBelow || opensAbove).toBe(true);
  }

  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(1280);
  expect(menuBox.y).toBeGreaterThanOrEqual(0);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(720);
};

const rootCssCases = [
  { name: 'body', css: 'body { height: 100vh }' },
  { name: 'html', css: 'html { height: 100vh }' },
  { name: 'html and body', css: 'html, body { height: 100vh }' },
] as const;

const nestedHostCases = [
  { name: 'ordinary overflow host', transformedHost: false },
  { name: 'transformed overflow host', transformedHost: true },
] as const;

test.describe('root popover boundary', () => {
  // Loading the large test bundle in three engines concurrently can consume a
  // meaningful part of the global 15s default before geometry assertions run.
  test.setTimeout(30_000);

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  rootCssCases.forEach(({ name, css }) => {
    test(`keeps the published bookmark menu beside its deep block when ${name} is only 100vh tall`, async ({ page }) => {
      await createBookmarkFixture(page, { rootCss: css });

      const { triggerBox, menuBox } = await openBookmarkMenu(page);

      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
      expectMenuBesideTrigger(menuBox, triggerBox);
    });
  });

  // Regression sweep: every placement bug in this area was noticed by a user
  // with the handle near the screen top/bottom — positions no test opened the
  // menu at. Each case pins the USER-SPECIFIED contract at an extreme: the
  // menu never touches the screen border (small aesthetic gap) and never
  // detaches from the six-dots handle (their vertical spans overlap).
  const edgeCases = [
    { name: 'screen top', triggerViewportY: 4 },
    { name: 'screen bottom', triggerViewportY: 720 - 28 },
  ] as const;

  edgeCases.forEach(({ name, triggerViewportY }) => {
    test(`regression: menu keeps the gap and stays attached when the handle sits at the ${name}`, async ({ page }) => {
      // A wide gutter so the menu fits left of the handle — the placement
      // mode under test. Without it the menu falls back to below/above.
      await createBookmarkFixture(page, { rootCss: '#blok { margin-left: 420px }' });

      const bookmark = page.locator(BOOKMARK_SELECTOR);

      await bookmark.scrollIntoViewIfNeeded();
      // Put the block's top edge at the target viewport position. Locator
      // hover()/click() auto-scroll the target into view, which would undo
      // the extreme positioning — drive the mouse by coordinates instead.
      await page.evaluate((targetY) => {
        const el = document.querySelector('[data-blok-tool="bookmark"]');

        if (el) {
          window.scrollBy(0, el.getBoundingClientRect().top - targetY);
        }
      }, triggerViewportY);

      const bookmarkBox = await requireBoundingBox(bookmark, 'Bookmark at screen edge');

      await page.mouse.move(bookmarkBox.x + 60, triggerViewportY + 8);
      await page.mouse.move(bookmarkBox.x + 62, triggerViewportY + 9);

      const trigger = page.locator(SETTINGS_TRIGGER_SELECTOR);

      await expect(trigger).toBeVisible();
      const triggerBox = await requireBoundingBox(trigger, 'Settings trigger at screen edge');

      await page.mouse.click(triggerBox.x + triggerBox.width / 2, triggerBox.y + triggerBox.height / 2);

      const menu = page.locator(MENU_SELECTOR);

      await expect(menu).toBeVisible();
      await expect(menu).toHaveCSS('transform', 'none');
      const menuBox = await requireBoundingBox(menu, 'Menu at screen edge');

      // The placement mode under test: the menu fits fully left of the handle.
      expect(menuBox.width).toBeLessThanOrEqual(triggerBox.x - 8);
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(triggerBox.x);

      // GAP: the menu never touches the screen border.
      expect(menuBox.y).toBeGreaterThanOrEqual(7);
      expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(720 - 7);

      // ATTACHMENT: the handle's vertical span overlaps the menu's span.
      expect(triggerBox.y + triggerBox.height).toBeGreaterThan(menuBox.y);
      expect(triggerBox.y).toBeLessThan(menuBox.y + menuBox.height);
    });
  });

  test('keeps a snapshot anchor attached when the window scrolls after opening', async ({ page }) => {
    await createBookmarkFixture(page, { rootCss: 'body { height: 100vh }' });

    const { bookmark, menu, menuBox } = await openBookmarkMenu(page);
    const bookmarkBox = await requireBoundingBox(bookmark, 'Bookmark before window scroll');

    await page.evaluate(() => window.scrollBy(0, 80));

    await expect.poll(async () => {
      const movedMenu = await requireBoundingBox(menu, 'Menu after window scroll');
      const movedBookmark = await requireBoundingBox(bookmark, 'Bookmark after window scroll');
      const menuDelta = movedMenu.y - menuBox.y;
      const bookmarkDelta = movedBookmark.y - bookmarkBox.y;

      return Math.abs(menuDelta - bookmarkDelta);
    }).toBeLessThanOrEqual(2);
  });

  test('keeps the menu attached during horizontal document scrolling', async ({ page }) => {
    await createBookmarkFixture(page, {
      rootCss: 'html, body { height: 100vh }',
      horizontalScroll: true,
    });

    // The menu docks beside the six-dots handle only when it fully fits there
    // (280px menu + 8px gap, so handle.x >= 288). Park the handle clear of that
    // threshold before opening: the 80px scroll below would otherwise cross it
    // and the assertion would measure a placement change, not anchor tracking.
    await page.locator(BOOKMARK_SELECTOR).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(-160, 0));

    const { bookmark, menu, triggerBox, menuBox } = await openBookmarkMenu(page);
    const bookmarkBox = await requireBoundingBox(bookmark, 'Bookmark before horizontal scroll');

    expect(await page.evaluate(() => window.scrollX))
      .toBeGreaterThan(1000);
    expectMenuBesideTrigger(menuBox, triggerBox);

    // Scroll left (away from the viewport's left edge): the menu opens left of
    // the gutter, so scrolling right would push it into the boundary clamp
    // that deliberately keeps it on-screen — the pure-tracking assertion holds
    // only while the menu is clear of the boundary.
    await page.evaluate(() => window.scrollBy(-80, 0));

    await expect.poll(async () => {
      const movedMenu = await requireBoundingBox(menu, 'Menu after horizontal scroll');
      const movedBookmark = await requireBoundingBox(bookmark, 'Bookmark after horizontal scroll');
      const menuDelta = movedMenu.x - menuBox.x;
      const bookmarkDelta = movedBookmark.x - bookmarkBox.x;

      return Math.abs(menuDelta - bookmarkDelta);
    }).toBeLessThanOrEqual(2);
  });

  nestedHostCases.forEach(({ name, transformedHost }) => {
    test(`keeps the menu attached when its ${name} moves after opening`, async ({ page }) => {
      await createBookmarkFixture(page, { nestedScroll: true, transformedHost });

      const { bookmark, menu, menuBox } = await openBookmarkMenu(page, true);
      const bookmarkBox = await requireBoundingBox(bookmark, 'Bookmark before nested scroll');

      expect(await page.evaluate((hostId) => document.getElementById(hostId)?.scrollTop ?? 0, SCROLL_HOST_ID))
        .toBeGreaterThan(1000);

      await page.evaluate((hostId) => document.getElementById(hostId)?.scrollBy(0, 80), SCROLL_HOST_ID);

      await expect.poll(async () => {
        const movedMenu = await requireBoundingBox(menu, 'Menu after nested scroll');
        const movedBookmark = await requireBoundingBox(bookmark, 'Bookmark after nested scroll');
        const menuDelta = movedMenu.y - menuBox.y;
        const bookmarkDelta = movedBookmark.y - bookmarkBox.y;

        return Math.abs(menuDelta - bookmarkDelta);
      }).toBeLessThanOrEqual(2);
    });

    test(`keeps a virtual context-menu anchor attached in its ${name}`, async ({ page }) => {
      await createBookmarkFixture(page, { nestedScroll: true, transformedHost });

      const bookmark = page.locator(BOOKMARK_SELECTOR);

      await bookmark.scrollIntoViewIfNeeded();
      // Keep the virtual point comfortably away from the viewport edge so this
      // test isolates anchor tracking instead of intentionally crossing the
      // collision engine's above/below flip threshold during the 80px scroll.
      await page.evaluate((hostId) => document.getElementById(hostId)?.scrollBy(0, 240), SCROLL_HOST_ID);

      // A plain child with no text: links and media are skipped by the native
      // right-click path, and text keeps the browser menu.
      await bookmark.evaluate((element) => {
        const target = document.createElement('span');

        target.dataset.virtualAnchorTarget = 'true';
        target.style.display = 'block';
        target.style.height = '24px';
        element.appendChild(target);
      });

      await bookmark.locator('[data-virtual-anchor-target]').click({ button: 'right' });

      const menu = page.locator(MENU_SELECTOR);

      await expect(menu).toBeVisible();
      await expect(menu).toHaveCSS('transform', 'none');

      const menuBox = await requireBoundingBox(menu, 'Virtual-anchor menu before nested scroll');
      const bookmarkBox = await requireBoundingBox(bookmark, 'Bookmark before virtual-anchor nested scroll');

      await page.evaluate((hostId) => document.getElementById(hostId)?.scrollBy(0, 80), SCROLL_HOST_ID);

      await expect.poll(async () => {
        const movedMenu = await requireBoundingBox(menu, 'Virtual-anchor menu after nested scroll');
        const movedBookmark = await requireBoundingBox(bookmark, 'Bookmark after virtual-anchor nested scroll');
        const menuDelta = movedMenu.y - menuBox.y;
        const bookmarkDelta = movedBookmark.y - bookmarkBox.y;

        return Math.abs(menuDelta - bookmarkDelta);
      }).toBeLessThanOrEqual(2);
    });
  });
});

const PHONE_SHEET = /\/phone-sheet-[\w-]+\.mjs/;

interface Frame { styled: boolean; block: boolean; menu: boolean }

/** Notes in every frame whether the sheet styles are in, and whether a block or an open menu can be seen. */
const watchFrames = (page: Page): Promise<void> => page.evaluate(() => {
  const frames: Frame[] = [];
  const seen = (element: Element | null): boolean =>
    element !== null && element.getBoundingClientRect().height > 0 && getComputedStyle(element).visibility === 'visible' && getComputedStyle(element).opacity !== '0';
  const look = (): void => {
    const styles = [...document.querySelectorAll('#blok-styles, style[data-blok-styles]')].map((tag) => tag.textContent ?? '').join('');
    const menu = document.querySelector('[data-blok-popover][data-blok-popover-opened="true"]');

    frames.push({
      styled: styles.includes('data-blok-popover-sheet-pulled'),
      block: seen(document.querySelector('[data-blok-element]')),
      // The root has no height of its own, its card has.
      menu: menu !== null && getComputedStyle(menu).opacity !== '0' && seen(menu.querySelector('[data-blok-popover-container]')),
    });
    requestAnimationFrame(look);
  };

  Object.assign(window, { sheetFrames: frames });
  look();
});
const framesOf = (page: Page): Promise<Frame[]> =>
  page.evaluate(() => (window as unknown as { sheetFrames: Frame[] }).sheetFrames);

/** Starts an editor without waiting for it. */
const startEditor = async (page: Page, readOnly: boolean): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await watchFrames(page);
  await page.evaluate((reading) => {
    const holder = document.createElement('div');

    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, readOnly: reading, data: { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'A line' } }] } });
  }, readOnly);
};

test.describe('the look of a phone sheet is a download of its own', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('a reader on a phone sees no block before it is in, so no menu can open without it', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const release = await holdBack(page, PHONE_SHEET);

    await startEditor(page, true);
    await expect.poll(async () => (await framesOf(page)).length).toBeGreaterThan(20);
    expect((await framesOf(page)).filter(({ block }) => block)).toEqual([]);
    release();
    await expect.poll(async () => (await framesOf(page)).some(({ block }) => block)).toBe(true);

    expect((await framesOf(page)).filter(({ block, styled }) => block && !styled)).toEqual([]);
    await page.close();
  });

  test('a menu in a window made narrow after the start shows in no frame before it is in', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 844 } });
    const release = await holdBack(page, PHONE_SHEET);

    await startEditor(page, false);
    await page.evaluate(async () => {
      await window.blokInstance?.isReady;
      window.blokInstance?.on('blok mobile layout toggled', () => {
        document.body.dataset.narrow = '';
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    // The editor closes its menus when it takes the phone layout.
    await expect.poll(() => page.evaluate(() => 'narrow' in document.body.dataset)).toBe(true);
    await page.locator('[contenteditable="true"]').first().click();
    await page.getByTestId('settings-toggler').click();
    const menu = page.getByTestId('block-tunes-popover');

    await expect(menu).toHaveAttribute('data-blok-popover-opened', 'true');
    await expect(menu).toHaveCSS('opacity', '0');
    const before = (await framesOf(page)).length;

    await expect.poll(async () => (await framesOf(page)).length).toBeGreaterThan(before + 5);
    release();
    await expect(menu).toHaveCSS('opacity', '1');
    const card = menu.locator('[data-blok-popover-container]').first();

    await card.evaluate((node) => Promise.allSettled(node.getAnimations().map((animation) => animation.finished)));
    const { x, y, width, height } = await requireBoundingBox(card, 'sheet');

    expect([x, width, Math.round(y + height)]).toEqual([0, 390, 844]);
    const frames = await framesOf(page);

    expect(frames.some(({ menu: shown }) => shown)).toBe(true);
    expect(frames.filter(({ menu: shown, styled }) => shown && !styled)).toEqual([]);
    await page.close();
  });
});
