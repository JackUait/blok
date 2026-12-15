import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { BLOCK_PAINT_EXEMPTIONS, HOVER_FIXTURES, HOVER_PAGE_TITLES } from '../../fixtures/hover-paint-fixtures';
import type { HoverPart } from '../../fixtures/hover-paint-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * Notion's hover rule: a block never takes a hover fill or outline; only its
 * gutter shows. A part that acts like a row or button takes the shared hover
 * fill, and a page mention takes Notion's gray plate.
 */

const HOLDER_ID = 'blok';
const EMBED_ROUTE = 'https://codepen.io/**';
const MENTION_FILL = 'rgba(148, 148, 148, 0.15)';
/** An element this share of the block's size or more reads as the block itself. */
const BLOCK_SIZED = 0.9;

type Paint = { bg: string; shadow: string; outline: string; border: string };

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async ({ holder, data, titles }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // Read styles at their end state: some tool transitions ignore reduced motion.
    const still = document.createElement('style');

    still.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.appendChild(still);

    // The fixture's default tools leave page-link out. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
    const pageConfig = { resolve: (pageId: string) => ({ title: titles[pageId] ?? pageId }), open: () => undefined };
    const blok = new window.Blok({
      holder,
      data: { blocks: data },
      tools: {
        page: { class: window.defaultBlockTools.page.class, config: pageConfig },
        'page-link': { class: PageLink, config: pageConfig },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks, titles: HOVER_PAGE_TITLES });
};

/** Paint of the holder, its content, its tool root and every block-sized element inside, keyed by a stable path. */
const blockPaint = (page: Page, id: string, skip: string[]): Promise<Record<string, Paint>> => page.evaluate(({ blockId, skipSelectors, share }) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const content = holder?.querySelector(':scope > [data-blok-element-content]');

  if (!(holder instanceof HTMLElement) || !(content instanceof HTMLElement)) {
    return {};
  }
  const own = content.getBoundingClientRect();
  const skipped = new Set(skipSelectors.flatMap((selector) => Array.from(holder.querySelectorAll(selector))));
  const out: Record<string, Paint> = {};
  const all = [ holder, ...Array.from(holder.querySelectorAll('*')) ];

  all.forEach((el, index) => {
    const rect = el.getBoundingClientRect();
    const isFrame = el === holder || el === content || el.parentElement === content;
    const isBlockSized = rect.width >= own.width * share && rect.height >= own.height * share;

    if (skipped.has(el) || !(isFrame || isBlockSized)) {
      return;
    }
    const style = getComputedStyle(el);

    out[`${index}:${el.tagName.toLowerCase()}${el === holder ? ' (holder)' : ''}${el === content ? ' (content)' : ''}`] = {
      bg: style.backgroundColor,
      shadow: style.boxShadow,
      outline: style.outlineStyle === 'none' ? 'none' : `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
      border: style.borderTopColor,
    };
  });

  return out;
}, { blockId: id, skipSelectors: skip, share: BLOCK_SIZED });

const changed = (before: Record<string, Paint>, after: Record<string, Paint>): string[] => Object.entries(after).flatMap(([ key, paint ]) => {
  const was = before[key];

  return was === undefined || JSON.stringify(was) === JSON.stringify(paint) ? [] : [ `${key}: ${JSON.stringify(was)} -> ${JSON.stringify(paint)}` ];
});

/** The hover fill as the editor resolves it in the current theme. */
const hoverFill = (page: Page): Promise<string> => page.evaluate(() => {
  const probe = document.createElement('div');

  probe.style.backgroundColor = 'var(--blok-fill-hover-overlay)';
  document.querySelector('[data-blok-interface]')?.appendChild(probe);
  const value = getComputedStyle(probe).backgroundColor;

  probe.remove();

  return value;
});

const rest = async (page: Page): Promise<void> => {
  await page.mouse.move(1, 1);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};

const partPaint = async (page: Page, id: string, part: HoverPart): Promise<{ before: Paint; after: Paint } | string> => {
  const scope = `[data-blok-id="${id}${part.block ?? ''}"]`;
  const target = page.locator(`${scope} ${part.hover}`).first();
  const painted = page.locator(`${scope} ${part.painted ?? part.hover}`).first();
  const read = (): Promise<Paint> => painted.evaluate((el) => {
    const style = getComputedStyle(el);

    return { bg: style.backgroundColor, shadow: style.boxShadow, outline: style.outlineStyle, border: style.borderTopColor };
  });

  if (await target.count() === 0) {
    return `${part.name}: not found`;
  }
  await target.scrollIntoViewIfNeeded();
  await rest(page);
  const before = await read();

  await target.hover();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const after = await read();

  return { before, after };
};

/** What is wrong with one part's hover paint, if anything. */
const judge = (label: string, paint: HoverPart['paint'], { before, after }: { before: Paint; after: Paint }, fill: string): string[] => {
  if (paint === 'fill') {
    return [
      ...(after.bg !== fill || before.bg === fill ? [ `${label}: background ${before.bg} -> ${after.bg}, want -> ${fill}` ] : []),
      ...(after.shadow !== before.shadow || after.outline !== before.outline ? [ `${label}: only the fill may change, got ${JSON.stringify(before)} -> ${JSON.stringify(after)}` ] : []),
    ];
  }
  if (paint === 'mention') {
    return after.bg === MENTION_FILL && after.shadow.startsWith(`${MENTION_FILL} 0px 0px 0px 3px`) ? [] : [ `${label}: ${after.bg} / ${after.shadow}, want ${MENTION_FILL} with a 3px spread` ];
  }

  return after.bg === before.bg && after.shadow === before.shadow ? [] : [ `${label}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}, want no change` ];
};

test.describe('hover paints no block, only its row-like parts', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
  });

  test.afterEach(async ({ page }) => {
    await page.unroute(EMBED_ROUTE);
  });

  test('hovering a block paints no fill, shadow or outline on the block', async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
    await mount(page, HOVER_FIXTURES.flatMap((fixture) => fixture.blocks(`hover-${fixture.tool}`)));

    const problems: string[] = [];

    for (const fixture of HOVER_FIXTURES) {
      if (BLOCK_PAINT_EXEMPTIONS[fixture.tool] !== undefined) {
        continue;
      }
      const id = `hover-${fixture.tool}`;
      // A fill part (a page row, a file row) may be as big as the block: it is checked below, not here.
      const skip = fixture.parts.filter((part) => part.paint !== 'none').map((part) => part.painted ?? part.hover);
      // The holder's own content comes first in document order, before any child block's.
      const content = page.locator(`[data-blok-id="${id}"]`).locator('[data-blok-element-content]').first();

      await content.scrollIntoViewIfNeeded();
      await rest(page);
      const before = await blockPaint(page, id, skip);
      const box = await content.boundingBox();

      expect(box, id).not.toBeNull();
      // Right of centre and near the top: on the block's own surface, past leading parts.
      await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.75, (box?.y ?? 0) + Math.min((box?.height ?? 0) / 2, 12));
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

      problems.push(...changed(before, await blockPaint(page, id, skip)).map((line) => `${fixture.tool} ${line}`));
    }

    expect(problems).toEqual([]);
  });

  for (const scheme of [ 'light', 'dark' ] as const) {
    test(`row-like parts take the shared hover fill (${scheme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 1100, height: 900 });
      await mount(page, HOVER_FIXTURES.flatMap((fixture) => fixture.blocks(`hover-${fixture.tool}`)));

      const fill = await hoverFill(page);
      const problems: string[] = [];

      for (const fixture of HOVER_FIXTURES) {
        for (const part of fixture.parts) {
          const result = await partPaint(page, `hover-${fixture.tool}`, part);

          problems.push(...(typeof result === 'string' ? [ `${fixture.tool} ${result}` ] : judge(`${fixture.tool} ${part.name}`, part.paint, result, fill)));
        }
      }

      expect(problems).toEqual([]);
    });
  }
});
