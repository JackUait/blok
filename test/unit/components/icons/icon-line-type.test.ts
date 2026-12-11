import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IconBold20, IconItalic20, IconUnderline20, IconClearFormat20, IconStrikethrough20,
  IconH120, IconH220, IconH320, IconH420, IconH520, IconH620,
  IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620,
  IconListBulleted20, IconListNumbered20, IconListChecklist20, IconToggleList20,
  IconQuote20, IconTextSizeSmall20, IconTextSizeLarge20, IconSuperscript20, IconSubscript20,
} from '../../../../src/components/icons';

type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Pen = { at: Point; start: Point; control: Point | null };

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, A: 7, Z: 0 };
const SAMPLES = 64;

const sweepTurn = (raw: number, sweep: boolean): number => {
  if (sweep && raw < 0) {
    return raw + 2 * Math.PI;
  }
  if (!sweep && raw > 0) {
    return raw - 2 * Math.PI;
  }

  return raw;
};

// Arcs here never rotate, so the x-axis-rotation argument is ignored.
const arcPoints = (from: Point, to: Point, rx: number, ry: number, large: boolean, sweep: boolean): Point[] => {
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const grow = Math.max(1, Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry)));
  const a = rx * grow;
  const b = ry * grow;
  const spread = Math.max(0, a * a * b * b - a * a * dy * dy - b * b * dx * dx) / (a * a * dy * dy + b * b * dx * dx);
  const k = (large === sweep ? -1 : 1) * Math.sqrt(spread);
  const cx = (k * a * dy) / b + (from.x + to.x) / 2;
  const cy = (-k * b * dx) / a + (from.y + to.y) / 2;
  const start = Math.atan2((from.y - cy) / b, (from.x - cx) / a);
  const turn = sweepTurn(Math.atan2((to.y - cy) / b, (to.x - cx) / a) - start, sweep);

  return Array.from({ length: SAMPLES + 1 }, (_, i) => ({
    x: cx + a * Math.cos(start + (turn * i) / SAMPLES),
    y: cy + b * Math.sin(start + (turn * i) / SAMPLES),
  }));
};

const cubicPoints = (p0: Point, p1: Point, p2: Point, p3: Point): Point[] =>
  Array.from({ length: SAMPLES }, (_, i) => {
    const t = (i + 1) / SAMPLES;
    const u = 1 - t;

    return {
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    };
  });

const lineEnd = (command: string, origin: Point, at: Point, v: number[]): Point => {
  if (command === 'H') {
    return { x: origin.x + v[0], y: at.y };
  }
  if (command === 'V') {
    return { x: at.x, y: origin.y + v[0] };
  }

  return { x: origin.x + v[0], y: origin.y + v[1] };
};

// Points one segment adds; moves the pen to the segment's end.
const segmentPoints = (pen: Pen, letter: string, v: number[], first: boolean): Point[] => {
  const command = letter.toUpperCase();
  const from = pen.at;
  const origin = letter === command ? { x: 0, y: 0 } : from;
  const abs = (x: number, y: number): Point => ({ x: origin.x + x, y: origin.y + y });

  if (command === 'C' || command === 'S') {
    const reflected = pen.control === null ? from : { x: 2 * from.x - pen.control.x, y: 2 * from.y - pen.control.y };
    const head = command === 'C' ? abs(v[0], v[1]) : reflected;
    const rest = command === 'C' ? v.slice(2) : v;
    const second = abs(rest[0], rest[1]);
    const end = abs(rest[2], rest[3]);

    Object.assign(pen, { at: end, control: second });

    return cubicPoints(from, head, second, end);
  }
  if (command === 'A') {
    const end = abs(v[5], v[6]);

    Object.assign(pen, { at: end, control: null });

    return arcPoints(from, end, v[0], v[1], v[3] === 1, v[4] === 1);
  }

  const end = lineEnd(command, origin, from, v);

  Object.assign(pen, { at: end, control: null, start: command === 'M' && first ? end : pen.start });

  return [end];
};

// Absolute points along the centreline: line vertices as drawn, curves and arcs sampled.
const inkOf = (d: string): Point[] => {
  const pen: Pen = { at: { x: 0, y: 0 }, start: { x: 0, y: 0 }, control: null };

  return Array.from(d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)).flatMap(([, letter, args]) => {
    const arity = ARITY[letter.toUpperCase()];
    const values = (args.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);

    if (arity === undefined) {
      throw new Error(`unsupported path command ${letter}`);
    }
    if (arity === 0) {
      Object.assign(pen, { at: pen.start, control: null });

      return [pen.at];
    }

    return Array.from({ length: Math.ceil(values.length / arity) }, (_, i) =>
      segmentPoints(pen, letter, values.slice(i * arity, (i + 1) * arity), i === 0)).flat();
  });
};

