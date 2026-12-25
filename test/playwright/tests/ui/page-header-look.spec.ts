import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { gotoTestPage } from '../helpers/shared-page';

const COVER = { type: 'gallery', id: 'blue' };
const ICON = { type: 'emoji', value: '🌿' };

/** One page with a title and a line of text. Add cover shows until the page has a cover. */
const open = async (page: Page, data: Record<string, unknown>, width = 1400): Promise<void> => {
  await page.setViewportSize({ width, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (pageData) => {
    const holder = document.createElement('div');

    holder.id = 'page-header-look';
    document.body.replaceChildren(holder);
    const config = { holder, pageTitle: { cover: true }, data: { title: 'Plans', ...pageData, blocks: [{ type: 'paragraph', data: { text: 'Body' } }] } };

    await new window.Blok(config).isReady;
  }, data);
};

/** The parts' edges. The picture is the icon without the room its hover plate has around it. */
const edges = (page: Page): Promise<Record<'headerTop' | 'coverEnd' | 'pictureTop' | 'pictureEnd' | 'pictureStart' | 'pictureSize' | 'toolTop' | 'toolEnd' | 'toolStart' | 'titleTop' | 'titleEnd' | 'titleStart' | 'lineTop', number>> => page.evaluate(() => {
  const box = (selector: string): DOMRect => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect(NaN, NaN, NaN, NaN);
  const icon = document.querySelector('[data-blok-testid="page-header-icon"]');
  const picture = icon === null ? NaN : parseFloat(getComputedStyle(icon).fontSize);
  const iconBox = box('[data-blok-testid="page-header-icon"]');
  const room = (iconBox.height - picture) / 2;
  const tool = box('[data-blok-testid="page-header-add-cover"]');
  const glyph = box('[data-blok-testid="page-header-add-cover"] svg');
  const title = box('[data-blok-testid="page-header-title"]');
  const range = document.createRange();
  const titleElement = document.querySelector('[data-blok-testid="page-header-title"]');

  if (titleElement !== null) {
    range.selectNodeContents(titleElement);
  }
  const body = document.querySelector('[data-blok-component="paragraph"] [contenteditable="true"]');
  const bodyBox = body?.getBoundingClientRect() ?? new DOMRect(NaN, NaN, NaN, NaN);

  return {
    headerTop: box('[data-blok-testid="page-header"]').top,
    coverEnd: box('[data-blok-testid="page-cover"]').bottom,
    pictureTop: iconBox.top + room,
    pictureEnd: iconBox.bottom - room,
    pictureStart: iconBox.left + room,
    pictureSize: picture,
    toolTop: tool.top,
    toolEnd: tool.bottom,
    toolStart: glyph.left,
    titleTop: title.top,
    titleEnd: title.bottom,
    titleStart: range.getBoundingClientRect().left,
    lineTop: bodyBox.top + (body === null ? NaN : parseFloat(getComputedStyle(body).paddingTop)),
  };
});

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('the text starts 24 under the title', async ({ page }) => {
  await open(page, {});
  const at = await edges(page);

  expect(at.lineTop - at.titleEnd).toBeCloseTo(24, 0);
});

test('with no icon the tools stand 4 over the title', async ({ page }) => {
  await open(page, {});
  await page.getByTestId('page-header').hover();
  await expect(page.getByTestId('page-header-add-icon')).toHaveCSS('opacity', '1');
  const at = await edges(page);

  expect(at.titleTop - at.toolEnd).toBeCloseTo(4, 0);
});

for (const width of [1400, 390]) {
  test(`at ${width} the icon stands first, the tools under it, then the title`, async ({ page }) => {
    await open(page, { icon: ICON }, width);
    const at = await edges(page);

    expect(at.pictureSize).toBe(78);
    expect(at.pictureTop - at.headerTop).toBeCloseTo(16, 0);
    expect(at.toolTop - at.pictureEnd).toBeCloseTo(8, 0);
    expect(at.titleTop - at.toolEnd).toBeCloseTo(4, 0);
    expect(at.pictureStart - at.titleStart).toBeCloseTo(0, 0);
    expect(at.toolStart - at.titleStart).toBeCloseTo(0, 0);
  });

  test(`at ${width} the icon lies 42 over the end of the cover and can be pressed there`, async ({ page }) => {
    await open(page, { icon: ICON, cover: COVER }, width);
    const at = await edges(page);

    expect(at.coverEnd - at.pictureTop).toBeCloseTo(42, 0);
    expect(at.titleTop - at.pictureEnd).toBeCloseTo(12, 0);

    const onTop = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-blok-testid="page-header-icon"]') !== null, { x: at.pictureStart + 20, y: at.pictureTop + 10 });

    expect(onTop).toBe(true);
  });
}

test('the cover can be reached beside the icon', async ({ page }) => {
  await open(page, { icon: ICON, cover: COVER });
  const at = await edges(page);
  const cover = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-blok-testid="page-cover"]') !== null, { x: at.pictureStart + 200, y: at.coverEnd - 10 });

  expect(cover).toBe(true);
});

for (const [height, cover] of [[530, 159], [900, 270], [1200, 280]] as const) {
  test(`in a window ${height} tall the cover is ${cover} tall`, async ({ page }) => {
    await open(page, { icon: ICON, cover: COVER });
    await page.setViewportSize({ width: 1400, height });

    await expect.poll(async () => (await page.getByTestId('page-cover').boundingBox())?.height).toBeCloseTo(cover, 0);
  });
}

test('the page never scrolls sideways at 320', async ({ page }) => {
  await open(page, { icon: ICON }, 320);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const [width, size] of [[360, '28px'], [430, '28px'], [650, '28px'], [1400, '40px']] as const) {
  test(`at ${width} the title is ${size}`, async ({ page }) => {
    await open(page, {}, width);

    await expect(page.getByTestId('page-header-title')).toHaveCSS('font-size', size);
  });
}
