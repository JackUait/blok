import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IconAnnotation20, IconInfo20, IconMessage20, IconUnderline20 } from '../../../../src/components/icons';

const svgOf = (icon: string): SVGSVGElement => {
  const doc = new DOMParser().parseFromString(icon, 'image/svg+xml');
  const svg = doc.querySelector('svg');

  if (svg === null || doc.querySelector('parsererror') !== null) {
    throw new Error('invalid svg');
  }

  return svg;
};

const num = (el: Element | null | undefined, attr: string): number => Number(el?.getAttribute(attr));

describe('IconAnnotation20', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not the comment bubble', () => {
    expect(IconAnnotation20).not.toBe(IconMessage20);
    expect(svgOf(IconAnnotation20).querySelector('rect')).not.toBeNull();
  });

  // The card spans the standard panel width with the panel radius.
  it('draws the card on the standard panel width and radius', () => {
    const card = svgOf(IconAnnotation20).querySelector('rect');

    expect([num(card, 'x'), num(card, 'width'), num(card, 'rx')]).toEqual([3, 14, 2.5]);
  });

  // The dotted word uses the (i) dot and sits one grid snap inside Underline's rule.
  it('draws the dotted word as evenly spaced dots, centred, one snap inside the underline rule', () => {
    const svg = svgOf(IconAnnotation20);
    const dots = [...svg.querySelectorAll('circle')];
    const infoDot = [...svgOf(IconInfo20).querySelectorAll('circle')].find((c) => c.getAttribute('fill') === 'currentColor');
    const rule = svgOf(IconUnderline20).querySelectorAll('path')[1].getAttribute('d') ?? '';
    const [ruleStart, ruleRun] = (rule.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter((_n, i) => i !== 1);
    // The rule may end with a relative h or an absolute H.
    const ruleEnd = rule.includes('H') ? ruleRun : ruleStart + ruleRun;
    const xs = dots.map((d) => num(d, 'cx'));
    const steps = xs.slice(1).map((x, i) => x - xs[i]);

    expect(dots.length).toBeGreaterThanOrEqual(3);
    expect(new Set(dots.map((d) => d.getAttribute('cy'))).size).toBe(1);
    expect(new Set(dots.map((d) => d.getAttribute('r')))).toEqual(new Set([infoDot?.getAttribute('r')]));
    expect([xs[0], xs[xs.length - 1]]).toEqual([ruleStart + 0.25, ruleEnd - 0.25]);
    expect(xs[0] + xs[xs.length - 1]).toBe(20);
    steps.forEach((step) => expect(step).toBe(steps[0]));
    // Neighbouring dots stay one stroke apart, so the row reads as dots at 16 px.
    expect(steps[0] - 2 * num(dots[0], 'r')).toBeGreaterThanOrEqual(1.25);
  });

  it('keeps one stroke of clear space between the card and the dots', () => {
    const svg = svgOf(IconAnnotation20);
    const card = svg.querySelector('rect');
    const dot = svg.querySelector('circle');
    const cardInkBottom = num(card, 'y') + num(card, 'height') + num(card, 'stroke-width') / 2;
    const dotInkTop = num(dot, 'cy') - num(dot, 'r');

    expect(dotInkTop - cardInkBottom).toBeGreaterThanOrEqual(1.25);
  });
});
