/**
 * Clear contents: a cross inside the standard Keyline circle.
 */
import { describe, expect, it } from 'vitest';

import { IconClearContents20, IconClearContentsFilled20 } from '../../../../src/components/icons';

const svg = (markup: string): SVGSVGElement => {
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('svg');

  if (root === null) throw new Error('no svg');

  return root;
};

describe('IconClearContents20', () => {
  it('draws the standard circle', () => {
    const circle = svg(IconClearContents20).querySelector('circle');

    expect([circle?.getAttribute('cx'), circle?.getAttribute('cy'), circle?.getAttribute('r')]).toEqual(['10', '10', '7']);
  });

  it('centers a cross that keeps one stroke of clear space from the circle', () => {
    const d = svg(IconClearContents20).querySelector('path')?.getAttribute('d') ?? '';
    const arm = '([\\d.]+) ([\\d.]+)l(-?[\\d.]+) ?(-?[\\d.]+)';
    const n = (d.match(new RegExp(`^M${arm}M${arm}$`)) ?? []).slice(1).map(Number);

    expect(n).toHaveLength(8);

    // Each arm is a start point and a relative step.
    const [x1, y1, dx1, dy1, x3, y3, dx2, dy2] = n;
    const [x2, y2, x4, y4] = [x1 + dx1, y1 + dy1, x3 + dx2, y3 + dy2];

    expect([x1 + x2, y1 + y2, x3 + x4, y3 + y4]).toEqual([20, 20, 20, 20]);

    const reach = Math.hypot(x2 - 10, y2 - 10);

    // 7 radius - reach must leave at least 2.25 (centre to centre) to the ring.
    expect(7 - reach).toBeGreaterThanOrEqual(2.25);
  });

  it('has a solid twin: the outline\'s outer disc with a cross cut out of it', () => {
    const path = svg(IconClearContentsFilled20).querySelector('path');
    const d = path?.getAttribute('d') ?? '';

    expect(path?.getAttribute('fill')).toBe('currentColor');
    expect(path?.getAttribute('fill-rule')).toBe('evenodd');
    // 7 radius + half the 1.25 stroke: the same size as the outline icon.
    expect(d.startsWith('M2.375 10a7.625 7.625 0 1 0 15.25 0a7.625 7.625 0 1 0 -15.25 0Z')).toBe(true);
    // The cut-out arms end round, like the outline's round caps.
    expect(d.match(/A\.625 \.625 0 0 1/g)).toHaveLength(4);
    expect(d.match(/L/g)).toHaveLength(7);
  });
});
