/**
 * Block gap law (CLAUDE.md "Block gap rules"): the space between every two blocks matches Notion,
 * on the page and inside a toggle, a toggle heading, a callout, a quote and a column.
 * One sequence holds every ordered pair of the 19 measured kinds once (361 pairs).
 * The oracle is Notion's own gaps, measured to 1/1000px (fixtures/block-gaps/notion-gaps.json).
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';

import { buildGapDocument, CONTAINER_ID, GAP_IMAGE, kindBlocks } from '../../fixtures/block-gaps/blocks';
import type { GapContext, GapKind } from '../../fixtures/block-gaps/blocks';
import { measureGaps, measureLineToBlock, measureNeighbours, measureOwnGaps } from '../../fixtures/block-gaps/measure';
import NOTION from '../../fixtures/block-gaps/notion-gaps.json';
import SEQUENCE from '../../fixtures/block-gaps/sequence.json';
import { BLOCK_SPACES } from '../../fixtures/block-gaps/spaces';
import { CONTAINER_FIXTURES, isImpossiblePair, LEAF_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import type { MarkBlock } from '../../../../src/shared/neighbor-marks';
import { levelsOf, neighborMarks, placeMark, rowsOfList } from '../../../../src/shared/neighbor-marks';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/** Chrome lays out on a 1/64px grid; Linux FreeType half-leading differs from macOS CoreText by up to 1px on H1/H3/captions. */
const TOLERANCE = process.platform === 'linux' ? 1.05 : 0.02;

const CONTEXTS: GapContext[] = ['top', 'toggle', 'th', 'callout', 'quote', 'column'];

/**
 * Notion's full matrix inside a quote was never built; its sampled pairs matched the page's.
 * So a quote takes the callout's nested numbers (nested blocks are not rounded like top-level
 * ones). A contents block lists no heading inside a quote, as inside a toggle (headings.ts), so
 * its pairs take the toggle's numbers for an empty outline.
 */
const oracle = (context: GapContext): Record<string, number> => {
  if (context !== 'quote') {
    return NOTION.contexts[context];
  }
  const { callout, toggle } = NOTION.contexts as Record<string, Record<string, number>>;

  return Object.fromEntries(Object.entries(callout).map(([pair, gap]) => [pair, pair.split('>').includes('TOC') ? toggle[pair] : gap]));
};

/** What each built-in container does with its children. A block that is not here draws them after itself, in its own list. */
const CHILD_SLOTS: Record<string, MarkBlock['children']> = {
  toggle: 'body', callout: 'body', quote: 'slot', column_list: 'slot', column: 'slot', tabs: 'slot', tab: 'slot', table: 'cells', database: 'cells', 'database-row': 'cells',
};
const LAYOUTS = new Set(['column_list', 'column', 'tab']);

/** The marks worked out from the saved blocks alone must be the ones on the page, and a place mark the real position. */
const expectMarksFromData = async (page: Page): Promise<void> => {
  const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []);
  const blocks = saved.map((block): MarkBlock => ({
    id: block.id ?? '',
    tool: block.type,
    parent: block.parent ?? null,
    children: block.data.isToggleable === true ? 'body' : CHILD_SLOTS[block.type] ?? 'none',
    isLayout: LAYOUTS.has(block.type),
  }));
  const owners = [null, ...blocks.filter(({ children }) => children === 'body' || children === 'slot').map(({ id }) => id)];
  const fromData = Object.fromEntries(owners.flatMap((owner) => {
    const rows = rowsOfList(blocks, owner);
    const tool = blocks.find(({ id }) => id === owner)?.tool ?? null;

    return neighborMarks(rows, levelsOf(rows).levels, tool, [0, rows.length]).map((marks, index) => [
      rows[index].id,
      {
        ...marks,
        // The bar between two columns is an element of their list too, so no column is the second one.
        'data-blok-place': owner === null ? null : placeMark(index === 0, index === 1 && tool !== 'column_list', index === rows.length - 1),
        'data-blok-depth': String(rows[index].depth),
      },
    ]);
  }));
  const onPage = await page.evaluate(({ ids, names }) => Object.fromEntries(ids.map((id) => {
    const holder = document.querySelector(`[data-blok-element][data-blok-id="${id}"]`);

    // No depth attribute means 0.
    return [id, Object.fromEntries(names.map((name) => [name, holder?.getAttribute(name) ?? (name === 'data-blok-depth' ? '0' : null)]))];
  })), { ids: Object.keys(fromData), names: Object.keys(Object.values(fromData)[0] ?? {}) });
  const misplaced = await page.evaluate(() => [...document.querySelectorAll('[data-blok-nested-blocks]:not([data-blok-table-cell-blocks]):not([data-blok-database-row-pool]) > [data-blok-element]')]
    .filter((el) => ([['first', ':first-child'], ['second', ':nth-child(2)'], ['last', ':last-child']] as const)
      .some(([word, position]) => el.matches(`[data-blok-place~="${word}"]`) !== el.matches(position)))
    .map((el) => el.getAttribute('data-blok-id')));

  expect(onPage).toEqual(fromData);
  expect(misplaced).toEqual([]);
};

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async (data) => {
    const host = document.createElement('div');

    host.id = 'blok';
    document.body.appendChild(host);
    // A flat document is saved in the old format otherwise, where a toggle has another name.
    // test.html leaves page-link out of the default tools. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { PageLink } = (await import(toolsUrl)) as { PageLink: unknown };
    const blok = new window.Blok({ holder: 'blok', data: { blocks: data }, dataModel: 'hierarchical', tools: { 'page-link': { class: PageLink } } });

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
  await expectMarksFromData(page);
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
    const expected = oracle(context);
    const wrong = Object.entries(expected)
      .filter(([pair, gap]) => gaps[pair] === undefined || Math.abs(gaps[pair] - gap) > TOLERANCE)
      .map(([pair, gap]) => `${pair}: ${gaps[pair]} (Notion ${gap})`);

    expect(wrong).toEqual([]);
    expect(Object.keys(gaps)).toHaveLength(361);
  });
}

