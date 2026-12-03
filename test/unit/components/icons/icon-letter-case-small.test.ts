/**
 * The small "Aa" sits next to the small arrows, so it is as tall as one.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUpSmall16, IconArrowUpSmall20, IconLetterCaseSmall16, IconLetterCaseSmall20 } from '../../../../src/components/icons';

const svgOf = (markup: string): Document => new DOMParser().parseFromString(markup, 'image/svg+xml');

const numbersOf = (d: string | null | undefined): number[] => (d?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

/** The drawing's parts, read from "M foot L apex l step M bar h width", a circle, and "M stem v height". */
const partsOf = (markup: string) => {
  const [letter, stem] = [...svgOf(markup).querySelectorAll('path')];
  const circle = svgOf(markup).querySelector('circle');
  const [footX = 0, footY = 0, apexX = 0, apexY = 0, stepX = 0, stepY = 0, barX = 0, barY = 0, barWidth = 0] = numbersOf(letter?.getAttribute('d'));
  const [stemX = 0, stemTop = 0, stemHeight = 0] = numbersOf(stem?.getAttribute('d'));

  return {
    left: footX,
    cap: apexY,
    apexX,
    baseline: footY,
    rightFoot: [apexX + stepX, apexY + stepY],
    bar: [barX, barX + barWidth, barY],
    cx: Number(circle?.getAttribute('cx')),
    cy: Number(circle?.getAttribute('cy')),
    r: Number(circle?.getAttribute('r')),
    stemX,
    stemTop,
    stemBottom: stemTop + stemHeight,
  };
};

/** Top and bottom of the small arrow: "M x bottom V top" on 20, "M x bottom v -height" on 16. */
const arrowSpan = (markup: string): [number, number] => {
  const d = svgOf(markup).querySelector('path')?.getAttribute('d') ?? '';
  const [, bottom = 0, third = 0] = numbersOf(d);

  return /^M[\d. ]+V/.test(d) ? [third, bottom] : [bottom + third, bottom];
};

describe.each([
  { size: 20, icon: IconLetterCaseSmall20, arrow: IconArrowUpSmall20, clear: 2.25 },
  { size: 16, icon: IconLetterCaseSmall16, arrow: IconArrowUpSmall16, clear: 2.75 },
])('IconLetterCaseSmall$size', ({ size, icon, arrow, clear }) => {
  const p = partsOf(icon);

  it('stands exactly as tall as the small arrow it sits beside', () => {
    expect([p.cap, p.baseline]).toEqual(arrowSpan(arrow));
  });

  it('sits on the centre of its canvas', () => {
    expect((p.left + p.stemX) / 2).toBe(size / 2);
    expect((p.cap + p.baseline) / 2).toBe(size / 2);
  });

  it('draws a symmetric A with a level bar that stays between its legs', () => {
    const legAt = (y: number): number => (p.apexX - p.left) * (y - p.cap) / (p.baseline - p.cap);
    const [barLeft = 0, barRight = 0, barY = 0] = p.bar;

    expect(p.rightFoot).toEqual([2 * p.apexX - p.left, p.baseline]);
    expect(barLeft).toBeGreaterThanOrEqual(p.apexX - legAt(barY));
    expect(barRight).toBeLessThanOrEqual(p.apexX + legAt(barY));
    expect(barLeft + barRight).toBe(2 * p.apexX);
  });

  it('sits the a on the baseline, its stem on the bowl\'s right edge', () => {
    expect(p.cy + p.r).toBe(p.baseline);
    expect(p.stemX).toBe(p.cx + p.r);
    expect([p.stemTop, p.stemBottom]).toEqual([p.cy - p.r, p.baseline]);
  });

  it('keeps clear air between the A and the a', () => {
    const [footX = 0, footY = 0] = p.rightFoot;

    expect(Math.hypot(p.cx - footX, p.cy - footY) - p.r).toBeGreaterThanOrEqual(clear);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(icon.match(/stroke-width="1\.25"/g)).toHaveLength(3);
    expect(icon).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
