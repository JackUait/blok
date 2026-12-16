import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { gotoTestPage } from '../helpers/shared-page';

const MARK = (word: string): string => `<mark style="background-color: var(--blok-yellow-fill-soft-overlay);">${word}</mark>`;

/** A vivid fill, so a pixel tells fill from page, text and the toggle arrow. */
const VIVID = 'rgb(255, 0, 255)';

test.beforeAll(ensureBlokBundleBuilt);

type Kind = 'p' | 'h1' | 'tg' | 'th';

const blockOf = (kind: Kind, id: string, backgroundColor?: string): Record<string, unknown> => {
  const color = backgroundColor === undefined ? {} : { backgroundColor };

  switch (kind) {
    case 'p': return { id, type: 'paragraph', data: { text: 'A short line.', ...color } };
    case 'h1': return { id, type: 'header', data: { text: 'A short heading', level: 1, ...color } };
    case 'tg': return { id, type: 'toggle', data: { text: 'A short toggle', isOpen: false, ...color } };
    case 'th': return { id, type: 'header', data: { text: 'A toggle heading', level: 2, isToggleable: true, isOpen: false, ...color } };
  }
};

const RUN: Kind[] = ['p', 'h1', 'p', 'tg', 'p', 'th', 'p'];

const LIST_KINDS: Array<[string, 'unordered' | 'ordered' | 'checklist']> = [['bullet', 'unordered'], ['number', 'ordered'], ['todo', 'checklist']];

const listOf = (id: string, style: string, backgroundColor?: string): Record<string, unknown> => ({
  id,
  type: 'list',
  data: { text: 'A short item', style, ...(style === 'checklist' ? { checked: false } : {}), ...(backgroundColor === undefined ? {} : { backgroundColor }) },
});

const boot = async (page: Page, blocks: Array<Record<string, unknown>>): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async ({ list, vivid }) => {
    const style = document.createElement('style');

    // A block fill paints blockFillVar (src/shared/color-presets.ts), not the highlight preset.
    style.textContent = `[data-blok-interface] { --blok-blue-fill-soft: ${vivid} !important; }`;
    document.head.append(style);
    // Known corners, read the same way as the fills: the pixel reading of a corner runs a little short.
    for (const radius of [3, 4]) {
      const sample = document.createElement('div');

      sample.dataset.cornerSample = String(radius);
      sample.style.cssText = `position:absolute;left:${radius * 80}px;top:20px;width:60px;height:28px;border-radius:${radius}px;background:${vivid}`;
      document.body.append(sample);
    }
    const holder = document.createElement('div');

    holder.style.cssText = 'max-width:650px;margin:120px auto;padding:0 8px';
    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: list } });
    await window.blokInstance.isReady;
  }, { list: blocks, vivid: VIVID });
};

interface Line {
  /** The CSS line box of the first line. */
  top: number;
  bottom: number;
  /** The glyph box of the first line: moves only if the text moves. */
  glyphTop: number;
  glyphBottom: number;
  textLeft: number;
  /** The right edge of the box the text wraps in. */
  columnRight: number;
  /** The block's content box, the edges a paragraph's fill keeps. */
  blockLeft: number;
  blockRight: number;
  /** A list item's marker or checkbox box. */
  markerLeft: number;
}

/**
 * A block's first and only text line. Page coordinates, to match a full-page shot.
 * @param page - the page
 * @param id - block id, or a corner sample's radius
 */