/** Tools in the pair matrix above: their fixtures here carry captions and children the matrix leaves out. */
const MATRIX_TOOLS = new Set(['paragraph', 'header', 'list', 'toggle', 'quote', 'callout', 'code', 'divider', 'table', 'image', 'bookmark', 'table_of_contents', 'page-link', 'column_list']);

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
    // A caption adds its own room; the caption tests below measure it.
    const own = leaf.blocks(null, `x${leaf.tool}`).map((block) => (block.id === `x${leaf.tool}` && 'caption' in block.data ? { ...block, data: { ...block.data, caption: '' } } : block));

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
  expect(Math.abs((caption?.top ?? Number.NaN) - 5.95)).toBeLessThanOrEqual(Math.max(TOLERANCE, 0.05));
  expect(caption?.left).toBeCloseTo(2, 1);
  expect(Math.abs(gaps['pa>im'] - (PARAGRAPH.below + BLOCK_SPACES.image.above))).toBeLessThanOrEqual(Math.max(TOLERANCE, 0.05));
  expect(Math.abs(gaps['im>pb'] - (14.044 + PARAGRAPH.above))).toBeLessThanOrEqual(Math.max(TOLERANCE, 0.05));
});

/**
 * Notion, 2026-12-14: a media caption's line starts 5.95px under the frame or card. From the
 * caption's line to the next paragraph's line: `next` (the paragraph's own space included).
 */
const MEDIA_CAPTIONS = [
  { tool: 'video', media: '[data-role="video-media"]', caption: '[data-role="video-caption"]', next: 22.255 },
  { tool: 'audio', media: '[data-role="audio-figure"]', caption: '[data-role="audio-caption"]', next: 22.45 },
  { tool: 'embed', media: '[data-role="embed-aspect"]', caption: '[data-role="embed-caption"]', next: 22.45 },
  { tool: 'file', media: '[data-role="file-card"]', caption: '[data-role="file-caption"]', next: 14.45 },
] as const;

const mediaCaptionBlocks = (withCaption: boolean): OutputData['blocks'] => MEDIA_CAPTIONS.flatMap(({ tool }) => {
  const leaf = LEAF_FIXTURES.find((fixture) => fixture.tool === tool);
  const own = leaf?.blocks(null, `m${tool}`).find((block) => block.id === `m${tool}`);

  if (own === undefined) {
    throw new Error(`no fixture for ${tool}`);
  }
  const caption = withCaption ? { caption: `A caption under the ${tool}`, captionVisible: true } : { caption: '' };

  return [
    { id: `pa${tool}`, type: 'paragraph', data: { text: 'Above' } },
    { ...own, data: { ...own.data, ...caption } },
    { id: `pb${tool}`, type: 'paragraph', data: { text: 'Below' } },
  ];
});

const measureMediaCaptions = (page: Page): Promise<Record<string, { top: number; next: number } | null>> => page.evaluate((specs) => {
  const lineBox = (element: Element): { top: number; bottom: number } | null => {
    const range = document.createRange();

    range.selectNodeContents(element);
    const lines = range.getClientRects();

    if (lines.length === 0) {
      return null;
    }
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
    const first = lines[0];
    const last = lines[lines.length - 1];

    return { top: first.top - (lineHeight - first.height) / 2, bottom: last.bottom + (lineHeight - last.height) / 2 };
  };

  return Object.fromEntries(specs.map(({ tool, media, caption }) => {
    const holder = document.querySelector(`[data-blok-id="m${tool}"]`);
    const frame = holder?.querySelector(media)?.getBoundingClientRect();
    const text = holder?.querySelector(caption);
    const next = document.querySelector(`[data-blok-id="pb${tool}"] [contenteditable]`);
    const own = text ? lineBox(text) : null;
    const below = next ? lineBox(next) : null;

    if (frame === undefined || own === null || below === null) {
      return [tool, null];
    }

    return [tool, { top: own.top - frame.bottom, next: below.top - own.bottom }];
  }));
}, MEDIA_CAPTIONS.map(({ tool, media, caption }) => ({ tool, media, caption })));