const boxOf = (points: Point[]): Box => {
  if (points.length === 0) {
    throw new Error('no points to measure');
  }

  return {
    left: Math.min(...points.map(p => p.x)),
    top: Math.min(...points.map(p => p.y)),
    right: Math.max(...points.map(p => p.x)),
    bottom: Math.max(...points.map(p => p.y)),
  };
};

// Keyline coordinates snap to 0.25, so a scaled copy may miss by up to one step.
const SNAP = 0.25;
const CAP = 4;
const BASELINE = 16;
// Lone letters fill the box; the heading H and the digits keep the shorter band.
const LETTER_CAP = 3.5;
const LETTER_BASELINE = 16.5;
const H = 'M3.5 4v12M9.5 4v12M3.5 10h6';

const pathsOf = (icon: string): SVGPathElement[] =>
  Array.from(new DOMParser().parseFromString(icon, 'image/svg+xml').querySelectorAll('path'));

const pathOf = (icon: string, index = 0): string => {
  const path = pathsOf(icon)[index]?.getAttribute('d');

  if (path === undefined || path === null) {
    throw new Error('Missing icon path');
  }

  return path;
};

const rulesOf = (icon: string): string => {
  const rules = pathsOf(icon).find(path => path.getAttribute('fill') === null && /^M[\d.]+ [\d.]+h[\d.]+M/.test(path.getAttribute('d') ?? ''));

  return rules?.getAttribute('d') ?? '';
};

const headings = [IconH120, IconH220, IconH320, IconH420, IconH520, IconH620];
const toggles = [IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620];