const lineOf = (page: Page, id: string): Promise<Line> => page.evaluate((blockId) => {
  const sample = document.querySelector(`[data-corner-sample="${blockId}"]`);

  if (sample !== null) {
    const box = sample.getBoundingClientRect();
    const y = window.scrollY;

    return { top: box.top + 2 + y, bottom: box.bottom - 2 + y, glyphTop: 0, glyphBottom: 0, textLeft: box.left + 2, columnRight: box.right - 2, blockLeft: box.left, blockRight: box.right, markerLeft: Number.NaN };
  }
  const holder = document.querySelector(`[data-blok-element][data-blok-id="${blockId}"]`);
  const editable = holder?.querySelector('[contenteditable="true"]');
  const content = holder?.querySelector('[data-blok-element-content]');

  if (!(editable instanceof HTMLElement) || !(editable.firstChild instanceof Text) || content === null || content === undefined) {
    throw new Error(`no text in ${blockId}`);
  }
  const range = document.createRange();

  range.selectNodeContents(editable.firstChild);
  const glyphs = range.getClientRects()[0];
  const style = getComputedStyle(editable);
  const box = editable.getBoundingClientRect();
  const block = content.getBoundingClientRect();
  const marker = holder?.querySelector('[data-list-marker], [role="listitem"] > input[type="checkbox"]');
  // One line, so the content box is the line box. Glyph-box centring would assume equal ascent and descent.
  const top = box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
  const y = window.scrollY;

  return {
    top: top + y,
    bottom: top + parseFloat(style.lineHeight) + y,
    glyphTop: glyphs.top + y,
    glyphBottom: glyphs.bottom + y,
    textLeft: glyphs.left,
    columnRight: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
    blockLeft: block.left,
    blockRight: block.right,
    markerLeft: marker?.getBoundingClientRect().left ?? Number.NaN,
  };
}, id);

interface Fill {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Corner radius read from the area the curve cuts off the top-left and bottom-right corners. */
  topLeftRadius: number;
  bottomRightRadius: number;
}

/**
 * Where the fill around a line is painted, read from the pixels, to a fraction of a pixel:
 * an edge pixel's share of fill colour is how much of it the fill covers.
 * Scans start inside the fill and walk out, so text and the toggle arrow never count.
 * Corner radii are this reading's estimate; compare them with the corner samples.
 * @param page - the page
 * @param line - the block's first line
 */
const fillAround = async (page: Page, line: Line): Promise<Fill> => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const image = (await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' })).toString('base64');

  return page.evaluate(async ({ shot, l }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');

    if (context === null) {
      throw new Error('no canvas');
    }
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    // Magenta over white or gray: red minus green is the fill's share. Gray text and arrows read 0.
    const cover = (x: number, y: number): number => {
      const at = (y * bitmap.width + x) * 4;

      return Math.max(0, Math.min(1, (data[at] - data[at + 1]) / 255));
    };
    const walk = (fromX: number, fromY: number, dx: number, dy: number): number => {
      let x = fromX;
      let y = fromY;

      while (cover(x + dx, y + dy) > 0.02) {
        x += dx;
        y += dy;
      }

      return dx !== 0 ? x : y;
    };
    const midY = Math.floor((l.top + l.bottom) / 2);
    // Just under the line's top: above the toggle arrow's drawing and the letters.
    const rowY = Math.floor(l.top) + 1;
    const scanX = Math.floor(l.blockRight - 20);
    const topPx = walk(scanX, midY, 0, -1);
    const bottomPx = walk(scanX, midY, 0, 1);
    const leftPx = walk(Math.floor(Number.isNaN(l.markerLeft) ? l.blockLeft : l.markerLeft) + 1, rowY, -1, 0);
    const rightPx = walk(scanX, rowY, 1, 0);
    const top = topPx + 1 - cover(scanX, topPx);
    const bottom = bottomPx + cover(scanX, bottomPx);
    const left = leftPx + 1 - cover(leftPx, rowY);
    const right = rightPx + cover(rightPx, rowY);
    // A rounded corner cuts r² (1 − π/4) off the square corner.
    const cut = (x0: number, y0: number, xEdge: number, yEdge: number, sx: number, sy: number): number => {
      const size = 7;
      let painted = 0;

      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
          painted += cover(x0 + sx * i, y0 + sy * j);
        }
      }
      const spanX = sx > 0 ? x0 + size - xEdge : xEdge - (x0 - size + 1);
      const spanY = sy > 0 ? y0 + size - yEdge : yEdge - (y0 - size + 1);

      return Math.sqrt(Math.max(0, spanX * spanY - painted) / (1 - Math.PI / 4));
    };

    return {
      top,
      bottom,
      left,
      right,
      topLeftRadius: cut(Math.floor(left), Math.floor(top), left, top, 1, 1),
      bottomRightRadius: cut(Math.ceil(right) - 1, Math.ceil(bottom) - 1, right, bottom, -1, -1),
    };
  }, { shot: image, l: line });
};