test('a video, audio, embed or file caption keeps Notion\'s spaces around it', async ({ page }) => {
  await page.route('https://codepen.io/**', (route) => route.abort());
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, mediaCaptionBlocks(true));
  const measured = await measureMediaCaptions(page);
  const wrong = MEDIA_CAPTIONS.flatMap(({ tool, next }) => {
    const got = measured[tool];

    if (got === null || got === undefined || !Number.isFinite(got.top) || !Number.isFinite(got.next)) {
      return [`${tool}: no caption line (${JSON.stringify(got)})`];
    }

    return [
      ...(Math.abs(got.top - 5.95) > TOLERANCE ? [`${tool} caption under the media: ${got.top} (Notion 5.95)`] : []),
      ...(Math.abs(got.next - next) > TOLERANCE ? [`${tool} caption to the next line: ${got.next} (Notion ${next})`] : []),
    ];
  });

  expect(wrong).toEqual([]);
});

test('an empty video, audio, embed or file caption takes no room', async ({ page }) => {
  await page.route('https://codepen.io/**', (route) => route.abort());
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, mediaCaptionBlocks(false));
  const gaps = await measureNeighbours(page);
  const wrong = MEDIA_CAPTIONS.flatMap(({ tool }) => {
    const below = gaps[`m${tool}>pb${tool}`];
    const rule = BLOCK_SPACES[tool].below + PARAGRAPH.above;

    return below !== undefined && Math.abs(below - rule) <= TOLERANCE ? [] : [`${tool} > paragraph: ${below} (rules ${rule})`];
  });

  expect(wrong).toEqual([]);
});

/**
 * Nesting (CLAUDE.md "Block gap rules", rule 5). Measured in Notion 2026-12-13 by nesting each kind
 * under a paragraph, a list item, a toggle, a toggle heading, a quote and a callout, one to three levels deep.
 */
type NestNode = { id: string; kind: GapKind; kids?: NestNode[] };

const NESTED_CLOSER = 6;
const LIST_CLOSE_UP = 10;
// The helper reads a text-line-to-painted-box pair about 0.4px off a direct read (font-dependent), which is why a correction existed.
// Notion's 2026-12-16 recheck (gap2/n/edge-recheck-2026-12-16.json) and direct reads need none.
const PAGE_LINK_FIRST = 0;
const TOP = NOTION.contexts.top as Record<string, number>;
const LIST_PARENTS: GapKind[] = ['UL', 'OL', 'TD'];

const nestBlocks = (nodes: NestNode[], parent?: string): OutputData['blocks'] => nodes.flatMap((node) => {
  const own = kindBlocks(node.kind, node.id, parent);
  const kids = node.kids ?? [];

  if (kids.length > 0) {
    // A toggle with children is measured open.
    const open = node.kind === 'TG' || node.kind === 'TH' ? { isOpen: true } : {};

    own[0] = { ...own[0], data: { ...own[0].data, ...open }, content: [...(own[0].content ?? []), ...kids.map((kid) => kid.id)] };
  }

  return [...own, ...nestBlocks(kids, node.id)];
});

const n = (id: string, kind: GapKind, kids?: NestNode[]): NestNode => ({ id, kind, ...(kids === undefined ? {} : { kids }) });

const offBy = (gaps: Record<string, number>, expected: Record<string, number>): string[] => Object.entries(expected)
  .filter(([pair, gap]) => gaps[pair] === undefined || Math.abs(gaps[pair] - gap) > TOLERANCE)
  .map(([pair, gap]) => `${pair}: ${gaps[pair]} (Notion ${gap})`);

const openPage = async (page: Page, nodes: NestNode[]): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, nestBlocks(nodes));
};

test('a first child sits 6px closer to its parent, and each level it closes adds 6px after it', async ({ page }) => {
  test.setTimeout(90_000);
  // A contents block's gaps depend on the headings it lists, so it is held to a flat one on the same page.
  const kinds = [...new Set(SEQUENCE as GapKind[])].filter((kind) => kind !== 'TOC');

  await openPage(page, [
    ...kinds.flatMap((kind) => [n(`a${kind}`, 'P', [n(`k${kind}`, kind)]), n(`n${kind}`, 'P')]),
    n('aTOC', 'P', [n('kTOC', 'TOC')]), n('nTOC', 'P'), n('fa', 'P'), n('fTOC', 'TOC'), n('fn', 'P'),
    n('c1', 'P', [n('c2', 'P', [n('c3', 'P')])]), n('c4', 'P'),
    n('d1', 'P', [n('d2', 'P', [n('d3', 'P', [n('d4', 'P')])])]), n('d5', 'P'),
    n('e1', 'P', [n('e2', 'P', [n('e3', 'P')]), n('e4', 'P')]), n('e5', 'P'),
    n('m1', 'P', [n('m2', 'P'), n('mCOL', 'COL'), n('m3', 'P')]), n('m4', 'P'),
  ]);
  const gaps = await measureNeighbours(page);
  const expected: Record<string, number> = {
    'm2>mCOL': TOP['P>COL'], 'mCOL>m3': TOP['COL>P'], 'm3>m4': TOP['P>P'] + 6,
    ...Object.fromEntries(kinds.flatMap((kind) => [
      [`a${kind}>k${kind}`, TOP[`P>${kind}`] - NESTED_CLOSER + (kind === 'PG' ? PAGE_LINK_FIRST : 0)],
      [`k${kind}>n${kind}`, TOP[`${kind}>P`] + NESTED_CLOSER],
    ])),
    'aTOC>kTOC': gaps['fa>fTOC'] - NESTED_CLOSER, 'kTOC>nTOC': gaps['fTOC>fn'] + NESTED_CLOSER,
    'c1>c2': TOP['P>P'] - 6, 'c2>c3': TOP['P>P'] - 6, 'c3>c4': TOP['P>P'] + 12,
    'd3>d4': TOP['P>P'] - 6, 'd4>d5': TOP['P>P'] + 18,
    'e2>e3': TOP['P>P'] - 6, 'e3>e4': TOP['P>P'] + 6, 'e4>e5': TOP['P>P'] + 6,
  };

  expect(offBy(gaps, expected)).toEqual([]);
});

