import { describe, expect, it } from 'vitest';
import { notionEdgeScrollSpeed } from '../../../../../../src/components/modules/drag/utils/AutoScroll';

/*
 * Notion's edge scroll (dnd-lab notion-part-blocks `block-drag-auto-scroll`):
 * band = max(20, 10% of the scroller size); per 1000/60 ms tick it moves
 * a + (3 * size / 60 - a) * min(o^2, 1), a = size / 600, o = (band - distance) / band.
 */
describe('notionEdgeScrollSpeed', () => {
  const tick = 1000 / 60;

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

  it('tops out at size / 26 per tick near the edge: Notion measured 328-372px per 100ms at 5px, 365-376 at 20px', () => {
    const speed = notionEdgeScrollSpeed(1556);

    expect(speed(0) * tick).toBeCloseTo(1556 / 26, 5);
    expect(speed(5) * 100).toBeLessThanOrEqual(372);
    expect(speed(5) * 100).toBeGreaterThanOrEqual(328);
  });

  it('stays in Notion\'s measured range on the lab\'s 1600px window', () => {
    const speed = notionEdgeScrollSpeed(1600);

    expect(speed(5) * 100).toBeLessThanOrEqual(372);
    expect(speed(5) * 100).toBeGreaterThanOrEqual(328);
    expect(speed(20) * 100).toBeGreaterThanOrEqual(365);
    expect(speed(20) * 100).toBeLessThanOrEqual(376);
  });

  it('keeps a 20px band on a small scroller', () => {
    const speed = notionEdgeScrollSpeed(100);

    expect(speed(19)).toBeGreaterThan(0);
    expect(speed(20)).toBe(0);
  });
});