describe('Blok Line type family', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses the Keyline B with one spine and a middle bar drawn once', () => {
    const d = pathOf(IconBold20);

    expect(d).toBe('M6 9.5h4.5a3.5 3.5 0 0 1 0 7H6V3.5h4a3 3 0 0 1 0 6');
    expect(d.match(/[vV]/g)).toHaveLength(1);
    expect(d).not.toMatch(/[zZ]/);
  });

  it('draws all six heading levels on the one Keyline H with the house digit weight', () => {
    expect(pathOf(IconH120, 1)).toBe('M13.5 11l2.75-2.25V16');
    expect(pathOf(IconH220, 1)).toBe('M12.75 10.75a2 2 0 0 1 4 0c0 1.5-1.5 2.5-4 5.25h4.25');
    expect(pathOf(IconH320, 1)).toBe('M13.1 9.57a1.62 1.62 0 1 1 1.4 2.43a2 2 0 1 1-1.75 3');

    for (const icon of headings) {
      expect(pathOf(icon)).toBe(H);
      expect(pathsOf(icon)[1]?.getAttribute('stroke-width')).toBe('1.25');
    }
  });

  it('draws every toggle heading as the same triangle and H on the heading cap and baseline, at the house digit weight', () => {
    for (const icon of toggles) {
      const h = boxOf(inkOf(pathOf(icon, 1)));

      expect(pathOf(icon)).toBe(pathOf(IconToggleH120));
      expect(pathOf(icon, 1)).toBe(pathOf(IconToggleH120, 1));
      expect([h.top, h.bottom]).toStrictEqual([CAP, BASELINE]);
      expect(pathsOf(icon).at(-1)?.getAttribute('stroke-width')).toBe('1.25');
    }
  });

  it('uses the same cap and baseline for every inline letter', () => {
    expect(pathOf(IconItalic20)).toBe('M8.75 3.5h6M5.25 16.5h6M11.75 3.5l-3.5 13');

    for (const icon of [IconBold20, IconItalic20, IconUnderline20, IconClearFormat20]) {
      const box = boxOf(pathsOf(icon).flatMap(path => inkOf(path.getAttribute('d') ?? '')));

      expect([box.top, box.bottom]).toStrictEqual([LETTER_CAP, LETTER_BASELINE]);
    }
  });

  it('keeps the S on the letterform cap and baseline around its centered strike', () => {
    const all = pathsOf(IconStrikethrough20);

    expect(all).toHaveLength(3);
    expect(pathOf(IconStrikethrough20)).toBe('M3.5 10h13');
    expect(boxOf(inkOf(pathOf(IconStrikethrough20, 1))).top).toBeCloseTo(LETTER_CAP, 10);
    expect(boxOf(inkOf(pathOf(IconStrikethrough20, 2))).bottom).toBeCloseTo(LETTER_BASELINE, 10);
  });

  it.each([
    ['bulleted', IconListBulleted20],
    ['checklist', IconListChecklist20],
    ['numbered', IconListNumbered20],
    ['toggle', IconToggleList20],
  ])('%s list shares the same two rows as its 16', (_name, icon) => {
    const points = inkOf(rulesOf(icon));

    expect(points.map(p => p.y)).toStrictEqual([5.75, 5.75, 14.25, 14.25]);
    expect(points.map(p => p.x)).toStrictEqual([10, 16.5, 10, 16.5]);
  });

  it('uses the two Keyline numbered markers at the house weight', () => {
    expect(pathOf(IconListNumbered20, 1)).toBe('M4 4.25 5.75 3v5.5M3.5 13.25a1.75 1.75 0 0 1 3.5 0c0 1.3-1.3 2.1-3.5 3.75h3.5');
    expect(pathsOf(IconListNumbered20)[1]?.getAttribute('stroke-width')).toBe('1.25');
  });

  it('centers the two bullets beside their rows without crowding the text', () => {
    const doc = new DOMParser().parseFromString(IconListBulleted20, 'image/svg+xml');
    const bullets = Array.from(doc.querySelectorAll('circle'));
    const rows = inkOf(rulesOf(IconListBulleted20));

    expect(bullets).toHaveLength(2);
    expect(bullets.map((bullet) => Number(bullet.getAttribute('cy')))).toEqual([rows[0].y, rows[2].y]);

    for (const bullet of bullets) {
      const right = Number(bullet.getAttribute('cx')) + Number(bullet.getAttribute('r'));

      expect(rows[0].x - 0.625 - right).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps each checklist tick a clear unit before its row', () => {
    const ticks = inkOf(pathOf(IconListChecklist20, 1));
    const rows = inkOf(rulesOf(IconListChecklist20));

    expect(rows[0].x - 0.625 - (Math.max(...ticks.map(p => p.x)) + 0.625)).toBeGreaterThanOrEqual(1);
  });

  it('keeps the approved tapered quotation marks, the second one moved sideways', () => {
    const [first, second] = [pathOf(IconQuote20), pathOf(IconQuote20, 1)];

    expect(first).toBe('M3.25 11.75C3.25 8 5 5.75 8.25 5A.75 .75 0 0 1 8.5 6.5C6.75 7 5.5 8 5 9.5A3 3 0 1 1 3.25 11.75Z');
    const a = inkOf(first);
    const b = inkOf(second);
    const shift = b[0].x - a[0].x;

    expect(shift).toBeGreaterThan(0);
    expect(b).toHaveLength(a.length);
    b.forEach((p, i) => {
      expect(p.x).toBeCloseTo(a[i].x + shift, 5);
      expect(p.y).toBeCloseTo(a[i].y, 5);
    });
  });

  it('draws superscript and subscript numerals at the same weight as the letter', () => {
    for (const icon of [IconSuperscript20, IconSubscript20]) {
      expect(pathsOf(icon)[0]?.getAttribute('stroke-width')).toBe('1.25');
      expect(pathsOf(icon)[1]?.getAttribute('stroke-width')).toBe('1.25');
    }
  });

  it('makes text size choices scaled versions of the same A, both centred on the canvas', () => {
    const large = inkOf(pathOf(IconTextSizeLarge20));
    const small = inkOf(pathOf(IconTextSizeSmall20));
    const scale = (boxOf(small).bottom - boxOf(small).top) / (boxOf(large).bottom - boxOf(large).top);

    for (const box of [boxOf(large), boxOf(small)]) {
      expect((box.top + box.bottom) / 2).toBe(10);
      expect((box.left + box.right) / 2).toBe(10);
    }
    expect(scale).toBeLessThan(1);
    expect(small).toHaveLength(large.length);

    for (const [index, point] of large.entries()) {
      expect(Math.abs(small[index].x - (10 + (point.x - 10) * scale))).toBeLessThanOrEqual(SNAP);
      expect(Math.abs(small[index].y - (10 + (point.y - 10) * scale))).toBeLessThanOrEqual(SNAP);
    }
  });
});
