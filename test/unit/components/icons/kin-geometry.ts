/**
 * Plain geometry for the icon kin law: turns SVG shapes into sampled outlines and measures how far
 * two outlines are apart. jsdom has no SVG geometry, so this does the work itself.
 */

export type Point = [number, number];

export interface Part {
  /** Sampled points along the outline, in canvas units. */
  points: Point[];
  closed: boolean;
  /** 'fill' for a solid shape, 'stroke' for a line. */
  paint: 'fill' | 'stroke';
  /** True when a solid shape also carries a stroke (a filled twin of an outline). */
  stroked: boolean;
  tag: string;
  /** Index of the SVG element the part came from; pieces of one path share it. */
  element: number;
  /** Radius, for circles. */
  r?: number;
}

const SAMPLES = 48;

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Points along an arc, from the SVG endpoint form (spec F.6.5). */
const arcPoints = (from: Point, [rx0, ry0, rot, large, sweep, x, y]: number[]): Point[] => {
  const [x1, y1] = from;
  let rx = Math.abs(rx0);
  let ry = Math.abs(ry0);

  if (rx === 0 || ry === 0) {
    return [[x, y]];
  }
  const phi = (rot * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x) / 2;
  const dy = (y1 - y) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);

  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * yp) / ry;
  const cyp = (-k * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta = angle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let delta = angle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);

  if (!sweep && delta > 0) {
    delta -= 2 * Math.PI;
  } else if (sweep && delta < 0) {
    delta += 2 * Math.PI;
  }
  const steps = 24;

  return Array.from({ length: steps }, (_, i) => {
    const t = theta + (delta * (i + 1)) / steps;

    return [cos * rx * Math.cos(t) - sin * ry * Math.sin(t) + cx, sin * rx * Math.cos(t) + cos * ry * Math.sin(t) + cy];
  });
};

const bezier = (pts: Point[]): Point[] => Array.from({ length: 16 }, (_, i) => {
  const t = (i + 1) / 16;
  const u = 1 - t;

  if (pts.length === 3) {
    return [u * u * pts[0][0] + 2 * u * t * pts[1][0] + t * t * pts[2][0], u * u * pts[0][1] + 2 * u * t * pts[1][1] + t * t * pts[2][1]];
  }

  return [
    u * u * u * pts[0][0] + 3 * u * u * t * pts[1][0] + 3 * u * t * t * pts[2][0] + t * t * t * pts[3][0],
    u * u * u * pts[0][1] + 3 * u * u * t * pts[1][1] + 3 * u * t * t * pts[2][1] + t * t * t * pts[3][1],
  ];
});

/** The smooth curves' first control point: the last one reflected through cur, when the previous command was the same curve kind. */
const mirrored = (cur: Point, control: Point | null, follows: boolean): Point =>
  (control !== null && follows ? [2 * cur[0] - control[0], 2 * cur[1] - control[1]] : cur);

const closeLast = (out: { line: Point[]; closed: boolean }[], start: Point): void => {
  const last = out.at(-1);

  if (last !== undefined) {
    last.closed = true;
    last.line.push(start);
  }
};

