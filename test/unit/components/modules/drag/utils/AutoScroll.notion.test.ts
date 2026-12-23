import { describe, expect, it } from 'vitest';
import { notionEdgeScrollSpeed, notionSelectionScrollSpeed } from '../../../../../../src/components/modules/drag/utils/AutoScroll';

/*
 * Notion's edge scroll (dnd-lab notion-part-blocks `block-drag-auto-scroll`):
 * band = max(20, 10% of the scroller size); per tick (about 1000/72 ms live) it moves
 * a + (3 * size / 60 - a) * min(o^2, 1), a = size / 600, o = (band - distance) / band.
 */
describe('notionEdgeScrollSpeed', () => {
  // Steps land about 72 times a second live (r8: 37px steps, 269px per 100ms, 50px in).
  const tick = 1000 / 72;

  it('does not scroll outside the band', () => {
    const speed = notionEdgeScrollSpeed(1556);

    expect(speed(156)).toBe(0);
    expect(speed(170)).toBe(0);
  });

  it('starts slow at the band edge and rises toward the scroller edge', () => {
    const speed = notionEdgeScrollSpeed(1556);
    const perTick = (distance: number): number => speed(distance) * tick;

    expect(perTick(155)).toBeCloseTo(1556 / 600, 1);
    expect(perTick(50)).toBeCloseTo(1556 / 600 + (3 * 1556 / 60 - 1556 / 600) * ((155.6 - 50) / 155.6) ** 2, 5);
    expect(perTick(140)).toBeGreaterThan(perTick(150));
    expect(perTick(50)).toBeGreaterThan(perTick(110));
  });

  it('matches Notion\'s still-pointer speeds on its 1556px scroller (r8: px per 100ms, top and bottom alike)', () => {
    const speed = notionEdgeScrollSpeed(1556);
    // Mean of six runs each (research/r8-notion.md, item 2).
    const measured: Array<[number, number]> = [[5, 525], [20, 429], [50, 269], [80, 151], [110, 66]];

    measured.forEach(([distance, per100]) => {
      expect(Math.abs(speed(distance) * 100 - per100) / per100, `${distance}px`).toBeLessThan(0.06);
    });
  });

  /*
   * r10 (research/r10-notion.md item 2): held still after a jump and one 1px move,
   * on a 1556px and a 756px scroller. Keys are the held distance from the edge.
   */
  const r10: Record<number, Array<[number, number]>> = {
    1556: [[4, 521.2], [9, 481.8], [19, 422.1], [39, 329.9], [49, 274.4], [79, 154.9], [99, 91.6], [109, 69.0], [119, 50.4], [139, 25.2], [149, 18.8], [152, 19.0]],
    756: [[4, 247.0], [9, 208.4], [19, 160.0], [39, 76.0], [49, 44.1], [59, 23.0], [64, 14.1], [69, 11.2], [72, 10.9]],
  };

  it.each([1556, 756])('matches Notion\'s r10 speeds on a %ipx scroller (px per 100ms)', (size) => {
    const speed = notionEdgeScrollSpeed(size);

    r10[size].forEach(([distance, per100]) => {
      expect(Math.abs(speed(distance) * 100 - per100), `${distance}px`).toBeLessThanOrEqual(Math.max(per100 * 0.08, 2.5));
    });
  });

  it('ends the band at 10% of the scroller, as Notion\'s r10 edges on 1556 and 756', () => {
    expect(notionEdgeScrollSpeed(1556)(152)).toBeGreaterThan(0);
    expect(notionEdgeScrollSpeed(1556)(156)).toBe(0);
    expect(notionEdgeScrollSpeed(756)(72)).toBeGreaterThan(0);
    expect(notionEdgeScrollSpeed(756)(76)).toBe(0);
  });

  it('keeps a 20px band on a small scroller', () => {
    const speed = notionEdgeScrollSpeed(100);

    expect(speed(19)).toBeGreaterThan(0);
    expect(speed(20)).toBe(0);
  });
});

/*
 * Notion's lasso and text-drag edge scroll (dnd-lab research/r14ts-raw/selection-*-auto-scroll.speed.txt,
 * scroller 44..1600, 1556 tall): the block drag's speeds, but the band ends 110-116px in, not 155.
 */
describe('notionSelectionScrollSpeed', () => {
  it('ends the band between 110 and 116px in on a 1556px scroller, as Notion\'s lasso and text drag', () => {
    const speed = notionSelectionScrollSpeed(1556);

    // Bottom: no scroll at y 1480 (120 in), a scroll at 1490 (110 in). Top: none at 116 in, a scroll at 106.
    expect(speed(120)).toBe(0);
    expect(speed(116)).toBe(0);
    expect(speed(110)).toBeGreaterThan(0);
    expect(speed(106)).toBeGreaterThan(0);
  });

  it('matches Notion\'s speeds inside the band (px per 100ms)', () => {
    const speed = notionSelectionScrollSpeed(1556);
    // 110: text drag 276.5px in 400ms. 40: text 1936px in 631ms, lasso 1144px in 379ms.
    // 16 (y 60 under the 44 bar): text 1890px in 443ms, lasso 1323px in 331ms.
    const measured: Array<[number, number]> = [[110, 69], [40, 304], [16, 413]];

    measured.forEach(([distance, per100]) => {
      expect(Math.abs(speed(distance) * 100 - per100) / per100, `${distance}px`).toBeLessThan(0.12);
    });
  });
});
