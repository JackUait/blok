import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import type { ContainerFixture } from '../../fixtures/selection-paint-fixtures';
import { CONTAINER_FIXTURES, isImpossiblePair, LEAF_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * The selection plate's box, as Notion draws its halo (CLAUDE.md "Block selection paint law"):
 * - the holder box 2px in on top and bottom, the content box 4px out on each side (6px past the text, which sits 2px in);
 * - a list item or toggle edge: 1px by a list sibling, else 0px under a list parent, else 2px;
 * - a list item that ends a list item or toggle: its bottom sits on its row, as Notion's 29px row box does;
 * - where a holder's margin pulls it over the one above, both plates stop at the middle;
 * - a selected parent and its flat children are one plate: the pieces meet, square there,
 *   and every piece spans the parent's column;
 * - a table's plate is the grid a user sees, unless it is a piece of a joined plate;
 * - a block whose tool root marks its parts (data-blok-plate-parts) shows one plate per part, each 2px
 *   inside the part's own box, and no plate over the whole block (Notion's database: title, then view);
 * - the corner: a rounded frame that spans the plate's width shares its centre with the plate,
 *   so the plate's corner is the frame's corner plus the gap between them; a table's plate is
 *   its grid, so 0; every other plate 4;
 * - nothing clips the plate.
 * Every expected number comes from holder and content rects, never from the CSS that draws the plate.
 */

const HOLDER_ID = 'blok';
const EMBED_ROUTE = 'https://codepen.io/**';
const TOLERANCE = 0.5;
const OVERHANG = 4;
const LIST_KINDS = [ 'list', 'toggle' ];
const FLAT_CORNER = 4;

/** A parent whose children are flat holders beside it, not inside it. */
const flatParent = (tool: string, type: string, data: Record<string, unknown>): ContainerFixture => ({
  tool,
  blocks: (idPrefix, childIds) => [ { id: idPrefix, type, data, content: childIds } ],
  childParentId: (idPrefix) => idPrefix,
});

const CONTAINERS: ContainerFixture[] = [
  ...CONTAINER_FIXTURES,
  flatParent('paragraph-parent', 'paragraph', { text: 'A parent line' }),
  flatParent('list-parent', 'list', { text: 'A parent item', style: 'unordered' }),
];

/** Runs where the list rules show: list items between other blocks, and under a toggle. */
const LIST_RUNS: OutputData['blocks'] = [
  { id: 'run-h', type: 'header', data: { text: 'A heading', level: 2 } },
  { id: 'run-a', type: 'list', data: { text: 'First item', style: 'unordered' } },
  { id: 'run-b', type: 'list', data: { text: 'Middle item', style: 'unordered' } },
  { id: 'run-t', type: 'toggle', data: { text: 'A toggle', isOpen: false } },
  { id: 'run-p', type: 'paragraph', data: { text: 'After the run' } },
  { id: 'run-q', type: 'paragraph', data: { text: 'Another paragraph' } },
  { id: 'kid-t', type: 'toggle', data: { text: 'A toggle with items', isOpen: true }, content: [ 'kid-h', 'kid-a', 'kid-b' ] },
  { id: 'kid-h', type: 'header', data: { text: 'A heading inside', level: 1 }, parent: 'kid-t' },
  { id: 'kid-a', type: 'list', data: { text: 'An item inside', style: 'unordered' }, parent: 'kid-t' },
  { id: 'kid-b', type: 'list', data: { text: 'The last item inside', style: 'unordered' }, parent: 'kid-t' },
  { id: 'end-p', type: 'paragraph', data: { text: 'The end' } },
];

const documentBlocks = (): OutputData['blocks'] => {
  const blocks: OutputData['blocks'] = [];

  for (const leaf of LEAF_FIXTURES) {
    blocks.push(...leaf.blocks(null, `top-${leaf.tool}`));
  }

  for (const container of CONTAINERS) {
    const prefix = `in-${container.tool}`;
    const parentId = container.childParentId(prefix);
    const leaves = LEAF_FIXTURES.filter((leaf) => !isImpossiblePair(container.tool, leaf.tool));
    const children = leaves.map((leaf) => leaf.blocks(parentId, `${prefix}-${leaf.tool}`)).flat();
    const childIds = children.filter((block) => block.parent === parentId).map((block) => block.id ?? '');

    blocks.push(...container.blocks(prefix, childIds), ...children);
  }

  blocks.push(...LIST_RUNS);

  return blocks;
};

/** Wider than the column, so the column takes its own width. */
const WIDE_HOST = 900;

const mount = async (page: Page, blocks: OutputData['blocks'], { pageLink = false, width = 760, align = 'left' }: { pageLink?: boolean; width?: number; align?: 'left' | 'center' } = {}): Promise<void> => {
  await page.evaluate(async ({ holder, data, withPageLink, hostWidth, contentAlign }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = `${hostWidth}px`;
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // test.html leaves page-link out of the default tools. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const pageConfig = { resolve: () => ({ title: 'A linked page' }), open: () => undefined };
    const tools = withPageLink
      ? {
        page: { class: window.defaultBlockTools.page.class, config: pageConfig },
        'page-link': { class: (await import(toolsUrl) as { PageLink: unknown }).PageLink, config: pageConfig },
      }
      : undefined;
    const blok = new window.Blok({ holder, data: { blocks: data }, style: { contentAlign }, ...(tools === undefined ? {} : { tools }) });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks, withPageLink: pageLink, hostWidth: width, contentAlign: align });
  await openFixtureToggles(page, { blocks });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};

const selectAll = async (page: Page): Promise<void> => {
  const total = await page.locator(`#${HOLDER_ID} [data-blok-testid="block-wrapper"]`).count();

  await page.locator(`#${HOLDER_ID} [contenteditable="true"]`).first().click();

  for (let press = 0; press < 4; press++) {
    await page.keyboard.press('ControlOrMeta+a');

    if (await page.locator('[data-blok-selected="true"]').count() === total) {
      return;
    }
  }

  expect(await page.locator('[data-blok-selected="true"]').count()).toBe(total);
};

