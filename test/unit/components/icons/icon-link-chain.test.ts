import { describe, it, expect } from 'vitest';
import { IconLink16, IconLink20 } from '../../../../src/components/icons';

interface Hook {
  radius: number;
  legs: number[];
}

const pathData = (svg: string): string => /d="([^"]+)"/.exec(svg)?.[1] ?? '';

const numbers = (text: string): number[] => (text.match(/-?\d*\.?\d+/g) ?? []).map(Number);

/** Reads each "M leg L arc-start A r r … arc-end L leg" hook out of the path. */
const hooks = (svg: string): Hook[] =>
  pathData(svg)
    .split('M')
    .filter((part) => part.includes('A'))
    .map((part) => {
      const [x0, y0, x1, y1, radius, , , , , x2, y2, x3, y3] = numbers(part);

      return { radius, legs: [Math.hypot(x1 - x0, y1 - y0), Math.hypot(x3 - x2, y3 - y2)] };
    });

const barLength = (svg: string): number => {
  const bar = pathData(svg).split('M').find((part) => part.length > 0 && !part.includes('A')) ?? '';
  const [x0, y0, x1, y1] = numbers(bar);

  return Math.hypot(x1 - x0, y1 - y0);
};

// IconLink20 is fitted to a 2x screenshot of the reference menu row: hooks of
// radius 3.43 whose sides run 2.46 along the diagonal, and a 7.58 bar.
describe('IconLink20 matches the reference drawing', () => {
  it('has the measured hook radius, leg length and bar length', () => {
    const found = hooks(IconLink20);

    expect(found).toHaveLength(2);
    found.forEach((hook) => {
      expect(hook.radius).toBeCloseTo(3.43, 2);
      hook.legs.forEach((leg) => expect(Math.abs(leg - 2.46)).toBeLessThan(0.02));
    });
    expect(Math.abs(barLength(IconLink20) - 7.58)).toBeLessThan(0.02);
  });
});

describe('the link icon is a slim chain link', () => {
  it.each([
    ['IconLink20', IconLink20, 3.25, 3.75, 2.25, 7.25],
    ['IconLink16', IconLink16, 2.6, 3, 1.5, 6],
  ])('%s has two narrow hooks with long legs and a long bar', (_name, svg, minRadius, maxRadius, minLeg, minBar) => {
    const found = hooks(svg);

    expect(found).toHaveLength(2);
    found.forEach((hook) => {
      expect(hook.radius).toBeGreaterThanOrEqual(minRadius);
      expect(hook.radius).toBeLessThanOrEqual(maxRadius);
      hook.legs.forEach((leg) => expect(leg).toBeGreaterThanOrEqual(minLeg));
    });
    expect(barLength(svg)).toBeGreaterThanOrEqual(minBar);
  });
});