test('a column list under a paragraph starts one indent step in and ends where a nested paragraph ends', async ({ page }) => {
  await openPage(page, [n('w1', 'P', [n('w2', 'P'), n('wCOL', 'COL')]), n('top', 'COL')]);
  const box = (selector: string): Promise<{ left: number; right: number }> => page.locator(selector).evaluate((el) => {
    const rect = el.getBoundingClientRect();

    return { left: rect.left, right: rect.right };
  });
  const columns = (id: string): string => `[data-blok-id="${id}"] [data-blok-columns]`;
  const parent = await box('[data-blok-id="w1"] [data-blok-element-content]');
  const nested = await box('[data-blok-id="w2"] [data-blok-element-content]');
  const list = await box(columns('wCOL'));
  const flat = await box(columns('top'));
  const step = await page.locator('[data-blok-id="w2"]').evaluate((el) => parseFloat(getComputedStyle(el).marginInlineStart));
  const gutter = (id: string): Promise<number> => page.locator(`[data-blok-id="${id}a"]`).evaluate((el) => {
    const next = el.nextElementSibling?.getBoundingClientRect();

    return next === undefined ? Number.NaN : next.left - el.getBoundingClientRect().right;
  });

  expect(step).toBeGreaterThan(0);
  expect(list.left).toBeCloseTo(parent.left + step, 1);
  expect(list.left).toBeCloseTo(nested.left, 1);
  expect(list.right).toBeCloseTo(nested.right, 1);
  expect(await gutter('wCOL')).toBeCloseTo(await gutter('top'), 1);
  expect(flat.left).toBeCloseTo(parent.left, 1);
});

test('list items close up to their tree neighbour, not to the line just above', async ({ page }) => {
  await openPage(page, [
    n('f1', 'P', [n('f2', 'UL')]), n('f3', 'UL'),
    n('g1', 'UL', [n('g2', 'P')]), n('g3', 'UL'),
    n('h1', 'UL', [n('h2', 'UL', [n('h3', 'UL')])]), n('h4', 'UL'),
    n('i1', 'UL', [n('i2', 'UL')]), n('i3', 'P'),
    n('j1', 'UL', [n('j2', 'UL', [n('j3', 'P')])]), n('j4', 'P'),
    n('k1', 'P', [n('k2', 'UL', [n('k3', 'P')])]), n('k4', 'P'),
    n('l1', 'UL', [n('l2', 'P', [n('l3', 'P')])]), n('l4', 'P'),
  ]);
  const gaps = await measureNeighbours(page);

  expect(offBy(gaps, {
    'f1>f2': TOP['P>UL'] - 6, 'f2>f3': TOP['P>UL'] + 6,
    'g1>g2': TOP['UL>P'] - 6, 'g2>g3': TOP['UL>UL'] + 6,
    'h1>h2': TOP['UL>UL'], 'h2>h3': TOP['UL>UL'], 'h3>h4': TOP['UL>UL'],
    'i2>i3': TOP['UL>P'],
    'j2>j3': TOP['UL>P'] - 6, 'j3>j4': TOP['P>P'] + 6,
    'k1>k2': TOP['P>UL'] - 6, 'k2>k3': TOP['UL>P'] - 6, 'k3>k4': TOP['P>P'] + 12,
    'l1>l2': TOP['UL>P'] - 6, 'l2>l3': TOP['P>P'] - 6, 'l3>l4': TOP['P>P'] + 12,
  })).toEqual([]);
});

test('under a list item a toggle or page link closes up 4px more and adds nothing after it', async ({ page }) => {
  await openPage(page, LIST_PARENTS.flatMap((parent) => {
    const id = parent.toLowerCase();

    return [
      n(`${id}t`, parent, [n(`${id}tg`, 'TG')]), n(`${id}tn`, 'P'),
      n(`${id}p`, parent, [n(`${id}pg`, 'PG')]), n(`${id}pn`, 'P'),
    ];
  }));
  const gaps = await measureNeighbours(page);

  expect(offBy(gaps, Object.fromEntries(LIST_PARENTS.flatMap((parent) => {
    const id = parent.toLowerCase();

    return [
      [`${id}t>${id}tg`, TOP[`${parent}>TG`]],
      [`${id}tg>${id}tn`, TOP['TG>P']],
      [`${id}p>${id}pg`, TOP[`${parent}>PG`] - LIST_CLOSE_UP + PAGE_LINK_FIRST],
      [`${id}pg>${id}pn`, TOP['PG>P']],
    ];
  })))).toEqual([]);
});

