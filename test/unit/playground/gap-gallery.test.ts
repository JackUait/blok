import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatPx, SPACE_ROWS, SPECIMENS } from '../../../src/playground/gap-gallery';

const GAPS_CSS = readFileSync(resolve(__dirname, '../../../src/styles/block-gaps.css'), 'utf8');

describe('Spacing page', () => {
  it('lists only tokens block-gaps.css declares', () => {
    const missing = SPACE_ROWS.flatMap((row) => [row.above, row.below]).filter((token) => !GAPS_CSS.includes(`${token}:`));

    expect(missing).toEqual([]);
  });

  it('lists every space token block-gaps.css declares', () => {
    const declared = [...GAPS_CSS.matchAll(/(--blok-gap-[a-z0-9-]+-(?:above|below)):/g)].map((match) => match[1]);
    const listed = new Set(SPACE_ROWS.flatMap((row) => [row.above, row.below]));

    expect(declared.filter((token) => !listed.has(token))).toEqual([]);
  });

  it('lists the nesting step', () => {
    expect(SPACE_ROWS.some((row) => row.above === '--blok-gap-nested')).toBe(true);
  });

  it('shows blocks nested under a paragraph and under a list item', () => {
    const parentTypes = SPECIMENS.flatMap((specimen) => specimen.blocks
      .filter((block) => block.parent !== undefined)
      .map((block) => specimen.blocks.find((candidate) => candidate.id === block.parent)?.type));

    expect(parentTypes).toEqual(expect.arrayContaining(['paragraph', 'list']));
  });

  it('shows a paragraph nested two levels deep side to side, with its 30px step', () => {
    const side = SPECIMENS.find((specimen) => specimen.rulers === true);
    const blocks = side?.blocks ?? [];
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const depthUnderParagraphs = (id: string | undefined): number => {
      const parent = id === undefined ? undefined : byId.get(byId.get(id)?.parent ?? '');

      return parent?.type === 'paragraph' ? 1 + depthUnderParagraphs(parent.id) : 0;
    };
    const deepest = Math.max(0, ...blocks.filter((block) => block.type === 'paragraph').map((block) => depthUnderParagraphs(block.id)));

    expect(deepest).toBe(2);
    expect(side?.text).toContain('A paragraph\'s child starts 30 in per level.');
  });

  it('shows a caption under a video, an audio, an embed and a file', () => {
    const captioned = SPECIMENS.flatMap((specimen) => specimen.blocks)
      .filter((block) => typeof block.data.caption === 'string' && block.data.caption !== '')
      .map((block) => block.type);

    expect(captioned).toEqual(expect.arrayContaining(['video', 'audio', 'embed', 'file']));
  });

  it('lists the database spaces for its list and board views', () => {
    const database = SPACE_ROWS.filter((row) => row.above === '--blok-gap-database-above').map((row) => row.below);

    expect(database).toEqual(expect.arrayContaining(['--blok-gap-database-list-below', '--blok-gap-database-board-below']));
  });

  it('says the list space runs from the New page text and that a calendar ends at its last week', () => {
    const notes = SPACE_ROWS.filter((row) => row.above === '--blok-gap-database-above').map((row) => row.note ?? '').join(' ');

    expect(notes).toContain('New page text');
    expect(notes).toContain('calendar');
  });

  it('lists the file caption space', () => {
    expect(SPACE_ROWS.some((row) => row.below === '--blok-gap-file-caption-below')).toBe(true);
  });

  it('shows a column list nested under a paragraph', () => {
    const nesting = SPECIMENS.find((specimen) => specimen.title === 'Nesting');
    const columnList = nesting?.blocks.find((block) => block.type === 'column_list');
    const parent = nesting?.blocks.find((block) => block.id === columnList?.parent);

    expect(parent?.type).toBe('paragraph');
  });

  it('shows a tall inline equation in a paragraph between paragraphs', () => {
    const spaces = SPECIMENS.find((specimen) => specimen.title === 'Spaces add up');
    const index = spaces?.blocks.findIndex((block) => block.type === 'paragraph' && String(block.data.text).includes('data-latex="\\sum')) ?? -1;

    expect(index).toBeGreaterThan(0);
    expect(spaces?.blocks[index + 1]?.type).toBe('paragraph');
    expect(spaces?.text).toContain('inline equation');
  });

  it('rules a numbered item past 9 beside a single-digit one', () => {
    const side = SPECIMENS.find((specimen) => specimen.title === 'Side to side');
    const starts = side?.blocks.filter((block) => block.type === 'list' && block.data.style === 'ordered').map((block) => Number(block.data.start ?? 1));

    expect(side?.rulers).toBe(true);
    expect(starts).toEqual(expect.arrayContaining([1, 10]));
    expect(side?.text).toContain('whatever its number');
  });

  it('rules a callout\'s emoji and text side to side', () => {
    const side = SPECIMENS.find((specimen) => specimen.title === 'Side to side');
    const callout = side?.blocks.find((block) => block.type === 'callout');

    expect(callout?.data.emoji).not.toBe('');
    expect(side?.blocks.some((block) => block.parent === callout?.id)).toBe(true);
    expect(side?.text).toContain('A callout\'s text starts 45 in; its emoji is 16.8px.');
  });

  it('shows filled blocks next to each other, so the page shows a fill never moves a gap', () => {
    const filled = SPECIMENS.find((specimen) => specimen.blocks.filter((block) => typeof block.data.backgroundColor === 'string').length >= 2);
    const types = filled?.blocks.filter((block) => typeof block.data.backgroundColor === 'string').map((block) => block.type) ?? [];

    expect(types).toEqual(expect.arrayContaining(['paragraph', 'header', 'toggle']));
    expect(filled?.blocks.some((block, index) => index > 0
      && block.data.backgroundColor !== undefined
      && filled.blocks[index - 1].data.backgroundColor !== undefined)).toBe(true);
  });

  it('shows a filled bullet, numbered item and to-do, so the page shows a list fill covers its marker', () => {
    const filled = SPECIMENS.find((specimen) => specimen.title === 'Fills hug the line');
    const styles = filled?.blocks
      .filter((block) => block.type === 'list' && typeof block.data.backgroundColor === 'string')
      .map((block) => block.data.style) ?? [];

    expect(styles).toEqual(expect.arrayContaining(['unordered', 'ordered', 'checklist']));
    expect(filled?.text).toContain('marker');
  });

  it('shows a quote holding children among the containers, with its first-child rule', () => {
    const containers = SPECIMENS.find((specimen) => specimen.title === 'Containers');
    const quote = containers?.blocks.find((block) => block.type === 'quote');
    const kids = containers?.blocks.filter((block) => block.parent !== undefined && block.parent === quote?.id) ?? [];

    expect(kids.length).toBeGreaterThan(0);
    expect(containers?.text).toContain('A quote\'s first child sits 2.5 under the quote\'s text line');
  });

  it('shows an open, empty toggle heading between paragraphs, editable so its hint shows', () => {
    const specimen = SPECIMENS.find((item) => item.blocks.some((block) => block.type === 'header' && block.data.isToggleable === true && block.data.text === ''));
    const index = specimen?.blocks.findIndex((block) => block.type === 'header' && block.data.text === '') ?? -1;

    expect(specimen?.editable).toBe(true);
    expect(specimen?.blocks[index]?.data.isOpen).toBe(true);
    expect(specimen?.blocks[index]?.content ?? []).toEqual([]);
    expect(specimen?.blocks[index - 1]?.type).toBe('paragraph');
    expect(specimen?.blocks[index + 1]?.type).toBe('paragraph');
    expect(specimen?.text).toContain('11 under the heading, and 28 above the next line');
  });

  it('shows inline code in a heading', () => {
    const spaces = SPECIMENS.find((specimen) => specimen.title === 'Spaces add up');

    expect(spaces?.blocks.some((block) => block.type === 'header' && String(block.data.text).includes('<code>'))).toBe(true);
    expect(spaces?.text).toContain('inline code');
  });

  it('shows a page mention in a heading', () => {
    const spaces = SPECIMENS.find((specimen) => specimen.title === 'Spaces add up');

    expect(spaces?.blocks.some((block) => block.type === 'header' && String(block.data.text).includes('data-blok-page-id'))).toBe(true);
    expect(spaces?.text).toContain('page mention');
  });

  it('shows a page link as a toggle\'s first child', () => {
    const containers = SPECIMENS.find((specimen) => specimen.title === 'Containers');
    const toggles = new Set(containers?.blocks.filter((block) => block.type === 'toggle').map((block) => block.id));
    const firsts = containers?.blocks.filter((block) => block.parent !== undefined && toggles.has(block.parent)
      && containers.blocks.find((parent) => parent.id === block.parent)?.content?.[0] === block.id);

    expect(firsts?.some((block) => block.type === 'page')).toBe(true);
    expect(containers?.text).toContain('page link first child');
  });

  it('shows live databases in list, table, calendar and gallery views, with rows', () => {
    const blocks = SPECIMENS.flatMap((specimen) => specimen.blocks);
    const views = blocks.filter((block) => block.type === 'database').map((block) => {
      const data = block.data as { views: Array<{ type: string }> };
      const rows = blocks.filter((row) => row.type === 'database-row' && (block.content ?? []).includes(row.id ?? ''));

      return `${data.views[0].type}:${rows.length > 0}`;
    });

    expect(views).toEqual(expect.arrayContaining(['list:true', 'table:true', 'calendar:true', 'gallery:true']));
  });

  it('says the gallery card preview is 16:9', () => {
    expect(SPECIMENS.some((specimen) => specimen.text.includes('16:9'))).toBe(true);
  });

  it('shows px with at most two decimals', () => {
    expect(formatPx(26.09375)).toBe('26.09');
    expect(formatPx(44)).toBe('44');
    expect(formatPx(5.101)).toBe('5.1');
  });
});
