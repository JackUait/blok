import { describe, expect, it } from 'vitest';
import { cornersPath, freeCornersPath, shapeGlyph } from '../../../../../src/tools/image/darkroom/shape-glyph';

describe('shape glyphs', () => {
  it('draws on the 20 canvas with the house 1.25 round line and its own stroke', () => {
    const svg = shapeGlyph('rect', 1, false);

    expect(svg).toContain('viewBox="0 0 20 20"');
    expect(svg).toContain('width="20"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('stroke-width="1.25"');
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('aria-hidden="true"');
  });

  it('1:1 is the house square', () => {
    expect(shapeGlyph('rect', 1, false)).toContain('<rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/>');
  });

  it('4:3 and 16:9 are 14 wide and centred', () => {
    expect(shapeGlyph('rect', 4 / 3, false)).toContain('<rect x="3" y="4.75" width="14" height="10.5" rx="2.5"/>');
    expect(shapeGlyph('rect', 16 / 9, false)).toContain('<rect x="3" y="6" width="14" height="8" rx="2.5"/>');
  });

  it('a portrait ratio stands the same drawing up', () => {
    expect(shapeGlyph('rect', 4 / 3, true)).toContain('<rect x="4.75" y="3" width="10.5" height="14" rx="2.5"/>');
    expect(shapeGlyph('rect', 16 / 9, true)).toContain('<rect x="6" y="3" width="8" height="14" rx="2.5"/>');
  });

  it('circle and oval are the house circle and a 14 by 10 oval', () => {
    expect(shapeGlyph('circle', 1, false)).toContain('<circle cx="10" cy="10" r="7"/>');
    expect(shapeGlyph('ellipse', null, false)).toContain('<ellipse cx="10" cy="10" rx="7" ry="5"/>');
  });

  it('free is four corners of a frame, marked so it can be redrawn live', () => {
    const svg = shapeGlyph('rect', null, false);

    expect(svg).toContain('data-role="shape-free"');
    expect(svg).toContain(`d="${cornersPath(14, 11)}"`);
  });

  it('the corners are four separate strokes on the frame, centred on the canvas', () => {
    const d = cornersPath(14, 11);

    expect(d.match(/M/g)).toHaveLength(4);
    expect(d.startsWith('M3 ')).toBe(true);
    expect(d).toContain('a2.5 2.5 0 0 1 2.5-2.5');
    expect(d.split('M')[3].startsWith('17 ')).toBe(true);
  });

  it('the live corners take the crop\'s shape: wide, tall, and never thinner than 5.5', () => {
    expect(freeCornersPath(2)).toBe(cornersPath(14, 7));
    expect(freeCornersPath(0.5)).toBe(cornersPath(7, 14));
    expect(freeCornersPath(1)).toBe(cornersPath(14, 14));
    expect(freeCornersPath(10)).toBe(cornersPath(14, 5.5));
    expect(freeCornersPath(0.01)).toBe(cornersPath(5.5, 14));
  });

  it('a shape with no measurable aspect falls back to the resting frame', () => {
    expect(freeCornersPath(Number.NaN)).toBe(cornersPath(14, 11));
    expect(freeCornersPath(0)).toBe(cornersPath(14, 11));
  });

  it('a narrow frame keeps its corners apart: the arms shrink before they touch', () => {
    const d = cornersPath(14, 5.5);

    expect(d).not.toContain('NaN');
    // 5.5 tall leaves no room for 2.5 corners; the radius gives way first.
    expect(d).toContain('a1.5 1.5');
  });
});