test('a toggle heading keeps a toggle or page link first child at the plain nested gap', async ({ page }) => {
  await openPage(page, [n('th1', 'TH', [n('th1c', 'TG')]), n('th2', 'TH', [n('th2c', 'PG')]), n('th3', 'TH', [n('th3c', 'P')])]);
  const gaps = await measureOwnGaps(page, [['th1', 'th1c'], ['th2', 'th2c'], ['th3', 'th3c']]);
  const paragraph = gaps['th3>th3c'];

  // Notion: the title line to a first toggle and to a first paragraph are the same 14.195px glyph gap.
  expect(gaps['th1>th1c']).toBeCloseTo(paragraph + TOP['P>TG'] - TOP['P>P'], 1);
  expect(gaps['th2>th2c']).toBeCloseTo(paragraph + TOP['P>PG'] - TOP['P>P'] + PAGE_LINK_FIRST, 1);
});

/**
 * Notion, 2026-12-14, line top to line top of the paragraphs around the container: a toggle
 * whose only child is a page link 110, a callout whose first child is a page link 162.
 */
test('a page link first in a toggle or a callout keeps Notion\'s pitch', async ({ page }) => {
  await openPage(page, [
    n('t1', 'P'), n('t', 'TG', [n('tc', 'PG')]), n('t2', 'P'),
    n('c1', 'P'), n('c', 'C', [n('cc', 'PG')]), n('c2', 'P'),
  ]);
  const lineTop = (id: string): Promise<number> => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).paddingTop));
  // Off by more than the tolerance, in px; 0 when within it.
  const off = async (above: string, below: string, notion: number): Promise<number> => {
    const delta = await lineTop(below) - await lineTop(above) - notion;

    return Math.abs(delta) <= TOLERANCE ? 0 : Math.round(delta * 1000) / 1000;
  };

  expect({ toggle: await off('t1', 't2', 110), callout: await off('c1', 'c2', 162) }).toEqual({ toggle: 0, callout: 0 });
});

/**
 * Notion (gap2 edge pages): a parent whose first child is a page link is exactly as tall as one
 * whose first child is a toggle, under a bullet, numbered item, to-do, toggle, toggle heading,
 * quote, callout and column. Under a paragraph the notes give the same difference as under a
 * toggle heading.
 */
test('a page link first child takes the room a toggle first child takes', async ({ page }) => {
  const parents: GapKind[] = ['P', 'UL', 'OL', 'TD', 'TG', 'TH', 'Q', 'C'];

  await openPage(page, parents.flatMap((parent) => {
    const id = parent.toLowerCase();

    return [
      n(`${id}p`, parent, [n(`${id}pc`, 'PG')]), n(`${id}pn`, 'P'),
      n(`${id}t`, parent, [n(`${id}tc`, 'TG')]), n(`${id}tn`, 'P'),
    ];
  }));
  const top = (id: string): Promise<number> => page.locator(`[data-blok-id="${id}"]`).evaluate((el) => el.getBoundingClientRect().top);
  const off: Record<string, number> = {};

  for (const parent of parents) {
    const id = parent.toLowerCase();
    const delta = (await top(`${id}pn`) - await top(`${id}p`)) - (await top(`${id}tn`) - await top(`${id}t`));

    off[parent] = Math.abs(delta) <= TOLERANCE ? 0 : Math.round(delta * 1000) / 1000;
  }

  expect(off).toEqual(Object.fromEntries(parents.map((parent) => [parent, 0])));
});

test('nesting inside a toggle, a quote and a callout adds its 6px inside the container', async ({ page }) => {
  await openPage(page, [
    n('o0', 'TG', [n('o1', 'P', [n('o2', 'P')])]), n('o3', 'P'),
    n('q0', 'Q', [n('q1', 'P', [n('q2', 'P')])]), n('q3', 'P'),
    n('r0', 'Q', [n('r1', 'P')]), n('r3', 'P'),
    n('s0', 'C', [n('s1', 'P', [n('s2', 'P')])]), n('s3', 'P'),
    n('u0', 'C', [n('u1', 'P')]), n('u3', 'P'),
  ]);
  const gaps = await measureOwnGaps(page, [['o1', 'o2'], ['o2', 'o3'], ['q1', 'q2'], ['q2', 'q3'], ['r1', 'r3'], ['s1', 's2'], ['s2', 's3'], ['u1', 'u3'], ['q0', 'q3'], ['s0', 's3']]);
  const page2 = await measureNeighbours(page);

  expect(gaps['o1>o2']).toBeCloseTo(TOP['P>P'] - 6, 1);
  // The paragraph's level, then the toggle's own 6px.
  expect(gaps['o2>o3']).toBeCloseTo(TOP['P>P'] + 12, 1);
  expect(gaps['q1>q2']).toBeCloseTo(TOP['P>P'] - 6, 1);
  expect(gaps['q2>q3'] - gaps['r1>r3']).toBeCloseTo(6, 1);
  expect(gaps['s1>s2']).toBeCloseTo(TOP['P>P'] - 6, 1);
  expect(gaps['s2>s3'] - gaps['u1>u3']).toBeCloseTo(6, 1);
  // The container's own gap to the next block does not change.
  expect(page2['q0>q3']).toBeCloseTo(page2['r0>r3'], 1);
  expect(page2['s0>s3']).toBeCloseTo(page2['u0>u3'], 1);
});