/** Chrome snaps a box's painted edges to whole pixels, so a fill edge can sit up to half a pixel off its layout edge. */
const expectNear = (actual: number, expected: number, label: string, tolerance = 0.55): void => {
  expect(Math.abs(actual - expected), `${label}: ${actual.toFixed(2)}, want ${expected}`).toBeLessThan(tolerance);
};

test.describe('block background fill', () => {
  test('hugs the text line: 2px past it above and below, the paragraph\'s edges across, 3px corners', async ({ page }) => {
    await boot(page, RUN.map((kind, index) => blockOf(kind, `f${index}`, 'blue')));
    const three = await fillAround(page, await lineOf(page, '3'));
    const four = await fillAround(page, await lineOf(page, '4'));
    const isThree = (radius: number): boolean => Math.abs(radius - three.topLeftRadius) < Math.abs(radius - four.topLeftRadius);

    for (const [index, kind] of RUN.entries()) {
      const id = `f${index}`;
      const line = await lineOf(page, id);
      const fill = await fillAround(page, line);
      const label = `${kind} ${id}`;

      expectNear(line.top - fill.top, 2, `${label} above`);
      expectNear(fill.bottom - line.bottom, 2, `${label} below`);
      // Notion's bullet fill covers the marker and starts where a paragraph's does: the toggle arrows here too.
      expectNear(fill.left, line.blockLeft, `${label} left`);
      expectNear(fill.right, line.blockRight, `${label} right`);
      if (kind === 'p') {
        expectNear(line.textLeft - fill.left, 2, `${label} past the text start`);
        expectNear(fill.right - line.columnRight, 2, `${label} past the text column`);
      }
      expect(isThree(fill.topLeftRadius), `${label} top-left corner reads ${fill.topLeftRadius.toFixed(2)}; 3px reads ${three.topLeftRadius.toFixed(2)}, 4px ${four.topLeftRadius.toFixed(2)}`).toBe(true);
      expect(isThree(fill.bottomRightRadius), `${label} bottom-right corner reads ${fill.bottomRightRadius.toFixed(2)}`).toBe(true);
    }
  });

  test('never moves a line: line-to-line gaps match an unfilled run, and neighbours stay separate plates', async ({ page }) => {
    await boot(page, [
      ...RUN.map((kind, index) => blockOf(kind, `u${index}`)),
      { id: 'sep', type: 'paragraph', data: { text: 'Between the runs.' } },
      ...RUN.map((kind, index) => blockOf(kind, `f${index}`, 'blue')),
      { id: 'pa', type: 'paragraph', data: { text: 'Two filled', backgroundColor: 'blue' } },
      { id: 'pb', type: 'paragraph', data: { text: 'paragraphs in a row', backgroundColor: 'blue' } },
    ]);

    for (let index = 1; index < RUN.length; index++) {
      const plainGap = (await lineOf(page, `u${index}`)).glyphTop - (await lineOf(page, `u${index - 1}`)).glyphBottom;
      const filledGap = (await lineOf(page, `f${index}`)).glyphTop - (await lineOf(page, `f${index - 1}`)).glyphBottom;

      expect(filledGap, `${RUN[index - 1]}>${RUN[index]}`).toBeCloseTo(plainGap, 2);
    }
    for (let index = 0; index < RUN.length; index++) {
      const plain = await lineOf(page, `u${index}`);
      const filled = await lineOf(page, `f${index}`);

      expect(filled.textLeft, `${RUN[index]} text start`).toBeCloseTo(plain.textLeft, 2);
    }

    const upper = await fillAround(page, await lineOf(page, 'pa'));
    const lower = await fillAround(page, await lineOf(page, 'pb'));

    expect(lower.top - upper.bottom).toBeGreaterThan(8);
  });

  test('the block toolbar sits on a filled line where it sits on a plain one', async ({ page }) => {
    await boot(page, [
      blockOf('p', 'plain'),
      blockOf('p', 'filled', 'blue'),
      blockOf('h1', 'plain-h1'),
      blockOf('h1', 'filled-h1', 'blue'),
      listOf('plain-li', 'unordered'),
      listOf('filled-li', 'unordered', 'blue'),
      listOf('plain-todo', 'checklist'),
      listOf('filled-todo', 'checklist', 'blue'),
    ]);
    const plusOffset = async (id: string): Promise<number> => {
      await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).hover();
      const plus = page.locator('[data-blok-testid="plus-button"]');
      const read = async (): Promise<number> => {
        const line = await lineOf(page, id);
        const box = await plus.boundingBox();
        const scrollY = await page.evaluate(() => window.scrollY);

        return (box?.y ?? Number.NaN) + scrollY - line.top;
      };

      await expect(plus).toBeVisible();
      // The toolbar has moved to this block once it sits within a line of it.
      await expect.poll(async () => Math.abs(await read()) < 24).toBe(true);

      return read();
    };

    expectNear(await plusOffset('filled'), await plusOffset('plain'), 'paragraph', 0.6);
    expectNear(await plusOffset('filled-h1'), await plusOffset('plain-h1'), 'heading 1', 0.6);
    expectNear(await plusOffset('filled-li'), await plusOffset('plain-li'), 'bullet', 0.6);
    expectNear(await plusOffset('filled-todo'), await plusOffset('plain-todo'), 'to-do', 0.6);
  });

  test('a list item\'s fill covers its marker: 2px left of the marker, the paragraph\'s right edge, 2px above and below the line, 3px corners', async ({ page }) => {
    await boot(page, [
      { id: 'plain', type: 'paragraph', data: { text: 'A plain line.' } },
      ...LIST_KINDS.map(([id, style]) => listOf(id, style, 'blue')),
      { id: 'parent', type: 'list', data: { text: 'A parent item', style: 'unordered' }, content: ['child'] },
      { id: 'child', type: 'list', data: { text: 'A nested item', style: 'unordered', backgroundColor: 'blue' }, parent: 'parent' },
    ]);
    const three = await fillAround(page, await lineOf(page, '3'));
    const four = await fillAround(page, await lineOf(page, '4'));
    const isThree = (radius: number): boolean => Math.abs(radius - three.topLeftRadius) < Math.abs(radius - four.topLeftRadius);
    const pageTextEdge = (await lineOf(page, 'plain')).textLeft;
    // The to-do box sits 4px in from the text edge, as Notion's (e20a89d5fc, USER 2026-12-15).
    const markerInset = (id: string): number => (id === 'todo' ? 4 : 0);

    for (const id of [...LIST_KINDS.map(([kind]) => kind), 'child']) {
      const line = await lineOf(page, id);
      const fill = await fillAround(page, line);

      expectNear(fill.left, line.markerLeft - markerInset(id) - 2, `${id} left of the marker`);
      // The paragraph's right edge, as Notion's. Blok's list text column runs to that edge, 2px past Notion's.
      expectNear(fill.right, line.blockRight, `${id} right`);
      expectNear(line.top - fill.top, 2, `${id} above`);
      expectNear(fill.bottom - line.bottom, 2, `${id} below`);
      expectNear(fill.bottom - fill.top, 28, `${id} height`);
      // The checkbox sits inside the top-left reading square, so that corner is read from the style below.
      const topLeft = id === 'todo' ? three.topLeftRadius : fill.topLeftRadius;

      expect(isThree(topLeft), `${id} top-left corner reads ${topLeft.toFixed(2)}; 3px reads ${three.topLeftRadius.toFixed(2)}`).toBe(true);
      expect(isThree(fill.bottomRightRadius), `${id} bottom-right corner reads ${fill.bottomRightRadius.toFixed(2)}`).toBe(true);
    }
    await expect(page.locator('[data-blok-id="todo"] [role="listitem"]')).toHaveCSS('border-top-left-radius', '3px');
    for (const [id] of LIST_KINDS) {
      // A top-level marker starts on the page's text edge, so the fill starts 2px left of that edge.
      expectNear((await lineOf(page, id)).markerLeft, pageTextEdge + markerInset(id), `${id} marker on the text edge`);
    }
    const parent = await lineOf(page, 'parent');
    const child = await lineOf(page, 'child');

    expect(child.markerLeft - parent.markerLeft, 'the nested fill moves in with its level').toBeGreaterThan(20);
  });

  test('a filled list item moves nothing: row gaps match an unfilled run and two filled items are two plates', async ({ page }) => {
    await boot(page, [
      ...LIST_KINDS.map(([id, style]) => listOf(`u-${id}`, style)),
      { id: 'sep', type: 'paragraph', data: { text: 'Between the runs.' } },
      ...LIST_KINDS.map(([id, style]) => listOf(id, style, 'blue')),
    ]);

    for (const [id] of LIST_KINDS) {
      const plain = await lineOf(page, `u-${id}`);
      const filled = await lineOf(page, id);

      expect(filled.textLeft, `${id} text start`).toBeCloseTo(plain.textLeft, 2);
      expect(filled.columnRight, `${id} text column`).toBeCloseTo(plain.columnRight, 2);
    }
    for (let index = 1; index < LIST_KINDS.length; index++) {
      const [above] = LIST_KINDS[index - 1];
      const [id] = LIST_KINDS[index];
      const filled = await lineOf(page, id);
      const plainGap = (await lineOf(page, `u-${id}`)).top - (await lineOf(page, `u-${above}`)).bottom;
      const filledGap = filled.top - (await lineOf(page, above)).bottom;

      expect(filledGap, `${above}>${id} filled rows`).toBeCloseTo(plainGap, 2);

      const upper = await fillAround(page, await lineOf(page, above));
      const lower = await fillAround(page, filled);

      // Each fill reaches 2px past its line, so the plates keep the line gap less 4.
      expectNear(lower.top - upper.bottom, plainGap - 4, `${above}>${id} plates apart`);
      expect(lower.top - upper.bottom, `${above}>${id} two plates`).toBeGreaterThan(1);
    }
  });

  test('a marked word is filled 1px past its letters, rounded, and moves nothing', async ({ page }) => {
    await boot(page, [
      { id: 'words', type: 'paragraph', data: { text: `Some ${MARK('single')} ${MARK('words')} here.` } },
      { id: 'bare', type: 'paragraph', data: { text: 'Some single words here.' } },
    ]);
    const marked = page.locator('[data-blok-id="words"] mark');
    const geometry = await page.evaluate(() => {
      const lastWordLeft = (id: string): number => {
        const tool = document.querySelector(`[data-blok-id="${id}"] [data-blok-tool]`);
        const node = tool?.lastChild;

        if (!(node instanceof Text)) {
          throw new Error('no trailing text');
        }
        const range = document.createRange();

        range.setStart(node, node.length - 5);
        range.setEnd(node, node.length);

        return range.getBoundingClientRect().left;
      };
      const mark = document.querySelector('[data-blok-id="words"] mark');

      if (mark === null) {
        throw new Error('no mark');
      }
      const range = document.createRange();

      range.selectNodeContents(mark);

      return {
        shift: lastWordLeft('words') - lastWordLeft('bare'),
        reach: range.getBoundingClientRect().left - mark.getBoundingClientRect().left,
      };
    });

    expect(geometry.shift).toBeCloseTo(0, 1);
    expect(geometry.reach).toBeCloseTo(1, 1);
    await expect(marked.first()).toHaveCSS('border-top-left-radius', '4px');
    await expect(marked.first()).toHaveCSS('padding-top', '1px');
    await expect(marked.first()).toHaveCSS('box-decoration-break', 'clone');
  });
});