/** A path's subpaths as dense polylines in absolute coordinates. */
export const subpaths = (d: string): { line: Point[]; closed: boolean }[] => {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out: { line: Point[]; closed: boolean }[] = [];
  let i = 0;
  let cmd = '';
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  let control: Point | null = null;
  let prev = '';

  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    const lower = cmd.toLowerCase();
    const rel = cmd !== cmd.toUpperCase();
    const args = Array.from({ length: ARGS[lower] }, () => Number(tokens[i++]));
    const at = (x: number, y: number): Point => (rel ? [x + cur[0], y + cur[1]] : [x, y]);
    const line = out.at(-1)?.line;

    if (lower === 'z') {
      closeLast(out, start);
      cur = start;
    } else if (lower === 'm') {
      cur = at(args[0], args[1]);
      start = cur;
      out.push({ line: [cur], closed: false });
      cmd = rel ? 'l' : 'L';
    } else if (lower === 't') {
      const next = at(args[0], args[1]);
      const c = mirrored(cur, control, /[qt]/i.test(prev));

      line?.push(...bezier([cur, c, next]));
      control = c;
      cur = next;
    } else if (lower === 'l') {
      cur = at(args[0], args[1]);
      line?.push(cur);
    } else if (lower === 'h') {
      cur = [args[0] + (rel ? cur[0] : 0), cur[1]];
      line?.push(cur);
    } else if (lower === 'v') {
      cur = [cur[0], args[0] + (rel ? cur[1] : 0)];
      line?.push(cur);
    } else if (lower === 'c' || lower === 's') {
      const c1 = lower === 'c' ? at(args[0], args[1]) : mirrored(cur, control, /[cs]/i.test(prev));
      const rest = lower === 'c' ? args.slice(2) : args;
      const c2 = at(rest[0], rest[1]);
      const end = at(rest[2], rest[3]);

      line?.push(...bezier([cur, c1, c2, end]));
      control = c2;
      cur = end;
    } else if (lower === 'q') {
      const c = at(args[0], args[1]);
      const end = at(args[2], args[3]);

      line?.push(...bezier([cur, c, end]));
      control = c;
      cur = end;
    } else if (lower === 'a') {
      const end = at(args[5], args[6]);
      const pts = arcPoints(cur, [...args.slice(0, 5), end[0], end[1]]);

      line?.push(...pts);
      cur = end;
    }
    prev = lower;
  }

  return out;
};

/** Points spread evenly along a polyline. */
const resample = (line: Point[], closed: boolean): Point[] => {
  const seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  const total = seg.reduce((a, b) => a + b, 0);

  if (total === 0) {
    return [line[0]];
  }

  return Array.from({ length: SAMPLES }, (_, k) => {
    let want = (total * k) / (closed ? SAMPLES : SAMPLES - 1);
    let j = 0;

    while (j < seg.length - 1 && want > seg[j]) {
      want -= seg[j];
      j++;
    }
    const t = seg[j] === 0 ? 0 : Math.min(1, want / seg[j]);

    return [line[j][0] + (line[j + 1][0] - line[j][0]) * t, line[j][1] + (line[j + 1][1] - line[j][1]) * t];
  });
};

const num = (el: Element, name: string): number => Number(el.getAttribute(name) ?? 0);

const roundedRect = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

