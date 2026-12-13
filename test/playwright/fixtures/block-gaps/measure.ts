import type { Page } from '@playwright/test';

/**
 * Reads the gap between every two neighbouring blocks, the way Notion's gaps are stated:
 * from the bottom of what the first block shows to the top of what the next one shows.
 * A block shows its text lines, each as its whole line box (line-height), and any painted
 * box: a fill, a visible border, an image or other media. Nested blocks count as part of their parent.
 * @param page - a page with a mounted editor
 * @param parentId - the block whose children are measured, or null for the page
 * @param skipIdPrefix - a block whose id starts with this is left out (a container's own title)
 * @returns gap in px per "A>B" key, where A and B are the id prefixes before the first "-"
 */
export const measureGaps = (page: Page, parentId: string | null, skipIdPrefix: string): Promise<Record<string, number>> =>
  measure(page, parentId, skipIdPrefix, 'kind');

/**
 * The gap between every two neighbouring blocks on the page, keyed "idA>idB".
 * @param page - a page with a mounted editor
 */
export const measureNeighbours = (page: Page): Promise<Record<string, number>> => measure(page, null, '\u0000', 'id');

/**
 * The gap between named blocks, each read by its own text lines and painted boxes only:
 * a parent's children do not count as part of it. Keyed "idA>idB".
 * @param page - a page with a mounted editor
 * @param pairs - the block ids to measure between, upper block first
 */
export const measureOwnGaps = (page: Page, pairs: ReadonlyArray<readonly [string, string]>): Promise<Record<string, number>> =>
  measure(page, null, '\u0000', 'id', pairs);

/**
 * From the upper block's own text line to everything the lower block shows, its children included.
 * Keyed "idA>idB". For a container's own line to its first child: the container's other parts
 * (a quote bar running down beside its children) would otherwise count as the upper block.
 * @param page - a page with a mounted editor
 * @param pairs - the block ids to measure between, upper block first
 */
export const measureLineToBlock = (page: Page, pairs: ReadonlyArray<readonly [string, string]>): Promise<Record<string, number>> =>
  measure(page, null, '\u0000', 'id', pairs, true);

const measure = (
  page: Page,
  parentId: string | null,
  skipIdPrefix: string,
  keyBy: 'kind' | 'id',
  ownPairs: ReadonlyArray<readonly [string, string]> = [],
  lineToBlock = false
): Promise<Record<string, number>> =>
  page.evaluate(({ parent, skip, byId, pairs, toBlock }) => {
    const own = pairs.length > 0;
    const mine = (holder: Element, el: Element, ownOnly: boolean): boolean => !ownOnly || el.closest('[data-blok-element]') === holder;
    const shown = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);

      if (!(rect.width > 0 && rect.height > 0) || style.visibility === 'hidden' || style.display === 'none') {
        return false;
      }
      for (let node: Element | null = el; node !== null && node !== document.body; node = node.parentElement) {
        const own = getComputedStyle(node);

        if (Number(own.opacity) === 0 || own.visibility === 'hidden') {
          return false;
        }
      }

      return true;
    };
    const painted = (el: Element): boolean => {
      const style = getComputedStyle(el);
      const fill = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
      const border = (['Top', 'Bottom', 'Left', 'Right'] as const).some((side) =>
        parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
        // Only a zero alpha is clear: rgb(0, 0, 0) is a black line, like the quote bar.
        && !/^rgba\(.*, 0\)$|transparent/.test(style.getPropertyValue(`border-${side.toLowerCase()}-color`)));

      return fill || border || /^(IMG|SVG|svg|VIDEO|AUDIO|IFRAME|CANVAS|INPUT)$/.test(el.tagName);
    };
    const extent = (holder: Element, ownOnly = own, linesOnly = false): { top: number; bottom: number } | null => {
      const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
      const texts: Text[] = [];

      while (walker.nextNode() !== null) {
        texts.push(walker.currentNode as Text);
      }
      const lines = texts
        .filter((node) => node.textContent?.trim() && node.parentElement !== null && mine(holder, node.parentElement, ownOnly) && shown(node.parentElement) && node.parentElement.closest('[data-list-marker]') === null)
        .flatMap((node) => {
          const range = document.createRange();
          // A text line counts as its whole line box: the glyph box depends on the font and how the browser rounds it.
          const lineHeight = parseFloat(getComputedStyle(node.parentElement as Element).lineHeight);

          range.selectNodeContents(node);

          return [...range.getClientRects()]
            .filter((rect) => rect.width > 0)
            .map((rect) => {
              const leading = Number.isNaN(lineHeight) ? 0 : (lineHeight - rect.height) / 2;

              return new DOMRect(rect.left, rect.top - leading, rect.width, rect.height + 2 * leading);
            });
        });
      const paints = linesOnly ? [] : [holder, ...holder.querySelectorAll('*')].filter((el) => mine(holder, el, ownOnly) && shown(el) && painted(el)).map((el) => el.getBoundingClientRect());
      const rects = [...lines, ...paints];

      return rects.length === 0 ? null : { top: Math.min(...rects.map((rect) => rect.top)), bottom: Math.max(...rects.map((rect) => rect.bottom)) };
    };
    if (own) {
      const byIdBox = (id: string, ownOnly: boolean, linesOnly: boolean): { top: number; bottom: number } | null => {
        const holder = document.querySelector(`[data-blok-element][data-blok-id="${id}"]`);

        return holder === null ? null : extent(holder, ownOnly, linesOnly);
      };
      const entries = pairs.flatMap(([upper, lower]): Array<[string, number]> => {
        const a = byIdBox(upper, true, toBlock);
        const b = byIdBox(lower, !toBlock, false);

        return a === null || b === null ? [] : [[`${upper}>${lower}`, Math.round((b.top - a.bottom) * 1000) / 1000]];
      });

      return Object.fromEntries(entries);
    }
    const holders = parent === null
      ? [...document.querySelectorAll('[data-blok-editor] [data-blok-element]')].filter((el) => el.parentElement?.closest('[data-blok-element]') === null)
      : [...document.querySelectorAll(`[data-blok-element][data-blok-id="${parent}"] [data-blok-element]`)]
        .filter((el) => el.parentElement?.closest('[data-blok-element]')?.getAttribute('data-blok-id') === parent);
    const measured = holders
      .filter((el) => !(el.getAttribute('data-blok-id') ?? '').startsWith(skip))
      .map((el) => {
        const id = el.getAttribute('data-blok-id') ?? '';

        return { key: byId ? id : id.split('-')[0].toUpperCase(), box: extent(el) };
      });
    const gaps: Record<string, number> = {};
    // A block that shows nothing (a spacer) is not an edge: its neighbours pair up across it.
    const shownBlocks = measured.filter((entry) => entry.box !== null);

    for (let index = 1; index < shownBlocks.length; index++) {
      const above = shownBlocks[index - 1];
      const below = shownBlocks[index];

      if (above.box !== null && below.box !== null) {
        gaps[`${above.key}>${below.key}`] = Math.round((below.box.top - above.box.bottom) * 1000) / 1000;
      }
    }

    return gaps;
  }, { parent: parentId, skip: skipIdPrefix, byId: keyBy === 'id', pairs: ownPairs, toBlock: lineToBlock });
