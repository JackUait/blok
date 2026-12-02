/**
 * Scrollbar corner law (CLAUDE.md): a database scroll area inside a popover
 * hands its scrolling to the popover's thumb, which stays out of the card's
 * rounded corners.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const OPTIONS = Array.from({ length: 40 }, (_, index) => ({
  id: `opt-${index}`,
  label: `Option ${index}`,
  color: 'gray',
  position: `a${String(index).padStart(2, '0')}`,
}));

const BLOCKS: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
        { id: 'prop-status', name: 'Status', type: 'select', position: 'a1', config: { options: OPTIONS } },
      ],
      views: [
        { id: 'view-1', name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] },
      ],
      activeViewId: 'view-1',
    },
    content: ['row-1'],
  },
  {
    id: 'row-1',
    type: 'database-row',
    data: { position: 'a0', properties: { 'prop-title': 'Ship it', 'prop-status': 'opt-0' } },
  },
];

interface Geometry {
  /** Width the native scrollbar takes from the list. */
  nativeLane: number;
  nativeWidth: string;
  thumbHidden: boolean | 'until-found';
  /** Thumb top below the card top, and thumb bottom above the card bottom. */
  top: number;
  bottom: number;
  radius: number;
}

const read = (page: Page): Promise<Geometry> => page.locator('[data-blok-database-select-list]').evaluate((list) => {
  const card = list.closest('[data-blok-popover-container]');
  const thumb = card?.querySelector(':scope > [data-blok-popover-scrollbar]');

  if (!(list instanceof HTMLElement) || !(card instanceof HTMLElement) || !(thumb instanceof HTMLElement)) {
    throw new Error('no list, card or thumb');
  }
  const cardBox = card.getBoundingClientRect();
  const thumbBox = thumb.getBoundingClientRect();

  return {
    nativeLane: list.offsetWidth - list.clientWidth,
    nativeWidth: getComputedStyle(list).scrollbarWidth,
    thumbHidden: thumb.hidden,
    top: thumbBox.top - cardBox.top,
    bottom: cardBox.bottom - thumbBox.bottom,
    radius: parseFloat(getComputedStyle(card).borderBottomRightRadius),
  };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (data) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:760px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: data } });
    await window.blokInstance.isReady;
  }, BLOCKS);
  await page.locator('[data-blok-database-card]').first().click();
  await expect(page.locator('[data-blok-database-drawer]')).toBeVisible();
});

test('select editor: a long option list scrolls under the popover thumb, clear of the bottom corner', async ({ page }) => {
  await page.locator('[data-blok-database-drawer-prop-value][data-property-id="prop-status"]').click();

  const list = page.locator('[data-blok-database-select-list]');

  await expect(list).toBeVisible();
  await expect.poll(async () => (await read(page)).thumbHidden).toBe(false);

  const atTop = await read(page);

  expect(atTop.radius).toBeGreaterThan(0);
  expect(atTop.nativeLane).toBe(0);
  expect(atTop.nativeWidth).toBe('none');

  await list.evaluate((element) => {
    element.scrollTo({ top: element.scrollHeight });
  });
  // Wait for the thumb to travel, then it must stop above the corner.
  await expect.poll(async () => (await read(page)).top).toBeGreaterThan(atTop.top);
  expect((await read(page)).bottom).toBeGreaterThanOrEqual(atTop.radius - 1);
});