/** Tools that draw a rounded frame in some state. A new framed tool belongs here. */
const FRAMED_TOOLS = [ 'callout', 'code', 'image', 'file', 'audio', 'video', 'tabs', 'embed', 'bookmark' ];

type Plate = {
  id: string;
  tool: string;
  join: string | null;
  plate: { top: number; bottom: number; left: number; right: number };
  expected: { top: number; bottom: number; left: number; right: number };
  radius: string[];
  /** The corner the rule wants, and the frame it came from. */
  corner: { expected: number; why: string };
  clippedBy: string[];
};

/**
 * Every painted plate that is not under another painted block, with the box the rules expect.
 * A piece of a joined plate expects the parent's column; its top and bottom are checked as seams.
 */
const readPlates = (page: Page): Promise<Plate[]> => page.evaluate(({ overhang, listKinds, flatCorner }) => {
  const PAINTED = '[data-blok-selected="true"], [data-blok-plate-leaving], [data-blok-plate-cover]';
  const isHolder = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.matches('[data-blok-element]');
  const contentOf = (holder: Element): HTMLElement | null => holder.querySelector(':scope > [data-blok-element-content]');
  const toolOf = (el: Element | null | undefined): string => el?.getAttribute('data-blok-component') ?? '';
  const isList = (el: Element | null | undefined): boolean => listKinds.includes(toolOf(el));
  const depthOf = (el: Element): number => Number(el.getAttribute('data-blok-depth') ?? 0);
  const px = (value: string): number => parseFloat(value) || 0;

  /** The tree sibling on one side: the nearest holder at the same depth before the list climbs out. */
  const treeSibling = (holder: HTMLElement, step: 'previousElementSibling' | 'nextElementSibling'): HTMLElement | null => {
    for (let el = holder[step]; isHolder(el); el = el[step]) {
      if (depthOf(el) === depthOf(holder)) {
        return el;
      }
      if (depthOf(el) < depthOf(holder)) {
        return null;
      }
    }

    return null;
  };

  /** The tree parent: a shallower holder above in the same list, or the block that owns the list. */
  const treeParent = (holder: HTMLElement): HTMLElement | null => {
    for (let el = holder.previousElementSibling; isHolder(el); el = el.previousElementSibling) {
      if (depthOf(el) < depthOf(holder)) {
        return el;
      }
    }

    return holder.parentElement?.closest('[data-blok-element]') ?? null;
  };

  const inset = (holder: HTMLElement, sibling: HTMLElement | null): number => {
    if (!isList(holder)) {
      return 2;
    }

    if (sibling !== null && isList(sibling)) {
      return 1;
    }

    return isList(treeParent(holder)) ? 0 : 2;
  };

  /**
   * The space under a row that ends a list item or toggle: Notion's box ends on the row.
   * It is half of what two list rows close up by.
   */
  const roomUnderLastRow = (holder: HTMLElement, root: HTMLElement, overlap: number): number => {
    const isLast = treeSibling(holder, 'nextElementSibling') === null && overlap === 0;

    if (toolOf(holder) !== 'list' || !isLast || inset(root, treeSibling(root, 'nextElementSibling')) !== 0) {
      return 0;
    }
    const style = getComputedStyle(holder);
    const gap = (name: string): number => px(style.getPropertyValue(`--blok-gap-${name}`));
    // The space its parents add after it is in its holder too, and only a joined plate covers it.
    const nestOut = holder === root ? Number(holder.getAttribute('data-blok-nest-out') ?? 0) * gap('nested') : 0;

    return (gap('list-above') + gap('list-below') - gap('list-row')) / 2 + nestOut;
  };

  /** The visible grid of a table, as the matrix spec measures it. */
  const tableGrid = (content: HTMLElement): DOMRect | null => {
    const scroller = content.querySelector(':scope > [data-blok-table-root] > [data-blok-table-scroll]');
    const grid = scroller?.querySelector(':scope > table');

    if (!(scroller instanceof HTMLElement) || !(grid instanceof HTMLElement)) {
      return null;
    }
    const s = scroller.getBoundingClientRect();
    const g = grid.getBoundingClientRect();
    const left = Math.max(g.left, s.left + scroller.clientLeft);
    const top = Math.max(g.top, s.top + scroller.clientTop);

    return new DOMRect(left, top, Math.min(g.right, s.left + scroller.clientLeft + scroller.clientWidth) - left, Math.min(g.bottom, s.top + scroller.clientTop + scroller.clientHeight) - top);
  };

  /** The holder whose plate a joined piece belongs to. */
  const rootOf = (holder: HTMLElement): HTMLElement => {
    let root = holder;

    for (let el = holder.previousElementSibling; isHolder(el); el = el.previousElementSibling) {
      const join = el.getAttribute('data-blok-plate-join');

      if (join === 'start') {
        return el;
      }
      if (join !== 'middle') {
        return root;
      }
      root = el;
    }

    return root;
  };

  const ancestorsClipping = (content: HTMLElement, rect: DOMRect): string[] => {
    const clipped: string[] = [];

    for (let el = content.parentElement; el !== null && el.id !== 'blok'; el = el.parentElement) {
      const style = getComputedStyle(el);
      const clipsX = style.overflowX !== 'visible' || style.contain.includes('paint');
      const clipsY = style.overflowY !== 'visible' || style.contain.includes('paint');

      if (!clipsX && !clipsY) {
        continue;
      }
      const box = el.getBoundingClientRect();
      const left = box.left + el.clientLeft;
      const top = box.top + el.clientTop;
      const outX = clipsX && (rect.left < left - 0.5 || rect.right > left + el.clientWidth + 0.5);
      const outY = clipsY && (rect.top < top - 0.5 || rect.bottom > top + el.clientHeight + 0.5);

      if (outX || outY) {
        clipped.push(`${el.tagName}[${Array.from(el.attributes, (a) => a.name).filter((n) => n.startsWith('data-')).slice(0, 2).join(',')}]`);
      }
    }

    return clipped;
  };

  const MEDIA = [ 'IMG', 'VIDEO', 'IFRAME', 'CANVAS', 'PICTURE' ];
  const opaque = (color: string): boolean => color !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(color);

  /** Drawn on screen: a fill, a line, a shadow, or a picture. Hover plates and bare boxes are not frames. */
  const visible = (el: Element, style: CSSStyleDeclaration): boolean => MEDIA.includes(el.tagName)
    || opaque(style.backgroundColor)
    || (px(style.borderTopWidth) > 0 && opaque(style.borderTopColor))
    || style.boxShadow !== 'none'
    // A rounded clip around a picture or a frame of another page draws the picture's corner.
    || (style.overflow !== 'visible' && el.querySelector(MEDIA.join(',').toLowerCase()) !== null);

  /**
   * The block's own rounded frame that spans the plate's width: the widest drawn element with a
   * corner, both sides within two overhangs of the plate's sides. Null when there is none.
   */
  const frameOf = (holder: HTMLElement, content: HTMLElement, plate: DOMRect): { radius: number; left: number; right: number; name: string } | null => {
    let best: { radius: number; left: number; right: number; name: string; width: number } | null = null;

    for (const el of Array.from(content.querySelectorAll('*'))) {
      if (el.closest('[data-blok-element]') !== holder) {
        continue;
      }
      const style = getComputedStyle(el);
      const radius = Math.max(px(style.borderTopLeftRadius), px(style.borderTopRightRadius), px(style.borderBottomRightRadius), px(style.borderBottomLeftRadius));
      const box = el.getBoundingClientRect();
      const left = box.left - plate.left;
      const right = plate.right - box.right;

      if (radius <= 0 || box.height < 16 || style.visibility === 'hidden' || !visible(el, style)) {
        continue;
      }
      if (left < -0.5 || right < -0.5 || left > 2 * overhang || right > 2 * overhang) {
        continue;
      }
      if (best === null || box.width > best.width) {
        best = { radius, left, right, name: el.tagName.toLowerCase(), width: box.width };
      }
    }

    return best;
  };

  /** The box a part's plate sits 2px inside. A database table ends at its last row: Notion leaves the room under it bare. */
  const partBox = (part: HTMLElement): DOMRect => {
    const r = part.getBoundingClientRect();
    const grid = part.querySelector('[data-blok-database-table-grid]');
    const bottom = grid === null ? r.bottom : grid.getBoundingClientRect().bottom;

    return new DOMRect(r.left, r.top, r.width, bottom - r.top);
  };

  /** One plate per shown part, or a problem when the block still paints itself whole. */
  const partPlates = (holder: HTMLElement, content: HTMLElement, root: Element): Plate[] => {
    const id = holder.getAttribute('data-blok-id') ?? '';
    const own = getComputedStyle(content, '::after');
    const slab: Plate[] = own.content === 'none' || own.display === 'none' ? [] : [ {
      id, tool: toolOf(holder), join: null,
      plate: { top: NaN, bottom: NaN, left: NaN, right: NaN }, expected: { top: 0, bottom: 0, left: 0, right: 0 }, radius: [], corner: { expected: NaN, why: '' }, clippedBy: [ 'one plate over the whole block' ],
    } ];
    const parts = Array.from(root.querySelectorAll<HTMLElement>(':scope > [data-blok-plate-part], :scope > [data-blok-plate-parts] > [data-blok-plate-part]'))
      .filter((part) => part.getBoundingClientRect().height > 0);

    // Notion's database halo starts 6px before the title, which sits on the column's edge, and is 4px narrower than the column.
    const title = toolOf(holder) === 'database' ? root.querySelector('[data-blok-database-title]') : null;
    const sideOf = (box: DOMRect): { left: number; right: number } => {
      if (title === null) {
        return { left: box.left + 2, right: box.right - 2 };
      }
      const left = title.getBoundingClientRect().left - 6;

      return { left, right: left + Math.min(box.width, 708) - 4 };
    };

    /** The widest drawn rounded frame inside a part, for a part that hugs its picture or player. */
    const frameRadiusIn = (part: HTMLElement): number => {
      let best = { width: 0, radius: 0 };

      for (const el of Array.from(part.querySelectorAll('*'))) {
        const style = getComputedStyle(el);
        const radius = px(style.borderTopLeftRadius);
        const box = el.getBoundingClientRect();

        if (radius > 0 && box.height >= 16 && visible(el, style) && box.width > best.width) {
          best = { width: box.width, radius };
        }
      }

      return best.radius;
    };

    return [ ...slab, ...parts.map((part, index) => {
      const after = getComputedStyle(part, '::after');
      const r = part.getBoundingClientRect();
      const box = partBox(part);
      const side = sideOf(box);
      const drawn = after.content !== 'none' && after.display !== 'none';
      // A picture or player with its caption: the plate hugs it, the gap out on every side, and shares its centre.
      const hug = part.hasAttribute('data-blok-plate-hug');
      const gap = overhang + 2;

      return {
        id: `${id}#${index}`,
        tool: toolOf(holder),
        join: null,
        plate: drawn
          ? { top: r.top + px(after.top), bottom: r.bottom - px(after.bottom), left: r.left + px(after.left), right: r.right - px(after.right) }
          : { top: NaN, bottom: NaN, left: NaN, right: NaN },
        expected: hug
          ? { top: r.top - gap, bottom: r.bottom + gap, left: r.left - gap, right: r.right + gap }
          : { top: box.top + 2, bottom: box.bottom - 2, ...side },
        radius: [ after.borderTopLeftRadius, after.borderTopRightRadius, after.borderBottomRightRadius, after.borderBottomLeftRadius ],
        corner: hug ? { expected: frameRadiusIn(part) + gap, why: `hugged frame + gap ${gap}` } : { expected: flatCorner, why: 'a part' },
        clippedBy: drawn ? [] : [ 'no plate' ],
      };
    }) ];
  };

  const holders = Array.from(document.querySelectorAll<HTMLElement>('#blok [data-blok-element]'))
    .filter((holder) => holder.matches(PAINTED) && holder.parentElement?.closest(PAINTED) === null && holder.closest('[data-blok-table-cell-blocks]') === null);

  return holders.flatMap((holder) => {
    const content = contentOf(holder);

    if (content === null) {
      return [];
    }
    const partsRoot = content.querySelector(':scope > [data-blok-plate-parts]');

    // A piece of a joined plate spans the parent's column like any other piece.
    if (partsRoot !== null && !holder.hasAttribute('data-blok-plate-join')) {
      return partPlates(holder, content, partsRoot);
    }
    const after = getComputedStyle(content, '::after');

    if (after.content === 'none' || after.display === 'none') {
      return [ {
        id: holder.getAttribute('data-blok-id') ?? '', tool: toolOf(holder), join: null,
        plate: { top: NaN, bottom: NaN, left: NaN, right: NaN }, expected: { top: 0, bottom: 0, left: 0, right: 0 }, radius: [], corner: { expected: NaN, why: '' }, clippedBy: [ 'no plate' ],
      } ];
    }
    const c = content.getBoundingClientRect();
    const plate = new DOMRect(c.left + px(after.left), c.top + px(after.top), c.width - px(after.left) - px(after.right), c.height - px(after.top) - px(after.bottom));
    const h = holder.getBoundingClientRect();
    const join = holder.getAttribute('data-blok-plate-join');
    const prev = isHolder(holder.previousElementSibling) ? holder.previousElementSibling : null;
    const next = isHolder(holder.nextElementSibling) ? holder.nextElementSibling : null;
    const overlapTop = prev === null ? 0 : Math.max(0, prev.getBoundingClientRect().bottom - h.top);
    const overlapBottom = next === null ? 0 : Math.max(0, h.bottom - next.getBoundingClientRect().top);
    const root = join === null ? holder : rootOf(holder);
    // A list item indents its own row, not its holder: its column starts at the row.
    const row = toolOf(root) === 'list' ? root.querySelector(':scope > [data-blok-element-content] [role="listitem"]') : null;
    const rootColumn = contentOf(root)?.getBoundingClientRect() ?? c;
    const column = row === null ? rootColumn : new DOMRect(row.getBoundingClientRect().left, rootColumn.top, rootColumn.right - row.getBoundingClientRect().left, rootColumn.height);
    const joinedTop = join === 'middle' || join === 'end';
    const joinedBottom = join === 'start' || join === 'middle';
    // A table alone fits its grid; as a piece of a joined plate it spans the column like the rest.
    const grid = toolOf(holder) === 'table' && join === null ? tableGrid(content) : null;
    // A page row's plate is its 28px row with 4px around it (Notion), up to the middle of an overlap.
    const pageRow = [ 'page', 'page-link' ].includes(toolOf(holder)) ? content.querySelector('a')?.getBoundingClientRect() ?? null : null;
    const top = h.top + overlapTop / 2 + (joinedTop ? 0 : inset(holder, treeSibling(holder, 'previousElementSibling')));
    const bottom = h.bottom - overlapBottom / 2 - (joinedBottom ? 0 : inset(root, treeSibling(root, 'nextElementSibling')) + roomUnderLastRow(holder, root, overlapBottom));
    const expected = grid !== null
      ? { top: grid.top, bottom: grid.bottom, left: grid.left, right: grid.right }
      : {
        top: pageRow !== null && !joinedTop ? Math.max(pageRow.top - overhang, h.top + overlapTop / 2) : top,
        bottom: pageRow !== null && !joinedBottom ? Math.min(pageRow.bottom + overhang, h.bottom - overlapBottom / 2) : bottom,
        left: column.left - overhang,
        right: column.right + overhang,
      };

    // A piece of a joined plate spans the parent's column, so no frame of its own sits at its corners.
    const frame = grid !== null || join !== null ? null : frameOf(holder, content, plate);
    const corner = ((): { expected: number; why: string } => {
      if (grid !== null) {
        return { expected: 0, why: 'the grid' };
      }
      if (frame === null) {
        return { expected: flatCorner, why: 'no frame' };
      }
      if (content.querySelector(':scope > [data-blok-plate-flat]') !== null) {
        return { expected: flatCorner, why: 'keeps 4, as in Notion' };
      }
      if (Math.abs(frame.left - frame.right) > 0.5) {
        return { expected: NaN, why: `${frame.name} off centre: ${frame.left.toFixed(2)} left, ${frame.right.toFixed(2)} right` };
      }

      return { expected: frame.radius + frame.left, why: `${frame.name} ${frame.radius} + gap ${frame.left.toFixed(2)}` };
    })();

    return [ {
      id: holder.getAttribute('data-blok-id') ?? '',
      tool: toolOf(holder),
      join,
      corner,
      plate: { top: plate.top, bottom: plate.bottom, left: plate.left, right: plate.right },
      expected,
      radius: [ after.borderTopLeftRadius, after.borderTopRightRadius, after.borderBottomRightRadius, after.borderBottomLeftRadius ],
      clippedBy: ancestorsClipping(content, plate),
    } ];
  });
}, { overhang: OVERHANG, listKinds: LIST_KINDS, flatCorner: FLAT_CORNER });

