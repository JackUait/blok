/**
 * Block gap law (CLAUDE.md "Block gap rules"): the space between every two blocks matches Notion,
 * on the page and inside a toggle, a toggle heading, a callout and a column.
 * One sequence holds every ordered pair of the 19 measured kinds once (361 pairs).
 * The oracle is Notion's own gaps, measured to 1/1000px (fixtures/block-gaps/notion-gaps.json).
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';

import { buildGapDocument, CONTAINER_ID, GAP_IMAGE } from '../../fixtures/block-gaps/blocks';
import type { GapContext, GapKind } from '../../fixtures/block-gaps/blocks';
import { measureGaps, measureNeighbours } from '../../fixtures/block-gaps/measure';
import NOTION from '../../fixtures/block-gaps/notion-gaps.json';
import SEQUENCE from '../../fixtures/block-gaps/sequence.json';
import { BLOCK_SPACES } from '../../fixtures/block-gaps/spaces';
import { LEAF_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/** Chrome lays out on a 1/64px grid, so a gap can land up to one step away from Notion's. */
const TOLERANCE = 0.02;

const CONTEXTS: GapContext[] = ['top', 'toggle', 'th', 'callout', 'column'];

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async (data) => {
    const host = document.createElement('div');

    host.id = 'blok';
    document.body.appendChild(host);
    const blok = new window.Blok({ holder: 'blok', data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await openFixtureToggles(page, { blocks });
  // A lazy image far down the page may never load, so a missing load is not waited for.
  await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0), undefined, { timeout: 5000 }).catch(() => undefined);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  });
};

test.use({ viewport: { width: 1400, height: 1000 } });

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

for (const context of CONTEXTS) {
  test(`every pair of blocks keeps Notion's gap: ${context}`, async ({ page }) => {
    // 362 blocks, tables and columns among them, take a while to mount.
    test.setTimeout(90_000);
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    const { blocks, parentId } = buildGapDocument(SEQUENCE as GapKind[], context);

    await mount(page, blocks);
    const gaps = await measureGaps(page, parentId, CONTAINER_ID);
    const expected = NOTION.contexts[context] as Record<string, number>;
    const wrong = Object.entries(expected)
      .filter(([pair, gap]) => gaps[pair] === undefined || Math.abs(gaps[pair] - gap) > TOLERANCE)
      .map(([pair, gap]) => `${pair}: ${gaps[pair]} (Notion ${gap})`);

    expect(wrong).toEqual([]);
    expect(Object.keys(gaps)).toHaveLength(361);
  });
}

/** Tools in the pair matrix above: their fixtures here carry captions and children the matrix leaves out. */
const MATRIX_TOOLS = new Set(['paragraph', 'header', 'list', 'toggle', 'quote', 'callout', 'code', 'divider', 'table', 'image', 'bookmark', 'table_of_contents', 'page', 'column_list']);

/** The spacer fixture's height, which is its whole space. */
const SPACER_HEIGHT = 40;

/**
 * The paragraph's spaces, to its line box. The stated spaces run to its glyph box, which
 * Notion's font draws 19px tall in a 24px line: 2.5px of the line on each side.
 */
const PARAGRAPH_LEADING = 2.5;
const PARAGRAPH = { above: BLOCK_SPACES.paragraph.above - PARAGRAPH_LEADING, below: BLOCK_SPACES.paragraph.below - PARAGRAPH_LEADING };

test('every built-in block keeps its stated spaces between two paragraphs', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('https://codepen.io/**', (route) => route.abort());
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  // Each tool sits alone between an "above" and a "below" paragraph. Blocks a fixture places
  // at the root besides its own (the outline's heading) go after the last paragraph.
  const leaves = LEAF_FIXTURES.filter((leaf) => BLOCK_SPACES[leaf.tool] !== undefined && !MATRIX_TOOLS.has(leaf.tool));
  const blocks: OutputData['blocks'] = [];
  const trailing: OutputData['blocks'] = [];

  for (const leaf of leaves) {
    const own = leaf.blocks(null, `x${leaf.tool}`);

    blocks.push({ id: `pa${leaf.tool}`, type: 'paragraph', data: { text: 'Above' } });
    blocks.push(...own.filter((block) => block.id === `x${leaf.tool}` || block.parent !== undefined));
    blocks.push({ id: `pb${leaf.tool}`, type: 'paragraph', data: { text: 'Below' } });
    trailing.push(...own.filter((block) => block.id !== `x${leaf.tool}` && block.parent === undefined));
  }
  await mount(page, [...blocks, ...trailing]);
  const gaps = await measureNeighbours(page);
  const wrong = leaves.flatMap((leaf) => {
    const spaces = BLOCK_SPACES[leaf.tool];

    if (leaf.tool === 'spacer') {
      const across = gaps[`pa${leaf.tool}>pb${leaf.tool}`];
      const rule = PARAGRAPH.below + SPACER_HEIGHT + PARAGRAPH.above;

      return across !== undefined && Math.abs(across - rule) <= TOLERANCE ? [] : [`paragraph > spacer > paragraph: ${across} (rules ${rule})`];
    }
    const above = gaps[`pa${leaf.tool}>x${leaf.tool}`];
    const below = gaps[`x${leaf.tool}>pb${leaf.tool}`];
    const out: string[] = [];

    if (above === undefined || Math.abs(above - (PARAGRAPH.below + spaces.above)) > TOLERANCE) {
      out.push(`paragraph > ${leaf.tool}: ${above} (rules ${PARAGRAPH.below + spaces.above})`);
    }
    if (below === undefined || Math.abs(below - (spaces.below + PARAGRAPH.above)) > TOLERANCE) {
      out.push(`${leaf.tool} > paragraph: ${below} (rules ${spaces.below + PARAGRAPH.above})`);
    }

    return out;
  });

  expect(wrong).toEqual([]);
});

test('an image with a caption keeps Notion\'s spaces around the caption', async ({ page }) => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, [
    { id: 'pa', type: 'paragraph', data: { text: 'Above' } },
    { id: 'im', type: 'image', data: { url: GAP_IMAGE, caption: 'A caption under the image' } },
    { id: 'pb', type: 'paragraph', data: { text: 'Below' } },
  ]);
  const gaps = await measureNeighbours(page);
  const caption = await page.evaluate(() => {
    const holder = document.querySelector('[data-blok-id="im"]');
    const picture = holder?.querySelector('img')?.getBoundingClientRect();
    const text = holder?.querySelector('.blok-image-caption');
    const range = document.createRange();

    if (picture === undefined || text === null || text === undefined) {
      return null;
    }
    range.selectNodeContents(text);
    const line = range.getClientRects()[0];

    const lineHeight = parseFloat(getComputedStyle(text).lineHeight);

    return { top: line.top - (lineHeight - line.height) / 2 - picture.bottom, left: line.left - picture.left };
  });

  // Notion, 2026-12-12: the caption's 19.6px line starts 5.95px under the picture, its text 2px in
  // from the picture's edge; 14.044px from the caption's line to the next block's own space.
  // No whole-pixel slot under a caption.
  expect(caption?.top).toBeCloseTo(5.95, 1);
  expect(caption?.left).toBeCloseTo(2, 1);
  expect(gaps['pa>im']).toBeCloseTo(PARAGRAPH.below + BLOCK_SPACES.image.above, 1);
  expect(gaps['im>pb']).toBeCloseTo(14.044 + PARAGRAPH.above, 1);
});
