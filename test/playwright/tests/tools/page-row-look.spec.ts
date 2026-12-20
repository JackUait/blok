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
 * A page row, as Notion's row component draws it (module 538053, measured on the lab shots):
 * - the 28px row is the content box, with 2px padding;
 * - a 24px icon box at the row's padding edge, then 4px, then the title at 30;
 * - the title's line is 1.3 high with a 1px underline under its box;
 * - the sheet in `--blok-icon-soft`, the link arrow in `--blok-icon`, its 16px box 2px past the icon box.
 * Numbers are read relative to the row, never page x.
 */

const HOLDER_ID = 'blok';

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // test.html leaves page-link out of the default tools. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const pages: Record<string, { title: string; empty?: boolean }> = {
      full: { title: 'A page with content' },
      empty: { title: 'An empty page', empty: true },
    };
    const config = { resolve: (pageId: string) => pages[pageId], open: () => undefined };
    const blok = new window.Blok({
      holder,
      data: { blocks: data },
      tools: {
        page: { class: window.defaultBlockTools.page.class, config },
        'page-link': { class: (await import(toolsUrl) as { PageLink: unknown }).PageLink, config },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

interface RowLook {
  holder: number[];
  rowLeftInContent: number;
  rowHeight: number;
  icon: number[];
  title: number[];
  titleLineHeight: string;
  underline: string;
  sheetInk: string;
  arrow: number[] | null;
  arrowInk: string | null;
  glyphLines: number;
}

const lookOf = (page: Page, id: string): Promise<RowLook> => page.locator(`[data-blok-id="${id}"]`).evaluate((holder) => {
  const content = holder.querySelector(':scope > [data-blok-element-content]');
  const row = content?.querySelector('a');
  const icon = row?.firstElementChild;
  const title = row?.querySelector('[data-blok-testid="page-title"]');
  const arrow = row?.querySelector('[data-blok-testid="page-link-arrow"]') ?? null;

  if (!(content instanceof HTMLElement) || !(row instanceof HTMLElement) || !(icon instanceof HTMLElement) || !(title instanceof HTMLElement)) {
    throw new Error('no page row');
  }
  const r = row.getBoundingClientRect();
  const box = (el: Element): number[] => {
    const b = el.getBoundingClientRect();

    return [ b.left - r.left, b.top - r.top, b.width, b.height ].map((value) => Math.round(value * 10) / 10);
  };
  const titleStyle = getComputedStyle(title);
  const glyph = icon.querySelector('svg');

  const h = holder.getBoundingClientRect();

  return {
    // Notion's block: 40 tall, its row 6 from the top and 6 from the bottom.
    holder: [ Math.round(h.height * 10) / 10, Math.round((r.top - h.top) * 10) / 10, Math.round((h.bottom - r.bottom) * 10) / 10 ],
    rowLeftInContent: Math.round((r.left - content.getBoundingClientRect().left) * 10) / 10,
    rowHeight: Math.round(r.height * 10) / 10,
    icon: box(icon),
    title: box(title),
    titleLineHeight: titleStyle.lineHeight,
    underline: `${titleStyle.borderBottomWidth} ${titleStyle.borderBottomStyle}`,
    sheetInk: getComputedStyle(glyph ?? icon).color,
    arrow: arrow === null ? null : box(arrow),
    arrowInk: arrow === null ? null : getComputedStyle(arrow).color,
    // A page with content shows two lines on its sheet; an empty page the bare sheet.
    glyphLines: glyph?.querySelectorAll('path').length ?? 0,
  };
});

test.describe('a page row looks like Notion\'s', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.setViewportSize({ width: 1100, height: 700 });
  });

  test('sub-page and link to page rows: box, icon, title and ink', async ({ page }) => {
    await mount(page, [
      { id: 'sub', type: 'page', data: { pageId: 'full' } },
      { id: 'gap', type: 'paragraph', data: { text: 'Between' } },
      { id: 'link', type: 'page-link', data: { pageId: 'full' } },
    ]);
    await expect(page.locator('[data-blok-id="link"] [data-blok-testid="page-title"]')).toHaveText('A page with content');

    const sub = await lookOf(page, 'sub');
    const link = await lookOf(page, 'link');
    const shared = {
      holder: [ 40, 6, 6 ],
      rowLeftInContent: 0,
      rowHeight: 28,
      icon: [ 2, 2, 24, 24 ],
      titleLineHeight: '20.8px',
      underline: '1px solid',
      sheetInk: 'rgb(142, 139, 134)',
      glyphLines: 3,
    };

    expect({ ...sub, title: sub.title.slice(0, 2), arrow: sub.arrow, arrowInk: sub.arrowInk }).toEqual({ ...shared, title: [ 30, 3.1 ], arrow: null, arrowInk: null });
    expect({ ...link, title: link.title.slice(0, 2) }).toEqual({ ...shared, title: [ 30, 3.1 ], arrow: [ 12, 12, 16, 16 ], arrowInk: 'rgb(56, 56, 54)' });
  });

  test('an empty page shows the bare sheet, as Notion\'s pageEmpty', async ({ page }) => {
    await mount(page, [
      { id: 'sub', type: 'page', data: { pageId: 'empty' } },
      { id: 'link', type: 'page-link', data: { pageId: 'empty' } },
    ]);
    await expect(page.locator('[data-blok-id="link"] [data-blok-testid="page-title"]')).toHaveText('An empty page');

    expect((await lookOf(page, 'sub')).glyphLines).toBe(2);
    expect((await lookOf(page, 'link')).glyphLines).toBe(2);
  });

  test('a row\'s bottom stays its own where the next page row closes up over it', async ({ page }) => {
    await mount(page, [
      { id: 'sub', type: 'page', data: { pageId: 'full' } },
      { id: 'link', type: 'page-link', data: { pageId: 'full' } },
    ]);
    const row = page.locator('[data-blok-id="sub"] [data-blok-testid="page-link"]');
    const box = await row.boundingBox();

    if (box === null) {
      throw new Error('no page row');
    }
    // The next holder starts 10px higher (two page rows sit 5px apart), over this row's last 4px.
    await page.mouse.move(box.x + 70, box.y + box.height - 2);

    expect(await row.evaluate((el) => el.matches(':hover'))).toBe(true);
  });
});