const off = (a: number, b: number): boolean => !(Math.abs(a - b) <= TOLERANCE);

/** Plates whose box is not the rule's box, with both boxes. */
const wrongBoxes = (plates: Plate[]): string[] => plates.flatMap(({ id, plate, expected, clippedBy }) => {
  const sides = (Object.keys(plate) as Array<keyof Plate['plate']>).filter((side) => off(plate[side], expected[side]));

  return sides.length === 0 && clippedBy.length === 0
    ? []
    : [ `${id}: ${sides.map((side) => `${side} ${plate[side].toFixed(2)} != ${expected[side].toFixed(2)}`).join(', ')} ${clippedBy.join(' ')}`.trim() ];
});

/**
 * Plates whose outer corners are not the rule's corner. Seams of a joined plate are square
 * (brokenJoins checks them), so only a corner the plate draws round is compared.
 */
const wrongCorners = (plates: Plate[]): string[] => plates.flatMap(({ id, join, radius, corner }) => {
  const drawn = radius.map((value) => parseFloat(value)).filter((value) => value > 0);
  // A middle piece of a joined plate is square all round.
  const squareWhole = drawn.length === 0 && join === null && corner.expected !== 0;
  const bad = squareWhole || drawn.some((value) => off(value, corner.expected));

  return bad ? [ `${id}: ${radius.join(' ')} != ${corner.expected} (${corner.why})` ] : [];
});

