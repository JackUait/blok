/**
 * Clear contents: a cross inside the standard Keyline circle.
 */
import { describe, expect, it } from 'vitest';

import { IconClearContents, IconClearContentsFilled } from '../../../../src/components/icons';

const svg = (markup: string): SVGSVGElement => {
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('svg');

  if (root === null) throw new Error('no svg');

  return root;
};

describe('IconClearContents', () => {
  it('draws the standard circle', () => {
    const circle = svg(IconClearContents).querySelector('circle');

    expect([circle?.getAttribute('cx'), circle?.getAttribute('cy'), circle?.getAttribute('r')]).toEqual(['10', '10', '7']);
  });

  it('centers a cross that keeps one stroke of clear space from the circle', () => {
    const d = svg(IconClearContents).querySelector('path')?.getAttribute('d') ?? '';
    const n = [...d.matchAll(/-?(?:\d*\.)?\d+/g)].map((m) => Number(m[0]));
    // M x1 y1 L x2 y2 M x3 y3 L x4 y4
    const [x1, y1, x2, y2, x3, y3, x4, y4] = n;

    expect([x1 + x2, y1 + y2, x3 + x4, y3 + y4]).toEqual([20, 20, 20, 20]);

    const reach = Math.hypot(x2 - 10, y2 - 10);

    // 7 radius - reach must leave at least 2.25 (centre to centre) to the ring.
    expect(7 - reach).toBeGreaterThanOrEqual(2.25);
  });

  it('has a solid twin: the outline\'s outer disc with a cross cut out of it', () => {
    const path = svg(IconClearContentsFilled).querySelector('path');
    const d = path?.getAttribute('d') ?? '';

    expect(path?.getAttribute('fill')).toBe('currentColor');
    expect(path?.getAttribute('fill-rule')).toBe('evenodd');
    // 7 radius + half the 1.25 stroke: the same size as the outline icon.
    expect(d.startsWith('M2.375 10a7.625 7.625 0 1 0 15.25 0a7.625 7.625 0 1 0 -15.25 0Z')).toBe(true);
    expect(d.match(/L/g)).toHaveLength(11);
  });
});
