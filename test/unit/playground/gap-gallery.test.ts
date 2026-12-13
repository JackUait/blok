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

  it('shows px with at most two decimals', () => {
    expect(formatPx(26.09375)).toBe('26.09');
    expect(formatPx(44)).toBe('44');
    expect(formatPx(5.101)).toBe('5.1');
  });
});
