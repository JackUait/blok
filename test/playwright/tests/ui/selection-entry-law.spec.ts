import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { SELECTION_BEHAVIOUR_FIXTURES, SELECTION_PAGE_TITLES } from '../../fixtures/selection-behaviour-fixtures';
import type { ClickOutcome, ClickProbe, SelectionBehaviourFixture } from '../../fixtures/selection-behaviour-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * The click map (RULES §1a): for every tool in the selection-behaviour
 * registry, a click on its text, on its box off the text line, and on each
 * part it declares leaves the outcome its row declares. A case with `pending`
 * in the registry is one Blok fails today; it runs as `test.fail()`.
 */

const HOLDER_ID = 'blok';
const EMBED_ROUTE = 'https://codepen.io/**';
/** How far left of the content box the side band is clicked: inside the box the plate covers (4px out). */
const BAND = 3;
/** How far inside the holder's top and bottom edge the space probes click: clear of the neighbor's subpixel edge. */
const EDGE = 2;

type Blocks = OutputData['blocks'];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data, titles }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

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
  }, { holder: HOLDER_ID, data: blocks, titles: SELECTION_PAGE_TITLES });
};

const settle = async (page: Page, ms = 250): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), ms);
};

/** The client point a probe clicks, or why there is none. */
const pointOf = (page: Page, id: string, probe: ClickProbe): Promise<{ x: number; y: number } | string> => page.evaluate(({ blockId, at, selector, point, band, edge }) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const content = holder?.querySelector(':scope > [data-blok-element-content]');

  if (!(holder instanceof HTMLElement) || !(content instanceof HTMLElement)) {
    return `no holder for ${blockId}`;
  }
  const own = (el: Element): boolean => el.closest('[data-blok-id]') === holder;
  const firstGlyph = (el: Element): DOMRect | null => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (node) => (node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
    const first = walker.nextNode();

    if (first === null) {
      return null;
    }
    const range = document.createRange();

    range.setStart(first, 0);
    range.setEnd(first, 1);

    return range.getBoundingClientRect();
  };
  const h = holder.getBoundingClientRect();
  const c = content.getBoundingClientRect();
  const midY = c.top + Math.min(c.height / 2, 14);

  if (selector !== undefined || at === 'text') {
    const el = selector === undefined
      ? Array.from(holder.querySelectorAll('[contenteditable="true"]')).find(own)
      : holder.querySelector(selector);

    if (!(el instanceof Element)) {
      return `no ${selector ?? 'text'} in ${blockId}`;
    }
    const r = el.getBoundingClientRect();

    if (point === 'left-edge') {
      return { x: r.left + 1, y: r.top + r.height / 2 };
    }
    const glyph = at === 'text' ? firstGlyph(el) : null;

    if (glyph !== null) {
      return { x: glyph.left + glyph.width / 2, y: glyph.top + glyph.height / 2 };
    }

    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  if (at === 'top-space' || at === 'bottom-space') {
    return { x: c.left + 20, y: at === 'top-space' ? h.top + edge : h.bottom - edge };
  }

  return { x: c.left - band, y: midY };
}, { blockId: id, at: probe.at, selector: probe.selector, point: probe.point, band: BAND, edge: EDGE });

/** The block ids under `id` in the row's blocks, `id` included. */
const subtree = (blocks: Blocks, id: string): Set<string> => {
  const out = new Set([ id ]);
  const queue = [ id ];
  const childrenOf = (parentId: string): string[] => {
    const listed = blocks.find((block) => block.id === parentId)?.content ?? [];

    return blocks.flatMap((block) => (block.id !== undefined && (block.parent === parentId || listed.includes(block.id)) ? [ block.id ] : []));
  };

  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    childrenOf(next).filter((child) => !out.has(child)).forEach((child) => {
      out.add(child);
      queue.push(child);
    });
  }

  return out;
};

/** What the click left: the selected ids, and whether the caret sits in the target block's holder. */
const after = (page: Page, id: string): Promise<{ selected: string[]; caretIn: boolean; caretAt: string | null }> => page.evaluate((blockId) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const active = document.activeElement;
  const editable = active instanceof HTMLElement && active.isContentEditable ? active : null;

  return {
    selected: Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''),
    caretIn: editable !== null && holder !== null && holder.contains(editable),
    caretAt: editable?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null,
  };
}, id);

const judge = (expected: ClickOutcome, state: { selected: string[]; caretIn: boolean; caretAt: string | null }, unit: Set<string>, id: string): string[] => {
  const { selected, caretIn, caretAt } = state;
  const seen = `selected [${selected.join(', ')}], caret in ${caretAt ?? 'nothing'}`;

  switch (expected) {
    case 'select':
      return selected.includes(id) && selected.every((s) => unit.has(s)) ? [] : [ `want ${id} selected; ${seen}` ];
    case 'caret':
      return selected.length === 0 && caretIn ? [] : [ `want a caret in ${id}; ${seen}` ];
    case 'own':
      return selected.length === 0 ? [] : [ `want no selection; ${seen}` ];
    case 'nothing':
      return selected.length === 0 && !caretIn ? [] : [ `want nothing; ${seen}` ];
  }
};

