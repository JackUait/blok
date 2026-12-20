import { describe, expect, it } from 'vitest';

import { dependencyArrow } from '../../../../src/tools/database/timeline-arrow-path';

const numbers = (text: string): number[] => (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

/**
 * r5-notion.md §1 (w1-saved.json): Card 1 ends at 690.22 on y 390, Card 3 starts at 733.22 on y 462.
 * Notion's path, in screen px: M 689.22 390 L 694.22 390 C 702.22 390 710.11 398 710 406
 * L 709.45 446 C 709.33 454 717.22 462 725.22 462 L 728.72 462; chevron 725.22,456 730.22,462 725.22,468.
 */
describe('a saved dependency arrow, as Notion draws it', () => {
  const notionLine = [689.22, 390, 694.22, 390, 702.22, 390, 710.11, 398, 710, 406, 709.45, 446, 709.33, 454, 717.22, 462, 725.22, 462, 728.72, 462];
  const notionHead = [725.22, 456, 730.22, 462, 725.22, 468];

  it('leaves 1px inside the source end, runs 5px, turns down and in through two 16px corners', () => {
    const { line } = dependencyArrow(690.22, 390, 733.22, 462);
    const got = numbers(line);

    expect(line.startsWith('M')).toBe(true);
    expect(got).toHaveLength(notionLine.length);
    got.forEach((value, i) => expect(Math.abs(value - notionLine[i]), `number ${i}`).toBeLessThanOrEqual(0.6));
  });

  it('ends in an open 5x12 chevron whose tip sits 3px before the target', () => {
    const { head } = dependencyArrow(690.22, 390, 733.22, 462);

    numbers(head).forEach((value, i) => expect(Math.abs(value - notionHead[i]), `number ${i}`).toBeLessThanOrEqual(0.01));
  });

  it('turns up through the same corners into a row above', () => {
    const got = numbers(dependencyArrow(690.22, 462, 733.22, 390).line);

    // The first corner ends 16 up, the second starts 16 below the target row.
    expect(got[9]).toBeCloseTo(446, 1);
    expect(got[11]).toBeCloseTo(406, 1);
  });

  // w1-drag2.json: Card 3 starts at 653.22, left of Card 1's end, so the run between the corners goes back on a slant.
  it('makes an S into a target that starts before the source ends, as Notion', () => {
    const notion = [689.22, 390, 694.22, 390, 702.22, 390, 704.24, 395.31, 698.26, 400.63, 641.18, 451.37, 635.2, 456.69, 637.22, 462, 645.22, 462, 648.72, 462];
    const got = numbers(dependencyArrow(690.22, 390, 653.22, 462).line);

    expect(got).toHaveLength(notion.length);
    got.forEach((value, i) => expect(Math.abs(value - notion[i]), `number ${i}`).toBeLessThanOrEqual(0.05));
  });
});