/** The rotation a parent group applies (`rotate(a cx cy)`), as a point map. */
const transformOf = (el: Element): ((p: Point) => Point) => {
  const rotate = /rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)/.exec(el.closest('g[transform]')?.getAttribute('transform') ?? '');

  if (rotate === null) {
    return (p) => p;
  }
  const [a, cx, cy] = rotate.slice(1).map(Number);
  const c = Math.cos((a * Math.PI) / 180);
  const s = Math.sin((a * Math.PI) / 180);

  return ([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

/** Every drawn part of an icon: one per subpath, circle, rect or ellipse. */
export const partsOf = (svg: string): Part[] => {
  const root = new DOMParser().parseFromString(svg.trim(), 'image/svg+xml').documentElement;
  const parts: Part[] = [];

  Array.from(root.querySelectorAll('path, circle, rect, ellipse')).forEach((el, element) => {
    const tag = el.tagName.toLowerCase();
    const fill = el.getAttribute('fill');
    const paint = fill !== null && fill !== 'none' ? 'fill' : 'stroke';
    const stroked = el.getAttribute('stroke') !== null && el.getAttribute('stroke') !== 'none';
    const map = transformOf(el);
    let d = el.getAttribute('d') ?? '';
    let r: number | undefined;

    if (tag === 'circle' || tag === 'ellipse') {
      const rx = tag === 'circle' ? num(el, 'r') : num(el, 'rx');
      const ry = tag === 'circle' ? num(el, 'r') : num(el, 'ry');
      const cx = num(el, 'cx');
      const cy = num(el, 'cy');

      d = `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
      r = tag === 'circle' ? rx : undefined;
    } else if (tag === 'rect') {
      const w = num(el, 'width');
      const h = num(el, 'height');

      d = roundedRect(num(el, 'x'), num(el, 'y'), w, h, Math.min(num(el, 'rx') || num(el, 'ry'), w / 2, h / 2));
    }
    for (const sub of subpaths(d)) {
      parts.push({ points: resample(sub.line.map(map), sub.closed), closed: sub.closed, paint, stroked, tag, element, r });
    }
  });

  return parts;
};

export interface Box { x0: number; y0: number; x1: number; y1: number; w: number; h: number; cx: number; cy: number; s: number }

export const boxOf = (points: Point[]): Box => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);

  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: Math.max(x1 - x0, y1 - y0) };
};

const segDist = (p: Point, a: Point, b: Point): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l));

  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
};

/** Distance from p to one polyline of an outline. */
const distToLine = (p: Point, q: Point[], closed: boolean): number => {
  const n = q.length - (closed ? 0 : 1);
  let best = Infinity;

  for (let i = 0; i < n; i++) {
    best = Math.min(best, segDist(p, q[i], q[(i + 1) % q.length]));
  }
  if (q.length === 1) {
    best = Math.min(best, Math.hypot(p[0] - q[0][0], p[1] - q[0][1]));
  }

  return best;
};

/** Largest distance from any point of A to the outline B (several polylines). */
const reach = (a: Point[][], b: { line: Point[]; closed: boolean }[]): number => {
  let worst = 0;

  for (const line of a) {
    for (const p of line) {
      worst = Math.max(worst, b.reduce((best, { line: q, closed }) => Math.min(best, distToLine(p, q, closed)), Infinity));
    }
  }

  return worst;
};

/** The eight quarter turns and mirrors. */
export const TURNS: ((p: Point) => Point)[] = [
  ([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x],
  ([x, y]) => [-x, y], ([x, y]) => [x, -y], ([x, y]) => [y, x], ([x, y]) => [-y, -x],
];

export interface Shape { lines: Point[][]; closed: boolean[] }

/**
 * How far apart two shapes are, in units of the first one's canvas.
 * place: compare where they sit. moved: centre both. scaled: centre both and bring b to a's size.
 * Turns are tried unless `keepTurn`; a closed frame that is not square never turns a quarter.
 */
export const distance = (a: Shape, b: Shape, mode: 'place' | 'moved' | 'scaled'): number => {
  const all = (s: Shape): Point[] => s.lines.flat();
  const ba = boxOf(all(a));
  const bb = boxOf(all(b));

  if (mode === 'place') {
    const B = b.lines.map((line, i) => ({ line, closed: b.closed[i] }));
    const A = a.lines.map((line, i) => ({ line, closed: a.closed[i] }));

    return Math.max(reach(a.lines, B), reach(b.lines, A));
  }
  const k = mode === 'scaled' ? ba.s / (bb.s || 1) : 1;
  const ca = a.lines.map((l) => l.map(([x, y]): Point => [x - ba.cx, y - ba.cy]));
  const frame = a.closed.every(Boolean) && Math.abs(ba.w - ba.h) > 0.5;
  let best = Infinity;

  TURNS.forEach((turn, t) => {
    if (frame && [1, 3, 6, 7].includes(t)) {
      return;
    }
    const cb = b.lines.map((l) => l.map(([x, y]) => turn([(x - bb.cx) * k, (y - bb.cy) * k])));
    const A = ca.map((line, i) => ({ line, closed: a.closed[i] }));
    const B = cb.map((line, i) => ({ line, closed: b.closed[i] }));

    best = Math.min(best, Math.max(reach(ca, B), reach(cb, A)));
  });

  return best;
};

export const shapeOf = (parts: Part[]): Shape => ({ lines: parts.map((p) => p.points), closed: parts.map((p) => p.closed) });
