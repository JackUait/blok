export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const ease = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** One unbroken run of a pen path, as points. */
export interface SubPath { pts: number[][]; curved: boolean }

/** The box around a pen path's points, grown by pad on every side. */
export function boxOf(d: string, pad: number): { cx: number; cy: number; w: number; h: number } {
  const pts = parsePath(d).flatMap((sub) => sub.pts);
  const xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

/** Reads the path commands his doodles use (M m h l c s) into runs of points. */
export function parsePath(d: string): SubPath[] {
  const tok = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const subs: SubPath[] = [];
  const pen: { cur: SubPath | null } = { cur: null };
  let x = 0, y = 0, cmd = '', i = 0, lcx = 0, lcy = 0;
  const num = (): number => parseFloat(tok[i++]);
  /* A run starts at the point the pen is on when it first draws. */
  const run = (): SubPath => {
    if (!pen.cur) { pen.cur = { pts: [[x, y]], curved: false }; subs.push(pen.cur); }
    return pen.cur;
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void => {
    const cur = run();
    cur.curved = true;
    for (let k = 1; k <= 14; k++) {
      const t = k / 14, m = 1 - t;
      cur.pts.push([
        m * m * m * x + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t * t * t * x3,
        m * m * m * y + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t * y3,
      ]);
    }
    lcx = x2; lcy = y2; x = x3; y = y3;
  };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') { x = num(); y = num(); pen.cur = null; lcx = x; lcy = y; }
    else if (cmd === 'm') { x += num(); y += num(); pen.cur = null; lcx = x; lcy = y; }
    else if (cmd === 'h') { const cur = run(); x += num(); cur.pts.push([x, y]); lcx = x; lcy = y; }
    else if (cmd === 'l') { const cur = run(); x += num(); y += num(); cur.pts.push([x, y]); lcx = x; lcy = y; }
    else if (cmd === 'c') { const a = [num(), num(), num(), num(), num(), num()]; cubic(x + a[0], y + a[1], x + a[2], y + a[3], x + a[4], y + a[5]); }
    else if (cmd === 's') { const a = [num(), num(), num(), num()]; cubic(2 * x - lcx, 2 * y - lcy, x + a[0], y + a[1], x + a[2], y + a[3]); }
    else break;
  }
  return subs;
}

/** A fixed scatter: the same three numbers always give the same value from 0 up to 1. */
export const h3 = (x: number, y: number, z: number): number => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };

/** A box about the origin, counter-clockwise, each corner with radius r. */
export const rect = (w: number, h: number, r: number): number[][] => [[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]];

/** Rounds each corner of the outline and returns its points in a ring. Each point carries how round an edge it allows. round scales every corner. */
export function outlineOf(pts: number[][], round: number): number[][] {
  const out: number[][] = [], n = pts.length;
  pts.forEach(([bx, by, r0], i) => {
    const [ax, ay] = pts[(i + n - 1) % n], [cx, cy] = pts[(i + 1) % n];
    const la = Math.hypot(ax - bx, ay - by), lc = Math.hypot(cx - bx, cy - by);
    if (!r0 || la < 1e-6 || lc < 1e-6) { out.push([bx, by, Infinity]); return; }
    const ux = (ax - bx) / la, uy = (ay - by) / la, vx = (cx - bx) / lc, vy = (cy - by) / lc;
    const half = Math.acos(clamp(ux * vx + uy * vy, -1, 1)) / 2;
    /* A corner never eats more than half of either side. */
    const t = Math.min((r0 * round) / Math.tan(half), la * 0.48, lc * 0.48), r = t * Math.tan(half);
    let mx = ux + vx, my = uy + vy; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const ox = bx + mx * (r / Math.sin(half)), oy = by + my * (r / Math.sin(half));
    const a0 = Math.atan2(by + uy * t - oy, bx + ux * t - ox); let da = Math.atan2(by + vy * t - oy, bx + vx * t - ox) - a0;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    /* Only a corner that sticks out limits the edge; one that cuts in has room. */
    const steps = Math.max(3, Math.ceil(Math.abs(da) / 0.1)), lim = da > 0 ? r : Infinity;
    for (let k = 0; k <= steps; k++) out.push([ox + r * Math.cos(a0 + (da * k) / steps), oy + r * Math.sin(a0 + (da * k) / steps), lim]);
  });
  return out.filter((q, i) => { const o = out[(i + out.length - 1) % out.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.05; });
}

export const sized = (ring: number[][], k: number, dx = 0, dy = 0): number[][] => ring.map(([x, y, r]) => [x * k - dx, y * k - dy, r * k]);

/** The convex hull, counter-clockwise. */
export function hullOf(pts: number[][]): number[][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o: number[], a: number[], b: number[]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], up: number[][] = [];
  p.forEach((q) => { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); });
  p.reverse().forEach((q) => { while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); });
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** The center of mass of a hull. */
export function centerOf(h: number[][]): number[] {
  let a = 0, x = 0, y = 0;
  h.forEach((p, i) => { const q = h[(i + 1) % h.length], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; });
  return [x / (3 * a), y / (3 * a)];
}