/**
 * Notion, 2026-12-14: a quote's first child sits 2.5px under the glyph box of the quote's line,
 * then its own space above. Every kind was measured; each sat 8px lower in Blok.
 */
const QUOTE_UNDER_LINE = 2.5;

test('a quote\'s first child sits 2.5px under the quote\'s text line, plus its own space', async ({ page }) => {
  test.setTimeout(90_000);
  const kinds = [...new Set(SEQUENCE as GapKind[])];
  const nested = oracle('quote');

  await openPage(page, kinds.map((kind) => n(`q${kind}`, 'Q', [n(`k${kind}`, kind)])));
  const gaps = await measureLineToBlock(page, kinds.map((kind) => [`q${kind}`, `k${kind}`] as const));

  // The line box keeps the glyph box's leading under it. A child's own space above, to its line
  // box, is the nested paragraph pair less the paragraph's space below.
  expect(offBy(gaps, Object.fromEntries(kinds.map((kind) => [
    `q${kind}>k${kind}`,
    QUOTE_UNDER_LINE - PARAGRAPH_LEADING + nested[`P>${kind}`] - PARAGRAPH.below + (kind === 'PG' ? PAGE_LINK_FIRST : 0),
  ])))).toEqual([]);
});

test('Tab and Shift+Tab move the gaps with the block', async ({ page }) => {
  await openPage(page, [n('t1', 'P'), n('t2', 'P'), n('t3', 'P')]);
  await page.locator('[data-blok-id="t2"] [contenteditable="true"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await measureNeighbours(page))['t1>t2']).toBeCloseTo(TOP['P>P'] - 6, 1);
  expect((await measureNeighbours(page))['t2>t3']).toBeCloseTo(TOP['P>P'] + 6, 1);
  await page.keyboard.press('Shift+Tab');
  await expect.poll(async () => (await measureNeighbours(page))['t1>t2']).toBeCloseTo(TOP['P>P'], 1);
  expect((await measureNeighbours(page))['t2>t3']).toBeCloseTo(TOP['P>P'], 1);
});

/** Left edge of a block's text line, in CSS px. */
const textLeft = async (page: Page, id: string): Promise<number> => page.evaluate((blockId) => {
  const editable = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable]`);

  if (editable === null) {
    throw new Error(`no editable in ${blockId}`);
  }
  const range = document.createRange();

  range.selectNodeContents(editable);

  return range.getClientRects()[0]?.left ?? editable.getBoundingClientRect().left;
}, id);

test('a paragraph\'s child text starts 30px right of its parent per level, like Notion', async ({ page }) => {
  await openPage(page, [
    n('w1', 'P', [n('w2', 'P', [n('w3', 'P')])]),
    n('x0', 'TG', [n('x1', 'P', [n('x2', 'P', [n('x3', 'P')])])]),
    n('y1', 'P'), n('y2', 'P'),
  ]);
  const left = async (id: string): Promise<number> => textLeft(page, id);

  expect(await left('w2') - await left('w1')).toBeCloseTo(30, 1);
  expect(await left('w3') - await left('w1')).toBeCloseTo(60, 1);
  // Inside a toggle the slot positions the first level; nesting below it takes the same step.
  expect(await left('x2') - await left('x1')).toBeCloseTo(30, 1);
  expect(await left('x3') - await left('x1')).toBeCloseTo(60, 1);

  await page.locator('[data-blok-id="y2"] [contenteditable="true"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect.poll(async () => await left('y2') - await left('y1')).toBeCloseTo(30, 1);
});

test('an inline equation never makes its line taller', async ({ page }) => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async () => {
    const host = document.createElement('div');

    host.id = 'blok';
    document.body.appendChild(host);
    const toolsUrl = '/dist/tools.mjs';
    const { Equation } = (await import(toolsUrl)) as { Equation: unknown };
    const blok = new window.Blok({
      holder: 'blok',
      tools: { equation: { class: Equation } },
      data: {
        blocks: [
          { id: 'plain', type: 'paragraph', data: { text: 'Sum of squares' } },
          { id: 'after1', type: 'paragraph', data: { text: 'Next line' } },
          { id: 'math', type: 'paragraph', data: { text: 'Sum of <span data-latex="\\sum_{i=1}^{n} x_i^2">\\sum_{i=1}^{n} x_i^2</span> squares' } },
          { id: 'after2', type: 'paragraph', data: { text: 'Next line' } },
          { id: 'small', type: 'paragraph', data: { text: 'Area <span data-latex="x^2">x^2</span> here' } },
          { id: 'after3', type: 'paragraph', data: { text: 'Next line' } },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  });
  // KaTeX renders and loads its stylesheet on its own; until both are done, the equation is not laid out yet.
  await page.waitForFunction(() => document.querySelectorAll('span[data-latex] .katex-html').length === 2
    && document.querySelector<HTMLLinkElement>('link[data-katex-css]')?.sheet != null);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  });
  const box = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-blok-id]')].map((el): [string, { top: number; height: number }] => {
    const rect = el.getBoundingClientRect();

    return [el.getAttribute('data-blok-id') ?? '', { top: rect.top, height: rect.height }];
  })));
  // The equation's own glyphs overhang the line, so the next line is read from its block, not from the glyphs.
  const step = (from: string, to: string): number => box[to].top - box[from].top;

  expect({ math: box.math.height - box.plain.height, small: box.small.height - box.plain.height }).toEqual({ math: 0, small: 0 });
  expect({ math: step('math', 'after2') - step('plain', 'after1'), small: step('small', 'after3') - step('plain', 'after1') }).toEqual({ math: 0, small: 0 });
});

test('a numbered item starts its text 30px in, whatever its number', async ({ page }) => {
  const starts = [1, 9, 10, 99, 100];

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  // A paragraph between items keeps each one first in its group, so it shows its own start.
  await mount(page, starts.flatMap((start) => [
    { id: `p${start}`, type: 'paragraph', data: { text: 'Edge' } },
    { id: `n${start}`, type: 'list', data: { text: `Item ${start}`, style: 'ordered', start } },
  ]));
  const insets = await page.evaluate((ids) => {
    // Where the first letter is drawn, not the box: a box may carry its own padding.
    const textLeft = (el: Element | null | undefined): number => {
      const node = el?.firstChild;
      const range = document.createRange();

      if (node === null || node === undefined) {
        return NaN;
      }
      range.setStart(node, 0);
      range.setEnd(node, 1);

      return range.getBoundingClientRect().left;
    };
    const edge = textLeft(document.querySelector('[data-blok-id="p1"] [contenteditable="true"]'));

    return ids.map((id) => {
      const holder = document.querySelector(`[data-blok-id="${id}"]`);
      const marker = holder?.querySelector('[data-list-marker]')?.textContent;
      const text = textLeft(holder?.querySelector('[contenteditable="true"]'));

      return `${marker} ${Math.round((text - edge) * 100) / 100}`;
    });
  }, starts.map((start) => `n${start}`));

  expect(insets).toEqual(['1. 30', '9. 30', '10. 30', '99. 30', '100. 30']);
});

test('an open, empty toggle heading puts its hint where a lone child\'s line would sit', async ({ page }) => {
  const levels = [1, 2, 3];

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  // Each empty heading has a twin with text and one paragraph child, which already keeps Notion's gaps.
  await mount(page, [
    ...levels.flatMap((level): OutputData['blocks'] => [
      { id: `hb${level}`, type: 'paragraph', data: { text: 'Before' } },
      { id: `hh${level}`, type: 'header', data: { text: '', level, isToggleable: true, isOpen: true } },
      { id: `ha${level}`, type: 'paragraph', data: { text: 'After' } },
      { id: `cb${level}`, type: 'paragraph', data: { text: 'Before' } },
      { id: `ch${level}`, type: 'header', data: { text: 'Title', level, isToggleable: true, isOpen: true }, content: [`cc${level}`] },
      { id: `cc${level}`, type: 'paragraph', data: { text: 'Child' }, parent: `ch${level}` },
      { id: `ca${level}`, type: 'paragraph', data: { text: 'After' } },
    ]),
    { id: 'tb', type: 'paragraph', data: { text: 'Before' } },
    { id: 'tt', type: 'toggle', data: { text: '', isOpen: true } },
    { id: 'ta', type: 'paragraph', data: { text: 'After' } },
  ]);
  // Each text by its whole line box, as measure.ts reads it. The hint is the empty heading's only text.
  const lines = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-blok-id]')].flatMap((holder): Array<[string, { top: number; bottom: number }]> => {
    const id = holder.getAttribute('data-blok-id') ?? '';
    const el = holder.querySelector('[data-blok-toggle-body-placeholder]:not(.hidden)') ?? holder.querySelector('[contenteditable="true"]');
    const node = el === null ? undefined : [...el.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());

    if (el === null || node === undefined) {
      return [];
    }
    const range = document.createRange();

    range.selectNodeContents(node);
    const rect = range.getClientRects()[0];
    const leading = (parseFloat(getComputedStyle(el).lineHeight) - rect.height) / 2;

    return [[id, { top: rect.top - leading, bottom: rect.bottom + leading }]];
  })));
  const gap = (above: string, below: string): number => Math.round((lines[below].top - lines[above].bottom) * 1000) / 1000;

  // Notion, heading 2: 77.19 from the line above to the hint, 22 from the hint to the line below.
  expect(levels.map((level) => [gap(`hb${level}`, `hh${level}`), gap(`hh${level}`, `ha${level}`)]))
    .toEqual(levels.map((level) => [gap(`cb${level}`, `cc${level}`), gap(`cc${level}`, `ca${level}`)]));
  expect(gap('cb2', 'cc2')).toBeCloseTo(77.19, 1);
  expect(gap('cc2', 'ca2')).toBeCloseTo(TOP['P>P'] + NESTED_CLOSER, 1);
  // The plain empty toggle already matches Notion: 120 from line top to line top.
  expect(lines.ta.top - lines.tb.top).toBeCloseTo(120, 1);
});

test('inline code never makes its line taller', async ({ page }) => {
  const kinds: Array<[string, (text: string) => Pick<OutputData['blocks'][number], 'type' | 'data'>]> = [
    ['h1', (text) => ({ type: 'header', data: { text, level: 1 } })],
    ['h2', (text) => ({ type: 'header', data: { text, level: 2 } })],
    ['h3', (text) => ({ type: 'header', data: { text, level: 3 } })],
    ['p', (text) => ({ type: 'paragraph', data: { text } })],
    ['li', (text) => ({ type: 'list', data: { text, style: 'unordered' } })],
  ];

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  // A paragraph after each one starts a fresh pair, so a list item is never followed by another.
  await mount(page, kinds.flatMap(([kind, make]) => [
    { id: `${kind}-plain`, ...make('Run the build') },
    { id: `${kind}-plain-next`, type: 'paragraph', data: { text: 'Next line' } },
    { id: `${kind}-code`, ...make('Run <code>yarn build</code> now') },
    { id: `${kind}-code-next`, type: 'paragraph', data: { text: 'Next line' } },
  ]));
  const box = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-blok-id]')].map((el): [string, { top: number; height: number }] => {
    const rect = el.getBoundingClientRect();

    return [el.getAttribute('data-blok-id') ?? '', { top: rect.top, height: rect.height }];
  })));
  const step = (id: string): number => box[`${id}-next`].top - box[id].top;

  expect(Object.fromEntries(kinds.map(([kind]) => [kind, {
    height: box[`${kind}-code`].height - box[`${kind}-plain`].height,
    step: step(`${kind}-code`) - step(`${kind}-plain`),
  }]))).toEqual(Object.fromEntries(kinds.map(([kind]) => [kind, { height: 0, step: 0 }])));
});

test('an inline page mention never makes its line taller', async ({ page }) => {
  const kinds: Array<[string, (text: string) => Pick<OutputData['blocks'][number], 'type' | 'data'>]> = [
    ['h1', (text) => ({ type: 'header', data: { text, level: 1 } })],
    ['h2', (text) => ({ type: 'header', data: { text, level: 2 } })],
    ['h3', (text) => ({ type: 'header', data: { text, level: 3 } })],
    ['p', (text) => ({ type: 'paragraph', data: { text } })],
    ['li', (text) => ({ type: 'list', data: { text, style: 'unordered' } })],
  ];

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, kinds.flatMap(([kind, make]) => [
    { id: `${kind}-plain`, ...make('See the plan') },
    { id: `${kind}-plain-next`, type: 'paragraph', data: { text: 'Next line' } },
    { id: `${kind}-page`, ...make('See <a data-blok-page-id="p1">Page</a> now') },
    { id: `${kind}-page-next`, type: 'paragraph', data: { text: 'Next line' } },
  ]));
  await expect(page.locator('[data-blok-testid="page-reference-icon"]')).toHaveCount(kinds.length);
  const box = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-blok-id]')].map((el): [string, { top: number; height: number }] => {
    const rect = el.getBoundingClientRect();

    return [el.getAttribute('data-blok-id') ?? '', { top: rect.top, height: rect.height }];
  })));
  const step = (id: string): number => box[`${id}-next`].top - box[id].top;

  expect(Object.fromEntries(kinds.map(([kind]) => [kind, {
    height: box[`${kind}-page`].height - box[`${kind}-plain`].height,
    step: step(`${kind}-page`) - step(`${kind}-plain`),
  }]))).toEqual(Object.fromEntries(kinds.map(([kind]) => [kind, { height: 0, step: 0 }])));
});

for (const container of [null, ...CONTAINER_FIXTURES]) {
  test(`the marks of every block come from the data alone: ${container?.tool ?? 'the page'}`, async ({ page }) => {
    const parentId = container?.childParentId('box') ?? null;
    const leaves = LEAF_FIXTURES.filter((leaf) => container === null || !isImpossiblePair(container.tool, leaf.tool));
    const children = leaves.flatMap((leaf) => leaf.blocks(parentId, `leaf-${leaf.tool}`));
    const childIds = children.filter((block) => (block.parent ?? null) === parentId).map((block) => block.id ?? '');

    await page.route('https://codepen.io/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await mount(page, [...(container?.blocks('box', childIds) ?? []), ...children]);

    expect(await page.locator('[data-blok-element]').count()).toBeGreaterThan(leaves.length);
  });
}