/** The plates of a joined family must meet edge to edge and keep square corners there. */
const brokenJoins = (plates: Plate[]): string[] => plates.flatMap((piece, index) => {
  const next = plates[index + 1];
  const problems: string[] = [];

  if ((piece.join === 'start' || piece.join === 'middle') && next !== undefined) {
    if (off(piece.plate.bottom, next.plate.top)) {
      problems.push(`${piece.id} → ${next.id}: ${piece.plate.bottom.toFixed(2)} vs ${next.plate.top.toFixed(2)}`);
    }
    if (piece.radius[2] !== '0px' || piece.radius[3] !== '0px' || next.radius[0] !== '0px' || next.radius[1] !== '0px') {
      problems.push(`${piece.id} → ${next.id}: rounded seam ${piece.radius.join(' ')} / ${next.radius.join(' ')}`);
    }
  }

  return problems;
});

test.describe('the selection plate has Notion\'s box', () => {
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

  test('every tool, on the page and in every container, after select-all', async ({ page }) => {
    test.setTimeout(120_000);
    await mount(page, documentBlocks());
    await selectAll(page);

    const plates = await readPlates(page);

    expect(plates.length).toBeGreaterThan(60);
    expect(wrongBoxes(plates)).toEqual([]);
    expect(brokenJoins(plates)).toEqual([]);
    expect(wrongCorners(plates)).toEqual([]);
  });

  test('a framed block in every container shares a centre with its frame', async ({ page }) => {
    test.setTimeout(180_000);
    const framed = LEAF_FIXTURES.filter((leaf) => FRAMED_TOOLS.includes(leaf.tool));
    const problems: string[] = [];
    let checked = 0;

    for (const container of CONTAINER_FIXTURES) {
      const prefix = `in-${container.tool}`;
      const parentId = container.childParentId(prefix);
      const leaves = framed.filter((leaf) => !(container.tool === 'tab' && leaf.tool === 'tabs'));
      const lead = { id: `${prefix}-lead`, type: 'paragraph', data: { text: 'The first line' }, parent: parentId };
      const children = [ lead, ...leaves.map((leaf) => leaf.blocks(parentId, `${prefix}-${leaf.tool}`)).flat() ];
      const childIds = children.filter((block) => block.parent === parentId).map((block) => block.id ?? '');
      const ids = leaves.map((leaf) => `${prefix}-${leaf.tool}`);

      await gotoTestPage(page);
      await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
      await mount(page, [ ...container.blocks(prefix, childIds), ...children ]);

      // Shift+Down walks the selection over the container's children, one block each.
      await page.locator(`[data-blok-id="${lead.id}"] [contenteditable="true"]`).click();
      await page.keyboard.press('Escape');
      for (let step = 0; step < ids.length; step++) {
        await page.keyboard.press('Shift+ArrowDown');
      }
      await expect(page.locator(`[data-blok-id="${ids.at(-1)}"]`)).toHaveAttribute('data-blok-selected', 'true');

      // A picture or player's plate is its hugging part, `<id>#0`.
      const plates = (await readPlates(page)).filter((plate) => ids.includes(plate.id.split('#')[0]));

      checked += plates.length;
      problems.push(...wrongCorners(plates), ...wrongBoxes(plates));
    }

    expect(checked).toBeGreaterThan(40);
    expect(problems).toEqual([]);
  });

  test('list items sit 2px apart and paragraphs 4px apart, as in Notion', async ({ page }) => {
    await mount(page, LIST_RUNS);
    await selectAll(page);

    const plates = Object.fromEntries((await readPlates(page)).map((plate) => [ plate.id, plate.plate ]));
    const gap = (above: string, below: string): number => Number((plates[below].top - plates[above].bottom).toFixed(2));

    expect(gap('run-a', 'run-b')).toBeCloseTo(2, 1);
    expect(gap('run-b', 'run-t')).toBeCloseTo(2, 1);
    expect(gap('run-p', 'run-q')).toBeCloseTo(4, 1);
  });

  // Notion's halo starts 4px before its content box, and its text sits 2px inside that box.
  test('a paragraph\'s text starts 6px inside its plate, as in Notion', async ({ page }) => {
    await mount(page, [ { id: 'p', type: 'paragraph', data: { text: 'Paragraph one here' } } ]);
    await page.locator('[data-blok-id="p"] [contenteditable="true"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="p"]')).toHaveAttribute('data-blok-selected', 'true');

    const [ plate ] = await readPlates(page);
    const textLeft = await page.locator('[data-blok-id="p"] [contenteditable="true"]').evaluate((editable) => {
      const range = document.createRange();

      range.selectNodeContents(editable);

      return range.getClientRects()[0].left;
    });

    expect(textLeft - plate.plate.left).toBeCloseTo(6, 0);
  });

  // Notion (alias and page, top level): block 40 tall, halo 36 tall, the 28px row 4px inside the halo.
  // Read from the row, not page x: the text column may move, the row's ring of 4 may not.
  test('a page row\'s plate is its row with 4px around it, for a page and a link to page', async ({ page }) => {
    const rows: OutputData['blocks'] = [
      { id: 'before', type: 'paragraph', data: { text: 'Before' } },
      { id: 'link', type: 'page-link', data: { pageId: 'linked' } },
      { id: 'mid', type: 'paragraph', data: { text: 'Between' } },
      { id: 'sub', type: 'page', data: { pageId: 'linked' } },
      { id: 'tog', type: 'toggle', data: { text: 'A toggle', isOpen: true }, content: [ 'tog-link' ] },
      { id: 'tog-link', type: 'page-link', data: { pageId: 'linked' }, parent: 'tog' },
      { id: 'call', type: 'callout', data: { text: 'A callout' }, content: [ 'call-link' ] },
      { id: 'call-link', type: 'page-link', data: { pageId: 'linked' }, parent: 'call' },
      { id: 'after', type: 'paragraph', data: { text: 'After' } },
    ];
    const ids = [ 'link', 'sub', 'tog-link', 'call-link' ];

    await mount(page, rows, { pageLink: true });
    await expect(page.locator('[data-blok-id="link"]')).toHaveAttribute('data-blok-component', 'page-link');

    const rings: string[] = [];

    // One at a time: a block inside a selected container shows no plate of its own.
    for (const id of ids) {
      const holder = page.locator(`[data-blok-id="${id}"]`);

      await page.evaluate((blockId) => window.blokInstance?.blocks.scrollToBlock?.(blockId, { select: true }), id);
      await expect(holder).toHaveAttribute('data-blok-selected', 'true');
      rings.push(`${id}: ${await holder.evaluate((el) => {
        const content = el.querySelector(':scope > [data-blok-element-content]');
        const row = content?.querySelector('a');

        if (!(content instanceof HTMLElement) || !(row instanceof HTMLElement)) {
          return 'no row';
        }
        const after = getComputedStyle(content, '::after');
        const c = content.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const px = (value: string): number => parseFloat(value) || 0;
        const sides = [ r.top - (c.top + px(after.top)), (c.bottom - px(after.bottom)) - r.bottom, (c.right - px(after.right)) - r.right, r.left - (c.left + px(after.left)) ];

        return `${el.getAttribute('data-blok-component')} row ${r.height.toFixed(1)} ring ${sides.map((side) => (Math.abs(side - 4) <= 0.5 ? '4' : side.toFixed(2))).join(' ')}`;
      })}`);
    }

    expect(rings).toEqual([
      'link: page-link row 28.0 ring 4 4 4 4',
      'sub: page row 28.0 ring 4 4 4 4',
      'tog-link: page-link row 28.0 ring 4 4 4 4',
      'call-link: page-link row 28.0 ring 4 4 4 4',
    ]);
  });

  // Notion: blocks 708 wide, text 2px in (704 of text), the halo 4px out (716), a picture 6px inside the halo.
  test('the column is 708 wide, its plate 716, with text and picture 6px inside, as in Notion', async ({ page }) => {
    await mount(page, [
      { id: 'p', type: 'paragraph', data: { text: 'Paragraph one here' } },
      LEAF_FIXTURES.find((leaf) => leaf.tool === 'image')?.blocks(null, 'im')[0] ?? { type: 'paragraph', data: {} },
    ], { width: WIDE_HOST });
    await selectAll(page);

    const plates = Object.fromEntries((await readPlates(page)).map((plate) => [ plate.id, plate.plate ]));
    const column = await page.locator('[data-blok-id="p"]').evaluate((holder) => holder.querySelector(':scope > [data-blok-element-content]')?.getBoundingClientRect().toJSON() as { width: number } | undefined);
    const textLeft = await page.locator('[data-blok-id="p"]').evaluate((holder) => {
      const range = document.createRange();

      range.selectNodeContents(holder.querySelector('[contenteditable="true"]') ?? holder);

      return range.getClientRects()[0].left;
    });
    const picture = await page.locator('[data-blok-id="im"]').evaluate((holder) => {
      const box = holder.querySelector('img')?.getBoundingClientRect();

      return box === undefined ? null : { x: box.left, width: box.width };
    });

    expect(column?.width).toBeCloseTo(708, 1);
    expect(plates.p.right - plates.p.left).toBeCloseTo(716, 1);
    expect(textLeft - plates.p.left).toBeCloseTo(6, 1);
    expect(picture?.width).toBeCloseTo(704, 1);
    // The picture's plate hugs it (USER 2026-12-15).
    expect((picture?.x ?? 0) - plates['im#0'].left).toBeCloseTo(6, 1);
    expect(plates['im#0'].right - (picture?.x ?? 0) - (picture?.width ?? 0)).toBeCloseTo(6, 1);
  });

  // Notion: a database's halos are 704 wide and start 6px before its text, which sits on the
  // text column like a paragraph's. Centred, as Notion's page is.
  test('a database\'s part plates start 6px before its text, on the paragraph\'s column, and are 704 wide', async ({ page }) => {
    const database = LEAF_FIXTURES.find((leaf) => leaf.tool === 'database')?.blocks(null, 'db') ?? [];

    await mount(page, [ { id: 'p', type: 'paragraph', data: { text: 'Paragraph one here' } }, ...database ], { width: WIDE_HOST, align: 'center' });
    await selectAll(page);

    const parts = (await readPlates(page)).filter((plate) => plate.id.startsWith('db#'));
    const textLeft = (id: string, text: string): Promise<number> => page.locator(`[data-blok-id="${id}"]`).evaluate((root, wanted) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.textContent?.includes(wanted) === true) {
          const range = document.createRange();

          range.selectNodeContents(node);

          return range.getClientRects()[0]?.left ?? Number.NaN;
        }
      }

      return Number.NaN;
    }, text);
    const paragraph = await textLeft('p', 'Paragraph one');
    const title = await textLeft('db', 'Tasks');
    // Notion's "+ New page" starts on the title's line, 6px inside the plate too.
    const addRow = await page.locator('[data-blok-id="db"] [data-blok-database-table-add-row]').boundingBox();

    expect(parts.length).toBeGreaterThan(1);
    expect(title).toBeCloseTo(paragraph, 1);
    expect(addRow?.x).toBeCloseTo(title, 0);
    for (const part of parts) {
      expect(part.plate.left).toBeCloseTo(paragraph - 6, 1);
      expect(part.plate.right - part.plate.left).toBeCloseTo(704, 1);
    }

    // Notion's database is 708 wide at block+0: its row lines end 2px past the plate, as they
    // start 2px before it, and the title row's "New" ends inside its plate.
    const plateRight = Math.max(...parts.map((part) => part.plate.right));
    const newButton = await page.getByTestId('database-toolbar-new-menu').boundingBox();
    const rowLine = await page.locator('[data-blok-id="db"] [data-blok-database-table-row]').first().boundingBox();

    expect((newButton?.x ?? 0) + (newButton?.width ?? 0)).toBeLessThanOrEqual(plateRight);
    expect((rowLine?.x ?? 0) + (rowLine?.width ?? 0)).toBeCloseTo(plateRight + 2, 1);
  });

  // USER 2026-12-15: a selected picture or player shows a plate over the picture, not the row:
  // the frame and its caption plus 6 on every side, with the frame's corner plus 6.
  test('an image, video or embed plate hugs its frame and caption, at any width', async ({ page }) => {
    const image = LEAF_FIXTURES.find((leaf) => leaf.tool === 'image')?.blocks(null, 'i')[0]?.data ?? {};
    const video = LEAF_FIXTURES.find((leaf) => leaf.tool === 'video')?.blocks(null, 'v')[0]?.data ?? {};
    const embed = LEAF_FIXTURES.find((leaf) => leaf.tool === 'embed')?.blocks(null, 'e')[0]?.data ?? {};
    const ids = [ 'im-sm', 'im-md', 'im-full', 'vd-half', 'vd-full', 'em-half', 'em-full' ];

    await mount(page, [
      { id: 'im-sm', type: 'image', data: { ...image, size: 'sm' } },
      { id: 'im-md', type: 'image', data: { ...image, size: 'md' } },
      { id: 'im-full', type: 'image', data: { ...image, size: 'full', caption: 'A caption under the picture' } },
      { id: 'vd-half', type: 'video', data: { ...video, width: 50 } },
      { id: 'vd-full', type: 'video', data: { ...video, width: 100 } },
      { id: 'em-half', type: 'embed', data: { ...embed, widthPercent: 50 } },
      { id: 'em-full', type: 'embed', data: embed },
    ], { width: WIDE_HOST });
    await selectAll(page);

    const plates = (await readPlates(page)).filter((plate) => ids.some((id) => plate.id.startsWith(`${id}#`)));
    const block = await page.locator('[data-blok-id="im-sm"]').boundingBox();
    const small = plates.find((plate) => plate.id.startsWith('im-sm#'));

    expect(plates.map((plate) => plate.id.split('#')[0])).toEqual(ids);
    expect(wrongBoxes(plates)).toEqual([]);
    expect(wrongCorners(plates)).toEqual([]);
    expect(plates.every((plate) => plate.corner.why.startsWith('hugged frame'))).toBe(true);
    // A small picture's plate is the picture's, not the row's.
    expect((small?.plate.right ?? 0) - (small?.plate.left ?? 0)).toBeLessThan((block?.width ?? 0) / 2);
  });

  // USER 2026-12-15: a bookmark and an audio player keep the flat 4 plate corner, as in Notion.
  test('a bookmark and an audio player keep a 4 corner over their rounded card', async ({ page }) => {
    const pick = (tool: string): OutputData['blocks'] => LEAF_FIXTURES.find((leaf) => leaf.tool === tool)?.blocks(null, tool) ?? [];

    await mount(page, [ ...pick('bookmark'), ...pick('audio') ], { width: WIDE_HOST });
    await selectAll(page);

    const plates = (await readPlates(page)).filter((plate) => [ 'bookmark', 'audio' ].includes(plate.id));

    expect(plates.map((plate) => [ plate.id, plate.radius[0] ])).toEqual([ [ 'bookmark', '4px' ], [ 'audio', '4px' ] ]);
    expect(wrongCorners(plates)).toEqual([]);
  });

  // Notion: the ⋮⋮ handle's right edge is 18px left of the text.
  test('the ⋮⋮ handle ends 18px left of the text, as in Notion', async ({ page }) => {
    await mount(page, [ { id: 'p', type: 'paragraph', data: { text: 'Paragraph one here' } } ], { width: WIDE_HOST });
    await page.locator('[data-blok-id="p"] [contenteditable="true"]').hover();

    const handle = page.locator('[data-blok-interface] [data-blok-testid="settings-toggler"]');

    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    const textLeft = await page.locator('[data-blok-id="p"] [contenteditable="true"]').evaluate((editable) => {
      const range = document.createRange();

      range.selectNodeContents(editable);

      return range.getClientRects()[0].left;
    });

    expect(textLeft - (box?.x ?? 0) - (box?.width ?? 0)).toBeCloseTo(18, 1);
  });

  test('a nested list item alone starts its plate at its own row, as in Notion', async ({ page }) => {
    await mount(page, [
      { id: 'a', type: 'list', data: { text: 'An item', style: 'unordered' }, content: [ 'b' ] },
      { id: 'b', type: 'list', data: { text: 'A nested item', style: 'unordered', depth: 1 }, parent: 'a' },
    ]);
    await page.locator('[data-blok-id="b"] [contenteditable="true"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="b"]')).toHaveAttribute('data-blok-selected', 'true');

    const plates = await readPlates(page);
    const row = await page.locator('[data-blok-id="b"] [role="listitem"]').boundingBox();

    expect(plates.map((plate) => plate.id)).toEqual([ 'b' ]);
    expect(row).not.toBeNull();
    expect(plates[0].plate.left).toBeCloseTo((row?.x ?? 0) - OVERHANG, 0);
    expect(wrongBoxes(plates)).toEqual([]);
  });

  test('Escape on a parent paints its flat children as one plate with it', async ({ page }) => {
    const blocks: OutputData['blocks'] = [
      { id: 'p', type: 'paragraph', data: { text: 'A parent line' }, content: [ 'c', 'l' ] },
      { id: 'c', type: 'paragraph', data: { text: 'A child line' }, parent: 'p', content: [ 'g' ] },
      { id: 'g', type: 'paragraph', data: { text: 'A grandchild line' }, parent: 'c' },
      { id: 'l', type: 'list', data: { text: 'A child item', style: 'unordered' }, parent: 'p' },
      { id: 'after', type: 'paragraph', data: { text: 'After the family' } },
    ];

    await mount(page, blocks);
    await page.locator('[data-blok-id="p"] [contenteditable]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="p"]')).toHaveAttribute('data-blok-selected', 'true');

    const plates = await readPlates(page);

    expect(plates.map((plate) => plate.id)).toEqual([ 'p', 'c', 'g', 'l' ]);
    expect(wrongBoxes(plates)).toEqual([]);
    expect(brokenJoins(plates)).toEqual([]);
  });

  // Notion (highlight-lab notion-live.md §1): a selected inline database draws a 704x36 halo on its title row
  // and a 704x107 one on its table, 4px apart, corner 4; its rows get none. Blok's parts are its own width.
  test('a selected database shows one plate on its title row and one on its view, as in Notion', async ({ page }) => {
    await mount(page, [
      { id: 'above', type: 'paragraph', data: { text: 'Tail paragraph.' } },
      { id: 'db', type: 'database', data: {
        title: '',
        schema: [ { id: 'db-name', name: 'Name', type: 'title', position: 'a0' } ],
        views: [ { id: 'db-v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] } ],
        activeViewId: 'db-v',
      }, content: [ 'db-r1' ] },
      { id: 'db-r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'db-name': 'Row 1' } } },
      { id: 'below', type: 'paragraph', data: { text: 'After' } },
    ]);
    // As in Notion's shot: the ⋮⋮ handle selects the block, Escape closes its menu.
    await page.locator('[data-blok-id="db"] [data-blok-database-title-row]').hover();
    await page.getByTestId('settings-toggler').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="db"]')).toHaveAttribute('data-blok-selected', 'true');

    const plates = await readPlates(page);

    expect(plates.map((plate) => plate.id)).toEqual([ 'db#0', 'db#1' ]);
    expect(wrongBoxes(plates)).toEqual([]);

    const [ title, body ] = plates.map((plate) => plate.plate);

    expect(title.bottom - title.top).toBeCloseTo(36, 0);
    expect(body.bottom - body.top).toBeCloseTo(107, 0);
    expect(body.top - title.bottom).toBeCloseTo(4, 1);
    expect(title.left).toBeCloseTo(body.left, 1);
    expect(title.right).toBeCloseTo(body.right, 1);
    expect(plates.map((plate) => plate.radius)).toEqual([ [ '4px', '4px', '4px', '4px' ], [ '4px', '4px', '4px', '4px' ] ]);
  });

  test('the plate fades in and out over 200ms, and not under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await mount(page, [ { id: 'one', type: 'paragraph', data: { text: 'One line' } }, { id: 'two', type: 'paragraph', data: { text: 'Two' } } ]);

    const one = page.locator('[data-blok-id="one"]');
    const animation = (): Promise<string> => one.evaluate((holder) => {
      const after = getComputedStyle(holder.querySelector(':scope > [data-blok-element-content]') ?? holder, '::after');

      return after.content === 'none' ? 'none' : `${after.animationName} ${after.animationDuration} ${after.animationTimingFunction}`;
    });

    await page.locator('[data-blok-id="one"] [contenteditable]').click();
    await page.keyboard.press('Escape');
    expect(await animation()).toBe('blok-plate-in 0.2s ease');

    await page.keyboard.press('Escape');
    await expect(one).not.toHaveAttribute('data-blok-selected', 'true');
    expect(await animation()).toBe('blok-plate-out 0.2s ease');
    await expect(one).not.toHaveAttribute('data-blok-plate-leaving');
    expect(await animation()).toBe('none');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('[data-blok-id="two"] [contenteditable]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="two"]')).toHaveAttribute('data-blok-selected', 'true');
    expect(await page.locator('[data-blok-id="two"]').evaluate((holder) => getComputedStyle(holder.querySelector(':scope > [data-blok-element-content]') ?? holder, '::after').animationName)).toBe('none');
    await page.keyboard.press('Escape');
    expect(await page.locator('[data-blok-id="two"]').evaluate((holder) => holder.hasAttribute('data-blok-plate-leaving'))).toBe(false);
  });

  test('the gutter handles hide while the lasso runs, as in Notion', async ({ page }) => {
    await mount(page, [
      { id: 'one', type: 'paragraph', data: { text: 'One line' } },
      { id: 'two', type: 'paragraph', data: { text: 'Two lines' } },
      { id: 'three', type: 'paragraph', data: { text: 'Three lines' } },
    ]);
    const toolbar = page.getByTestId('toolbar');
    const one = await page.locator('[data-blok-id="one"]').boundingBox();
    const three = await page.locator('[data-blok-id="three"]').boundingBox();

    if (one === null || three === null) {
      throw new Error('no block boxes');
    }
    await page.locator('[data-blok-id="one"] [contenteditable]').hover();
    await expect(toolbar).toBeVisible();

    await page.mouse.move(10, one.y + one.height / 2);
    await page.mouse.down();
    await page.mouse.move(three.x + 40, three.y + three.height / 2, { steps: 10 });
    await expect(page.locator('[data-blok-id="three"]')).toHaveAttribute('data-blok-selected', 'true');

    await expect(toolbar).toBeHidden();
    await page.mouse.up();
  });
});
