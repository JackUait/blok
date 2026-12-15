import { describe, expect, it } from 'vitest';
import { IconDisclosure16, IconDisclosure20 } from '../../../../src/components/icons';
import { renderToggleHeadingPreview } from '../../../../src/tools/header/preview';
import { renderTogglePreview } from '../../../../src/tools/toggle/preview';

const pathOf = (icon: string): SVGPathElement => {
  const path = new DOMParser().parseFromString(icon, 'image/svg+xml').querySelector('path');

  if (path === null) {
    throw new Error('Missing path');
  }

  return path;
};

// The triangles are written as three absolute corners: M x y L x y L x y Z.
const cornersOf = (icon: string): number[][] => {
  const numbers = (pathOf(icon).getAttribute('d') ?? '').match(/-?\d*\.?\d+/g)?.map(Number) ?? [];

  return [numbers.slice(0, 2), numbers.slice(2, 4), numbers.slice(4, 6)];
};

describe.each([
  ['IconDisclosure20', IconDisclosure20, 20, 9.2, 10.676],
  ['IconDisclosure16', IconDisclosure16, 16, 7.111, 8.292],
])('%s', (_name, icon, canvas, width, height) => {
  it('is one triangle pointing right, its tip on the middle line', () => {
    const [top, tip, bottom] = cornersOf(icon);

    expect(pathOf(icon).getAttribute('d')).toMatch(/^M[\d. ]+L[\d. ]+L[\d. ]+Z$/);
    expect(top[0]).toBe(bottom[0]);
    expect(tip[0] - top[0]).toBeCloseTo(width, 3);
    expect(bottom[1] - top[1]).toBeCloseTo(height, 3);
    expect(tip[1]).toBe(canvas / 2);
    expect((top[1] + bottom[1]) / 2).toBe(canvas / 2);
  });

  // The empty toggle hollows it with CSS, so fill and stroke must both be the text ink.
  it('is filled and stroked in the text ink at the family weight', () => {
    const path = pathOf(icon);

    expect(path.getAttribute('fill')).toBe('currentColor');
    expect(path.getAttribute('stroke')).toBe('currentColor');
    expect(path.getAttribute('stroke-width')).toBe('1.25');
    expect(path.getAttribute('stroke-linejoin')).toBe('round');
  });
});

// Notion's toggle caret, measured closed: ink 8.361 wide, 9.541 tall, centred
// on the line and 0.381 px past the box centre toward the tip. The 1.25 round
// line adds 0.625 on every side, so the ink is the corners plus 1.25.
describe('IconDisclosure16 matches Notion\'s caret', () => {
  const [top, tip, bottom] = cornersOf(IconDisclosure16);
  const line = 1.25;

  it('has Notion\'s ink size', () => {
    expect(tip[0] - top[0] + line).toBeCloseTo(8.361, 2);
    expect(bottom[1] - top[1] + line).toBeCloseTo(9.541, 2);
  });

  it('sits where Notion\'s sits in its box', () => {
    expect((top[0] - line / 2 + tip[0] + line / 2) / 2 - 8).toBeCloseTo(0.381, 2);
  });
});

describe('disclosure triangle users', () => {
  it('the 16 is the 20 with the same proportions', () => {
    const ratio = (icon: string): number => {
      const [top, tip, bottom] = cornersOf(icon);

      return (tip[0] - top[0]) / (bottom[1] - top[1]);
    };

    expect(Math.abs(ratio(IconDisclosure16) - ratio(IconDisclosure20))).toBeLessThan(0.02);
  });

  it.each([
    ['toggle list', (): HTMLElement => renderTogglePreview()],
    ['toggle heading', (): HTMLElement => renderToggleHeadingPreview(2)],
  ])('the %s toolbox preview draws the same triangle as the block', (_name, render) => {
    const paths = Array.from(render().querySelectorAll('svg path')).map((path) => path.getAttribute('d'));

    expect(paths).toContain(pathOf(IconDisclosure20).getAttribute('d'));
  });
});