/**
 * Why a probe point is not on the spot it names, if it is not. Every point must hit the target block and no
 * other: the side band lies outside the holder, so it only must not hit another block. A box point must be
 * more than 2px off the text line (RULES E1); a part point must hit the part.
 */
const misplaced = (page: Page, id: string, probe: ClickProbe, at: { x: number; y: number }): Promise<string | null> => page.evaluate(({ blockId, name, selector, x, y }) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const hit = document.elementFromPoint(x, y);

  if (holder === null || hit === null) {
    return `lands on ${hit?.tagName ?? 'nothing'}`;
  }
  const row = hit.closest('[data-blok-id]');
  const onTarget = holder.contains(hit) || (name === 'left-band' && selector === undefined && row === null && hit.closest('[data-blok-interface]') !== null);

  if (!onTarget) {
    return `lands on ${hit.tagName} in ${row?.getAttribute('data-blok-id') ?? 'no block'}, not on ${blockId}`;
  }
  if (selector !== undefined) {
    const part = holder.querySelector(selector);

    return part !== null && part.contains(hit) ? null : `${name} lands on ${hit.tagName}, not on ${selector}`;
  }
  if (name === 'text') {
    return null;
  }
  const own = Array.from(holder.querySelectorAll('[contenteditable="true"]')).find((el) => el.closest('[data-blok-id]') === holder);
  const walker = own === undefined ? null : document.createTreeWalker(own, NodeFilter.SHOW_TEXT, (node) => (node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  const first = walker?.nextNode() ?? null;

  if (first === null) {
    return null;
  }
  const range = document.createRange();

  range.selectNodeContents(first);
  const line = range.getBoundingClientRect();
  const onLine = x >= line.left - 2 && y >= line.top - 2 && y <= line.bottom + 2;

  return onLine ? `${name} is on the text line` : null;
}, { blockId: id, name: probe.at, selector: probe.selector, x: at.x, y: at.y });

const probeProblem = async (page: Page, target: string, probe: ClickProbe): Promise<string | null> => {
  await page.locator(`[data-blok-id="${target}"]`).scrollIntoViewIfNeeded();
  const point = await pointOf(page, target, probe);

  return typeof point === 'string' ? point : misplaced(page, target, probe, point);
};

const label = (probe: ClickProbe): string => (probe.pending === undefined ? probe.at : `${probe.at} (waits on ${probe.pending})`);

test.describe('a click on a block leaves the outcome its registry row declares (RULES §1a)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test.afterEach(async ({ page }) => {
    await page.unroute(EMBED_ROUTE);
  });

  const run = (fixture: SelectionBehaviourFixture, probe: ClickProbe): void => {
    test(`${fixture.tool}: ${label(probe)} -> ${probe.expect}`, async ({ page }) => {
      test.fail(probe.pending !== undefined, `RULES ${probe.pending ?? ''}`);
      test.setTimeout(90_000);
      const id = `click-${fixture.tool}`;
      const own = fixture.blocks(id);
      // Lines around the block keep its edges off the page's first and last block.
      const blocks: Blocks = [
        { id: 'line-above', type: 'paragraph', data: { text: 'Line above' } },
        ...own,
        { id: 'line-below', type: 'paragraph', data: { text: 'Line below' } },
      ];

      await mount(page, blocks);
      const target = `${id}${probe.block ?? ''}`;
      const holder = page.locator(`[data-blok-id="${target}"]`);

      await holder.scrollIntoViewIfNeeded();
      await page.mouse.move(1, 1);
      await settle(page, 400);
      const point = await pointOf(page, target, probe);

      expect(typeof point === 'string' ? point : '', 'the probe point exists').toBe('');
      if (typeof point === 'string') {
        return;
      }
      await page.mouse.click(point.x, point.y);
      await settle(page);

      expect(judge(probe.expect, await after(page, target), subtree(blocks, target), target)).toEqual([]);
    });
  };

  // Never marked failing: a probe that misses its spot would make an expected failure for the wrong reason.
  test('every probe point lands on the spot it names', async ({ page }) => {
    test.setTimeout(300_000);
    const problems: string[] = [];

    for (const fixture of SELECTION_BEHAVIOUR_FIXTURES) {
      const id = `click-${fixture.tool}`;

      await gotoTestPage(page);
      await mount(page, [
        { id: 'line-above', type: 'paragraph', data: { text: 'Line above' } },
        ...fixture.blocks(id),
        { id: 'line-below', type: 'paragraph', data: { text: 'Line below' } },
      ]);
      await page.mouse.move(1, 1);
      await settle(page, 400);
      for (const probe of fixture.clicks) {
        const wrong = await probeProblem(page, `${id}${probe.block ?? ''}`, probe);

        problems.push(...(wrong === null ? [] : [ `${fixture.tool} ${probe.at}: ${wrong}` ]));
      }
    }

    expect(problems).toEqual([]);
  });

  for (const fixture of SELECTION_BEHAVIOUR_FIXTURES) {
    for (const probe of fixture.clicks) {
      run(fixture, probe);
    }
  }
});
