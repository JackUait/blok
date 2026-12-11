/**
 * The database column header menu's action glyphs (notion-live-8/80-menu-number.png):
 * Change type is a square loop of two arrows, Group is one rule over a row of
 * three filled squares, and Insert left / right push an arrow into a column bar.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowRightLine20, IconChangeType20, IconColumnInsertLeft20, IconColumnInsertRight20, IconGroup20 } from '../../../../src/components/icons';

import { subpaths } from './kin-geometry';

const svgOf = (markup: string): Element => {
  const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;

  return svg;
};

const paths = (markup: string): string[] => [...svgOf(markup).querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '');

interface Box { x: number; y: number; width: number; height: number }

const rects = (markup: string): Box[] => [...svgOf(markup).querySelectorAll('rect')].map((rect) => ({
  x: Number(rect.getAttribute('x')),
  y: Number(rect.getAttribute('y')),
  width: Number(rect.getAttribute('width')),
  height: Number(rect.getAttribute('height')),
}));

const STROKE = 1.25;

describe('column insert glyphs', () => {
  it('mirror each other across the canvas centre', () => {
    const [left] = rects(IconColumnInsertLeft20);
    const [right] = rects(IconColumnInsertRight20);

    expect(left.x + left.width / 2 + right.x + right.width / 2).toBe(20);
    expect(right.y).toBe(left.y);
    expect(right.height).toBe(left.height);
  });

  it('point the arrow into the bar, a stroke clear of it', () => {
    const [bar] = rects(IconColumnInsertLeft20);
    const tip = Number(/H(\d+(?:\.\d+)?)/.exec(paths(IconColumnInsertLeft20)[0])?.[1]);

    // The left bar's arrow tip sits to the bar's right, so the arrow points at it.
    expect(tip).toBeGreaterThan(bar.x + bar.width);
    expect(tip - (bar.x + bar.width) - STROKE).toBeGreaterThanOrEqual(STROKE);
  });

  it('use a bar as tall as the Keyline square frame (y 3.5 to 16.5)', () => {
    const [bar] = rects(IconColumnInsertLeft20);

    expect([bar.y, bar.y + bar.height]).toEqual([3.5, 16.5]);
  });
});

describe('group glyph', () => {
  const boxes = rects(IconGroup20).sort((a, b) => a.x - b.x);
  const rule = (paths(IconGroup20).join('').match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);
  const [ruleFrom = 0, ruleY = 0, ruleTo = 0] = rule;

  it('draws one rule over one row of three equal filled squares', () => {
    expect(boxes).toHaveLength(3);
    expect([...svgOf(IconGroup20).querySelectorAll('rect')].every((rect) => rect.getAttribute('fill') === 'currentColor')).toBe(true);
    expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
    expect(new Set(boxes.map((box) => `${box.width}x${box.height}`))).toEqual(new Set([`${boxes[0].width}x${boxes[0].width}`]));
    expect(paths(IconGroup20)).toHaveLength(1);
    // One horizontal rule: "M x y H x2".
    expect(rule).toHaveLength(3);
  });

  it('spaces the squares evenly, centred on x 10, at least the 16 gap of 1.5 apart', () => {
    const gaps = boxes.slice(1).map((box, i) => box.x - (boxes[i].x + boxes[i].width));
    const left = boxes[0].x;
    const right = boxes[2].x + boxes[2].width;

    expect(gaps[1]).toBe(gaps[0]);
    expect(gaps[0]).toBeGreaterThanOrEqual(1.5);
    expect((left + right) / 2).toBe(10);
  });

  it('runs the rule over the whole row of squares, a clear gap above them', () => {
    const left = boxes[0].x;
    const right = boxes[2].x + boxes[2].width;

    expect((ruleFrom + ruleTo) / 2).toBe(10);
    // The rule's ink ends within a quarter unit of the row's outer edges.
    expect(Math.abs(ruleFrom - STROKE / 2 - left)).toBeLessThanOrEqual(0.25);
    expect(Math.abs(ruleTo + STROKE / 2 - right)).toBeLessThanOrEqual(0.25);
    expect(boxes[0].y - (ruleY + STROKE / 2)).toBeGreaterThanOrEqual(1.5);
  });
});

describe('change type glyph', () => {
  it('draws two arrows whose tips sit on opposite sides of the loop', () => {
    // A head is a subpath of straight steps only (l or L); its tip is the middle point.
    const heads = paths(IconChangeType20)
      .flatMap((d) => d.match(/M[^M]+/g) ?? [])
      .filter((d) => /^M[^A-Za-z]+(?:[Ll][^A-Za-z]+)+$/.test(d))
      .map((d) => subpaths(d)[0].line);

    expect(heads).toHaveLength(2);
    heads.forEach((head) => expect(head).toHaveLength(3));
    const tips = heads.map((head) => head[1]);
    const [first = [], second = []] = tips;

    // Opposite sides: the tips are a half turn apart about the canvas centre.
    expect([(first[0] ?? 0) + (second[0] ?? 0), (first[1] ?? 0) + (second[1] ?? 0)]).toEqual([20, 20]);
  });

  it('stays inside the 3 to 17 content box', () => {
    const numbers = paths(IconChangeType20).join(' ').match(/M[\d.]+ [\d.]+/g) ?? [];

    for (const move of numbers) {
      const [x, y] = move.slice(1).split(' ').map(Number);

      expect(x).toBeGreaterThanOrEqual(3);
      expect(x).toBeLessThanOrEqual(17);
      expect(y).toBeGreaterThanOrEqual(3);
      expect(y).toBeLessThanOrEqual(17);
    }
  });
});

// notion-motion.md Round 29 §2, r29-wrapmenu.png: Unwrap is an arrow pointing right into a line (→|).
describe('unwrap glyph', () => {
  it('runs the shaft from 3.5 to 13 with the head at the tip, a stroke clear of the line at x 16.5', () => {
    const [shaft, line] = paths(IconArrowRightLine20);

    expect(line).toBe('M16.5 4v12');
    const ends = (d: string): number[] => (/M(\d+(?:\.\d+)?) 10H(\d+(?:\.\d+)?)/.exec(d) ?? []).slice(1).map(Number);
    const [tail, tip] = ends(shaft);
    const lineX = Number(/^M(\d+(?:\.\d+)?) /.exec(line)?.[1]);

    expect([tail, tip]).toEqual([3.5, 13]);
    // The head points right, at the tip, with 3.5 arms.
    const head = subpaths(shaft)[1]?.line ?? [];

    expect([head, [...head].reverse()]).toContainEqual([[tip - 3.5, 6.5], [tip, 10], [tip - 3.5, 13.5]]);
    // One stroke and more clear of the line.
    expect(lineX - tip).toBeGreaterThanOrEqual(2.25);
  });
});

