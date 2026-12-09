import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Icons from '../../../../src/components/icons';

const ROWS = ['Top', 'Middle', 'Bottom'] as const;
const COLUMNS = ['Left', 'Center', 'Right'] as const;

interface Bar {
  x: number;
  y: number;
  length: number;
}

interface Drawing {
  frame: string;
  bars: Bar[];
}

const icon = (name: string): string => {
  const value = (Icons as Record<string, unknown>)[name];

  if (typeof value !== 'string') {
    throw new Error(`${name} is not an icon string`);
  }

  return value;
};

const drawingOf = (markup: string): Drawing => {
  const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('svg');
  const frame = svg?.querySelector('rect');
  const path = svg?.querySelector('path');

  if (!svg || !frame || !path || svg.children.length !== 2) {
    throw new Error('Expected one frame rect and one bar path');
  }

  const d = path.getAttribute('d') ?? '';
  const bars = [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)/g)].map(([, x, y, length]) => ({
    x: Number(x),
    y: Number(y),
    length: Number(length),
  }));

  // The path holds nothing but the bars.
  expect(d.replace(/M-?[\d.]+ -?[\d.]+h-?[\d.]+/g, '')).toBe('');

  return { frame: frame.outerHTML, bars };
};

const cases = [
  // Frame [x, size]; gap = the size's minimum centre-to-centre gap.
  { size: 20, frame: { x: 3.5, size: 13, rx: 2.5 }, centre: 10, gap: 2.25 },
  { size: 16, frame: { x: 2.5, size: 11, rx: 2 }, centre: 8, gap: 2.75 },
];

describe.each(cases)('cell alignment icons at $size', ({ size, frame, centre, gap }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const load = (): Drawing[][] => ROWS.map(row => COLUMNS.map(column => drawingOf(icon(`IconCell${row}${column}${size}`))));
  const near = frame.x;
  const far = frame.x + frame.size;

  it('all nine share one frame: the Keyline square', () => {
    const all = load().flat();
    const rect = new DOMParser()
      .parseFromString(icon(`IconCellTopLeft${size}`), 'image/svg+xml')
      .querySelector('rect');

    expect([rect?.getAttribute('x'), rect?.getAttribute('y'), rect?.getAttribute('width'), rect?.getAttribute('height'), rect?.getAttribute('rx')].map(Number))
      .toEqual([frame.x, frame.x, frame.size, frame.size, frame.rx]);
    expect(new Set(all.map(drawing => drawing.frame)).size).toBe(1);
  });

  it('all nine share one two-line mark: a longer line over a shorter one', () => {
    const all = load().flat();
    const lengths = all.map(drawing => drawing.bars.map(bar => bar.length).join(','));

    expect(new Set(lengths).size).toBe(1);
    expect(all[0].bars).toHaveLength(2);
    expect(all[0].bars[0].length).toBeGreaterThan(all[0].bars[1].length);
    expect(new Set(all.map(drawing => drawing.bars[1].y - drawing.bars[0].y)).size).toBe(1);
  });

  it('places the mark on a 3x3 grid: rows set y, columns set x', () => {
    const drawings = load();

    for (const [r, row] of drawings.entries()) {
      // A row shares its y; left starts, center centres, right ends.
      expect(new Set(row.map(drawing => drawing.bars[0].y)).size).toBe(1);
      for (const [b] of row[0].bars.entries()) {
        expect(row[0].bars[b].x).toBe(drawings[0][0].bars[b].x);
        expect(row[1].bars[b].x + row[1].bars[b].length / 2).toBe(centre);
        expect(row[2].bars[b].x + row[2].bars[b].length).toBe(drawings[0][2].bars[b].x + drawings[0][2].bars[b].length);
      }
      if (r > 0) {
        expect(row[0].bars[0].y).toBeGreaterThan(drawings[r - 1][0].bars[0].y);
      }
    }

    const left = drawings[0][0].bars[0].x;
    const right = drawings[0][2].bars[0].x + drawings[0][2].bars[0].length;

    expect(left).toBeLessThan(drawings[0][1].bars[0].x);
    expect(drawings[0][1].bars[0].x).toBeLessThan(drawings[0][2].bars[0].x);
    expect(left - near).toBe(far - right);

    const top = drawings[0][0].bars[0].y;
    const bottom = drawings[2][0].bars[1].y;

    expect(top - near).toBe(far - bottom);
    expect((drawings[1][0].bars[0].y + drawings[1][0].bars[1].y) / 2).toBe(centre);
  });

  it('keeps every line a full gap clear of the frame and of each other', () => {
    for (const { bars } of load().flat()) {
      for (const bar of bars) {
        expect(bar.x - near).toBeGreaterThanOrEqual(gap);
        expect(far - (bar.x + bar.length)).toBeGreaterThanOrEqual(gap);
        expect(bar.y - near).toBeGreaterThanOrEqual(gap);
        expect(far - bar.y).toBeGreaterThanOrEqual(gap);
      }
      expect(bars[1].y - bars[0].y).toBeGreaterThanOrEqual(gap);
    }
  });

  it('snaps every coordinate to the 0.25 grid', () => {
    for (const { bars } of load().flat()) {
      for (const value of bars.flatMap(bar => [bar.x, bar.y, bar.length])) {
        expect(Number.isInteger(value * 4)).toBe(true);
      }
    }
  });
});
