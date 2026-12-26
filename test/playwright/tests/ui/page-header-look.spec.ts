import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { gotoTestPage } from '../helpers/shared-page';
import { PHONE } from '../helpers/touch';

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

interface RowCase {
  data?: Record<string, unknown>;
  style?: { contentAlign: 'left' | 'center' | 'right' };
  rtl?: boolean;
  readOnly?: boolean;
  /** Buttons the page's first block puts in the row. */
  actions?: string[];
  width?: number;
}

/** A page whose first block adds its own buttons to the row over the title. */
const openWithActions = async (page: Page, { data = { icon: ICON }, style, rtl = false, readOnly = false, actions = ['note'], width = 1400 }: RowCase): Promise<void> => {
  await page.setViewportSize({ width, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (given) => {
    const holder = document.createElement('div');

    holder.id = 'page-header-look';
    document.body.replaceChildren(holder);

    class Host {
      public static get isReadOnlySupported(): boolean {
        return true;
      }

      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): Record<string, never> {
        return {};
      }

      public pageHeaderActions(): Array<{ name: string; label: string; onActivate: () => void }> {
        return given.actions.map((name) => ({ name, label: `Add ${name}`, onActivate: () => undefined }));
      }
    }
    const config = {
      holder,
      pageTitle: { cover: true },
      readOnly: given.readOnly,
      tools: { host: Host },
      ...(given.style === undefined ? {} : { style: given.style }),
      ...(given.rtl ? { i18n: { direction: 'rtl' as const } } : {}),
      data: { title: 'Plans', ...given.data, blocks: [{ type: 'host', data: {} }] },
    };

    await new window.Blok(config).isReady;
  }, { data, style, rtl, readOnly, actions });
};

/** Boxes of the parts, from the start edge of the title's text: left to right, or right to left. */
const rowParts = (page: Page): Promise<{ pictureEnd: number; tools: Array<{ top: number; bottom: number; start: number; opacity: string }>; titleTop: number; titleMiddle: number; scrolls: boolean }> => page.evaluate(() => {
  const title = document.querySelector('[data-blok-testid="page-header-title"]');
  const icon = document.querySelector('[data-blok-testid="page-header-icon"]');

  if (title === null) {
    throw new Error('no title');
  }
  const rtl = getComputedStyle(title).direction === 'rtl';
  const range = document.createRange();

  range.selectNodeContents(title);
  const text = range.getBoundingClientRect();
  const iconBox = icon?.getBoundingClientRect();
  const room = icon === null || iconBox === undefined ? 0 : (iconBox.height - parseFloat(getComputedStyle(icon).fontSize)) / 2;
  const titleBox = title.getBoundingClientRect();

  return {
    pictureEnd: iconBox === undefined ? NaN : iconBox.bottom - room,
    tools: Array.from(document.querySelectorAll('[data-blok-testid="page-header-add-cover"], [data-blok-page-header-action]'))
      .filter((tool) => tool.getClientRects().length > 0)
      .map((tool) => {
        const box = tool.getBoundingClientRect();
        const padding = parseFloat(getComputedStyle(tool).paddingInlineStart);

        return {
          top: box.top,
          bottom: box.bottom,
          start: rtl ? text.right - (box.right - padding) : box.left + padding - text.left,
          opacity: getComputedStyle(tool).opacity,
        };
      }),
    titleTop: titleBox.top,
    titleMiddle: (titleBox.top + titleBox.bottom) / 2,
    scrolls: document.documentElement.scrollWidth > window.innerWidth,
  };
});

const rows: Array<[string, RowCase]> = [
  ['at the left', {}],
  ['under a cover', { data: { icon: ICON, cover: COVER } }],
  ['in the centre', { style: { contentAlign: 'center' } }],
  ['at the right', { style: { contentAlign: 'right' } }],
  ['right to left', { rtl: true }],
  ['right to left, at the right', { rtl: true, style: { contentAlign: 'right' } }],
  ['at 390', { width: 390 }],
];

for (const [name, given] of rows) {
  test(`the buttons share one row under the icon, from the start of the text: ${name}`, async ({ page }) => {
    await openWithActions(page, given);
    const at = await rowParts(page);
    const [first, ...others] = at.tools;

    // Add cover goes once there is a cover.
    expect(others).toHaveLength(given.data === undefined ? 1 : 0);
    expect(first.top - at.pictureEnd).toBeCloseTo(8, 0);
    expect(at.titleTop - first.bottom).toBeCloseTo(4, 0);
    expect(first.start).toBeCloseTo(0, 0);
    expect(others.map((tool) => tool.top - first.top)).toEqual(others.map(() => 0));
    expect(at.scrolls).toBe(false);
  });
}

test('buttons that do not fit at 320 go on under each other, off the icon and the title', async ({ page }) => {
  await openWithActions(page, { width: 320, actions: ['a longer note', 'a description'] });
  const at = await rowParts(page);

  expect(at.tools).toHaveLength(3);
  expect(Math.min(...at.tools.map((tool) => tool.top)) - at.pictureEnd).toBeCloseTo(8, 0);
  expect(at.titleTop - Math.max(...at.tools.map((tool) => tool.bottom))).toBeCloseTo(4, 0);
  expect(at.scrolls).toBe(false);
});

for (const [name, given] of [
  ['read only', { readOnly: true }],
  ['read only, with a cover', { readOnly: true, data: { icon: ICON, cover: COVER } }],
  ['with a cover and no button of the page', { actions: [], data: { icon: ICON, cover: COVER } }],
] satisfies Array<[string, RowCase]>) {
  test(`no empty row stays under the icon: ${name}`, async ({ page }) => {
    await openWithActions(page, given);
    const at = await rowParts(page);

    expect(at.tools).toHaveLength(0);
    expect(at.titleTop - at.pictureEnd).toBeCloseTo(12, 0);
  });
}

test('the page does not move when the buttons under the icon show', async ({ page }) => {
  await openWithActions(page, {});
  const before = await rowParts(page);

  expect(before.tools.map((tool) => tool.opacity)).toEqual(['0', '0']);
  await page.getByTestId('page-header-title').hover();
  await expect(page.getByTestId('page-header-add-cover')).toHaveCSS('opacity', '1');
  await expect(page.locator('[data-blok-page-header-action="note"]')).toHaveCSS('opacity', '1');
  const after = await rowParts(page);

  expect({ ...after, tools: after.tools.map((tool) => tool.top) }).toEqual({ ...before, tools: before.tools.map((tool) => tool.top) });
});

test('Tab goes from the icon to its buttons and on to the title', async ({ page }) => {
  await openWithActions(page, {});
  await page.getByTestId('page-header-icon').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('page-header-add-cover')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-blok-page-header-action="note"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('page-header-title')).toBeFocused();
});

test.describe('by touch', () => {
  test.use(PHONE);

  test('the buttons under the icon always show, and a tap over them stays off the title', async ({ page }) => {
    await openWithActions(page, { width: 390 });
    const at = await rowParts(page);

    expect(at.tools.map((tool) => tool.opacity)).toEqual(['1', '1']);
    expect(at.tools[0].top - at.pictureEnd).toBeCloseTo(8, 0);
    expect(at.titleTop - at.tools[0].bottom).toBeCloseTo(4, 0);
  });
});
