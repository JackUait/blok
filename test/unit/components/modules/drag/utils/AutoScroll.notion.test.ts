import { describe, expect, it } from 'vitest';
import { notionEdgeScrollSpeed } from '../../../../../../src/components/modules/drag/utils/AutoScroll';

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

  it('keeps a 20px band on a small scroller', () => {
    const speed = notionEdgeScrollSpeed(100);

    expect(speed(19)).toBeGreaterThan(0);
    expect(speed(20)).toBe(0);
  });
});
