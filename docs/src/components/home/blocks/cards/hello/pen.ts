import { STROKE_ORDERS } from './stroke-orders';

/**
 * The pen that writes a greeting. It reads the real letters of a typeface off a
 * canvas, finds the line down the middle of every stroke, follows that line the
 * way a hand would, and gives every dot of ink the moment the pen reaches it.
 */

/** A point: x, y, and an optional flag for "the pen has been here before". */
type Pt = number[];

/** The pen works at one fixed size; the result is scaled to the card. */
const PEN_SIZE = 96;

/** Faces whose letters join up, so a word is written in long runs. */
const FLOW_FACES = ['lat', 'cyr', 'ar', 'nas', 'arx'];

export interface PenStroke {
  pts: Pt[];
  /** Where along the stroke's own time each point falls, from 0 to 1. */
  at: number[];
  len: number;
  time: number;
  a: Pt;
  b: Pt;
  from: number;
  dur: number;
  dot: boolean;
}

export interface InkStroke {
  pts: Pt[];
  at: number[];
  from: number;
  dur: number;
  dot: boolean;
}

export interface BrushInk {
  W: number;
  H: number;
  ink: Uint8Array;
  spots: Int32Array;
  T: Float32Array;
  end: number;
}

export interface InkBounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  mx: number;
  my: number;
}

export interface Ink {
  W: number;
  H: number;
  pad: number;
  base: number;
  /** The pixel size the letters were drawn at. */
  F: number;
  /** How much ink sits on each pixel, 0 to 255. */
  ink: Uint8Array;
  /** When the pen reaches each pixel, in milliseconds. */
  T: Float32Array;
  spots: Int32Array;
  end: number;
  strokes: InkStroke[];
  brush?: BrushInk;
  bounds?: InkBounds;
}

export interface PenCanvas {
  canvas: HTMLCanvasElement;
  /** Shows the greeting as written up to this moment. */
  draw: (t: number) => void;
}

interface Edge {
  a: number;
  b: number;
  pts: number[];
  len: number;
  dead: boolean;
  ta: number[];
  tb: number[];
  lo: number;
  hi: number;
  cell: number;
}

interface EdgeEnd {
  e: Edge;
  end: number;
}

interface Choice extends EdgeEnd {
  size: number;
  d: number;
}

interface Trail {
  e: Edge;
  P: number[];
  from: number;
  was: number[] | null;
}

const context = (cv: HTMLCanvasElement): CanvasRenderingContext2D => {
  const cx = cv.getContext('2d', { willReadFrequently: true });

  if (!cx) throw new Error('2d canvas is not available');

  return cx;
};

const graphemes = (word: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)].map((q) => q.segment)
    : [...word];

const penCache = new Map<string, Ink>();

/** Finds the line down the middle of every letter stroke, then follows it like a pen would. */
const penPaths = async (word: string, family: string, rtl: boolean, flow: boolean, weight: string): Promise<{ lines: Pt[][]; R: number }> => {
  const S = 160, dn = PEN_SIZE / S;
  const font = `${weight || 400} ${S}px ${family}`;

  try { await document.fonts.load(font, word); } catch { /* draw with what there is */ }

  const cv = document.createElement('canvas'), cx = context(cv);

  cx.font = font;

  const pad = Math.round(S * .4), W = Math.ceil(cx.measureText(word).width) + pad * 2, H = Math.round(S * 3), base = Math.round(S * 1.8), drop = (base - S * 1.25) * dn;

  cv.width = W; cv.height = H; cx.font = font; cx.fillStyle = '#000'; cx.fillText(word, pad, base);

  const px = cx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);

  for (let n = 0; n < W * H; n += 1) if (px[n * 4 + 3] > 110) g[n] = 1;

  const g0 = g.slice();
  const blob = (x: number, y: number): number => {
    const st = [Math.round(y) * W + Math.round(x)], seen = new Set(st);

    while (st.length && seen.size < 900) {
      const n = st.pop() ?? 0;

      [-W, 1, W, -1].forEach((o) => { const m = n + o; if (g0[m] && !seen.has(m)) { seen.add(m); st.push(m); } });
    }

    return seen.size;
  };
  // Zhang-Suen thinning: peel the shape from both sides until one pixel is left.
  const N = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
  let peels = 0, changed = true;

  while (changed && peels < 60) {
    changed = false; peels += 1;
    for (let pass = 0; pass < 2; pass += 1) {
      const kill: number[] = [];

      for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
        const n = y * W + x;

        if (!g[n]) continue;

        const v = N.map((o) => g[n + o]);
        const b = v[0] + v[1] + v[2] + v[3] + v[4] + v[5] + v[6] + v[7];

        if (b < 2 || b > 6) continue;

        let a = 0;

        for (let q = 0; q < 8; q += 1) if (!v[q] && v[(q + 1) % 8]) a += 1;
        if (a !== 1) continue;
        if (pass === 0 ? (v[0] * v[2] * v[4] || v[2] * v[4] * v[6]) : (v[0] * v[2] * v[6] || v[0] * v[4] * v[6])) continue;
        kill.push(n);
      }
      if (kill.length) changed = true;
      kill.forEach((n) => { g[n] = 0; });
    }
  }

  // Turn the line into a map: nodes are loose ends and meeting points, edges are the runs between them.
  const X = (n: number): number => n % W, Y = (n: number): number => Math.floor(n / W), R = Math.max(3, peels * 1.3);
  const turns = (n: number): number => { let c = 0; for (let q = 0; q < 8; q += 1) if (!g[n + N[q]] && g[n + N[(q + 1) % 8]]) c += 1; return c; };
  const kind = new Uint8Array(W * H);

  for (let n = W + 1; n < W * H - W - 1; n += 1) if (g[n]) { const c = turns(n); kind[n] = c >= 3 ? 3 : c === 1 ? 1 : c === 0 ? 4 : 2; }

  const nodeOf = new Int32Array(W * H).fill(-1), nodes: { x: number; y: number; up: number }[] = [];
  const addNode = (pix: number[]): number => {
    const id = nodes.length;

    pix.forEach((n) => { nodeOf[n] = id; });
    nodes.push({ x: pix.reduce((a, n) => a + X(n), 0) / pix.length, y: pix.reduce((a, n) => a + Y(n), 0) / pix.length, up: id });

    return id;
  };

  for (let n = 0; n < W * H; n += 1) {
    if (nodeOf[n] >= 0 || (kind[n] !== 3 && kind[n] !== 1 && kind[n] !== 4)) continue;
    if (kind[n] !== 3) { addNode([n]); continue; }

    const pix = [n], seen = new Set([n]);

    for (let q = 0; q < pix.length; q += 1) N.forEach((o) => { const m = pix[q] + o; if (kind[m] === 3 && !seen.has(m)) { seen.add(m); pix.push(m); } });
    addNode(pix);
  }

  const used = new Uint8Array(W * H), edges: Edge[] = [];
  const edge = (a: number, b: number, pts: number[]): Edge => ({ a, b, pts, len: pts.length, dead: false, ta: [0, 0], tb: [0, 0], lo: 0, hi: 0, cell: 0 });
  const run = (p: number, q: number): Edge => {
    const pts = [p, q], home = nodeOf[p];

    used[q] = 1;
    for (let cur = q; ;) {
      const near = [0, 2, 4, 6, 1, 3, 5, 7].map((o) => cur + N[o]);
      const stop = near.find((m) => nodeOf[m] >= 0 && m !== p && (nodeOf[m] !== home || pts.length > 4)) ?? (pts.length > 4 && near.includes(p) ? p : undefined);

      if (stop !== undefined) { pts.push(stop); return edge(home, nodeOf[stop], pts); }

      const to = near.find((m) => kind[m] === 2 && !used[m]);

      if (to === undefined) return edge(home, addNode([cur]), pts);
      used[to] = 1; pts.push(to); cur = to;
    }
  };
  const grow = (p: number): void => N.forEach((o) => { const q = p + o; if (kind[q] === 2 && !used[q]) edges.push(run(p, q)); });

  for (let n = 0; n < W * H; n += 1) if (nodeOf[n] >= 0) grow(n);
  // Rings with no loose end and no meeting point, like the letter o on its own.
  for (let n = 0; n < W * H; n += 1) if (kind[n] === 2 && !used[n]) { used[n] = 1; addNode([n]); grow(n); }

  const top = (k: number): number => { let q = k; while (nodes[q].up !== q) q = nodes[q].up; return q; };

  // Thinning turns a crossing into two meeting points with a short bridge: fold them into one.
  edges.forEach((e) => { if (e.len < R * 1.8 && top(e.a) !== top(e.b) && kind[e.pts[0]] === 3 && kind[e.pts[e.len - 1]] === 3) { nodes[top(e.b)].up = top(e.a); e.dead = true; } });

  let live = edges.filter((e) => !e.dead).map((e) => ({ ...e, a: top(e.a), b: top(e.b) })).filter((e) => !(e.a === e.b && e.len < R * 2.5));
  const count = (): Map<number, number> => { const c = new Map<number, number>(); live.forEach((e) => { c.set(e.a, (c.get(e.a) || 0) + 1); c.set(e.b, (c.get(e.b) || 0) + 1); }); return c; };
  // Short whiskers left by thinning are not pen strokes.
  let deg = count();
  const degOf = (k: number): number => deg.get(k) ?? 0;

  live = live.filter((e) => !(e.len < R * 1.6 && e.a !== e.b && ((degOf(e.a) === 1 && degOf(e.b) > 2) || (degOf(e.b) === 1 && degOf(e.a) > 2))));
  deg = count();

  const reach = Math.round(Math.max(6, R * 2.2));
  const unit = (ax: number, ay: number): number[] => { const l = Math.hypot(ax, ay) || 1; return [ax / l, ay / l]; };

  live.forEach((e) => {
    const P = e.pts, L = P.length - 1, m = Math.min(L, reach);

    e.ta = unit(X(P[m]) - X(P[0]), Y(P[m]) - Y(P[0])); e.tb = unit(X(P[L - m]) - X(P[L]), Y(P[L - m]) - Y(P[L]));
    e.lo = Math.min(...P.map(X)); e.hi = Math.max(...P.map(X));
  });

  const cuts: number[] = [];

  if (!flow) {
    let acc = '';

    graphemes(word).forEach((c) => {
      const was = cuts.length ? cuts[cuts.length - 1] : 0;

      acc += c;

      const now = cx.measureText(acc).width, n = Math.max(1, Math.round((now - was) / (S * .6)));

      for (let q = 1; q <= n; q += 1) cuts.push(was + (now - was) * q / n);
    });
  }

  const cellAt = (x: number): number => { const far = rtl ? W - pad - x : x - pad, n = cuts.findIndex((c) => far < c); return n < 0 ? cuts.length : n; };

  live.forEach((e) => { e.cell = flow ? 0 : cellAt(e.pts.reduce((a, n) => a + X(n), 0) / e.pts.length); });

  let cur = 0;
  const at = new Map<number, EdgeEnd[]>();

  live.forEach((e) => { [[e.a, 0], [e.b, 1]].forEach(([k, end]) => { const list = at.get(k) ?? []; list.push({ e, end }); at.set(k, list); }); });

  const side = rtl ? -1 : 1, lean = flow ? .12 : .5, where = (k: number): number => side * nodes[k].x + lean * nodes[k].y;
  const drawn = new Set<Edge>(), strokes: Pt[][] = [];
  const rest = (k: number): EdgeEnd[] => (at.get(k) || []).filter((o) => !drawn.has(o.e) && o.e.cell === cur);
  const lag = (k: number): number => { let far = 0; live.forEach((e) => { if (!drawn.has(e) && e.cell === cur) far = Math.max(far, rtl ? e.hi - nodes[k].x : nodes[k].x - e.lo); }); return far; };
  // How much undrawn line hangs off this turning, if it can be reached without coming back through the node.
  // A small amount is a loop or a tail of the letter being written: the pen does it now, not later.
  const POCKET = S * 2.2;
  const pocket = (o: EdgeEnd, k: number): number => {
    const far = o.end ? o.e.a : o.e.b, seenN = new Set([far]), seenE = new Set([o.e]), todo = [far];
    let sum = o.e.len;

    if (far === k) return sum;
    while (todo.length) {
      const m = todo.pop() ?? 0;

      for (const q of rest(m)) {
        if (seenE.has(q.e)) continue;
        seenE.add(q.e); sum += q.e.len;
        if (sum > POCKET) return Infinity;

        const n2 = q.end ? q.e.a : q.e.b;

        if (n2 !== k && !seenN.has(n2)) { seenN.add(n2); todo.push(n2); }
      }
    }

    return sum;
  };
  const back = S * .7, tiny = S * .35;
  const tan = (o: EdgeEnd): number[] => (o.end ? o.e.tb : o.e.ta);

  for (;;) {
    // Start where a hand would: the nearest loose end, or failing that the nearest piece of line.
    let first = null as { k: number; w: number } | null, loose = null as { k: number; w: number } | null;

    cur = Infinity; live.forEach((e) => { if (!drawn.has(e) && e.cell < cur) cur = e.cell; });
    live.forEach((e) => {
      if (drawn.has(e) || e.cell !== cur) return;
      [e.a, e.b].forEach((k) => { const c = { k, w: where(k) }; if (!first || c.w < first.w) first = c; if (degOf(k) === 1 && (!loose || c.w < loose.w)) loose = c; });
    });
    if (!first) break;

    let k = (loose && loose.w - first.w < S * (flow ? .16 : .5) ? loose : first).k, dir: number[] | null = null;

    if (flow && !strokes.length && loose) {
      const start = loose.k;
      let topmost = null as { k: number; score: number } | null;

      live.forEach((e) => [e.a, e.b].forEach((q) => {
        if (degOf(q) !== 1) return;

        const far = side * nodes[q].x - side * nodes[start].x;

        if (far > S * .8) return;

        const score = nodes[q].y + .25 * far;

        if (!topmost || score < topmost.score) topmost = { k: q, score };
      }));
      if (topmost) k = topmost.k;
    }

    const line: Pt[] = [], trail: Trail[] = [];

    for (;;) {
      let open = rest(k);

      if (!open.length) {
        // Dead end. A hand comes back down a short stretch it has just drawn and carries on from the last turning.
        let hop = -1, near = S * .14;
        const here = k;

        if (flow) nodes.forEach((nd, m) => { if (m === here || !rest(m).length) return; const far = Math.hypot(nd.x - nodes[here].x, nd.y - nodes[here].y); if (far < near) { near = far; hop = m; } });

        let gone = 0, found = -1;

        for (let q = trail.length - 1; q >= 0; q -= 1) { gone += trail[q].e.len; if (gone > back) break; if (rest(trail[q].from).length) { found = q; break; } }
        if (found < 0 && hop >= 0) { line.push([nodes[hop].x, nodes[hop].y, 1]); k = hop; continue; }
        if (found < 0) break;
        for (let q = trail.length - 1; q >= found; q -= 1) [...trail[q].P].reverse().forEach((n) => line.push([X(n), Y(n), 1]));

        const P = trail[found].P, m = Math.min(P.length - 1, reach);

        // Carry on the way the pen was heading before the detour.
        dir = trail[found].was || unit(X(P[0]) - X(P[m]), Y(P[0]) - Y(P[m])); k = trail[found].from; trail.length = found; open = rest(k);
      }
      if (!flow && line.length && lag(k) > S * .3) break;

      const node = k, heading = dir;
      const sized: Choice[] = open.map((o) => { const t = tan(o); return { ...o, size: pocket(o, node), d: heading ? t[0] * heading[0] + t[1] * heading[1] : 0 }; });
      const small = sized.filter((o) => o.size < POCKET), bits = sized.filter((o) => o.size < tiny);
      let pool = small.length > 0 && small.length < sized.length ? small : null;
      const rings = sized.filter((o) => { const far = o.end ? o.e.a : o.e.b; return far === node || (o.e.len > S * .3 && Math.hypot(nodes[far].x - nodes[node].x, nodes[far].y - nodes[node].y) < S * .14); });

      if (flow && rings.length && rings.length < sized.length) pool = rings;
      if (!pool && flow && sized.length > 1) { const big = Math.max(...sized.map((o) => o.size)), less = sized.filter((o) => o.size < big * .6); if (less.length) pool = less; }

      const aside = !!pool;
      let go: Choice;

      if (flow && rings.length && rings.length < sized.length) go = rings.reduce((a, o) => (o.d > a.d ? o : a));
      else if (bits.length && bits.length < sized.length) go = bits.reduce((a, o) => (o.size < a.size ? o : a));
      else if (!dir) go = (pool || sized).reduce((a, o) => (o.size < a.size ? o : a));
      else {
        go = (pool || sized).reduce((a, o) => (o.d > a.d ? o : a));
        // Meeting a line that runs straight across (a bar hitting a stem) is a new stroke, not a turn of the pen.
        if (!flow && !aside && Math.abs(go.d) < .5 && line.length && sized.some((o1) => sized.some((o2) => o1 !== o2 && tan(o1)[0] * tan(o2)[0] + tan(o1)[1] * tan(o2)[1] < -.7))) break;
      }
      drawn.add(go.e);

      const P = go.end ? [...go.e.pts].reverse() : go.e.pts, into = go.end ? go.e.ta : go.e.tb;

      P.forEach((n) => line.push([X(n), Y(n)]));
      trail.push({ e: go.e, P, from: k, was: dir });
      dir = [-into[0], -into[1]]; k = go.end ? go.e.a : go.e.b;
    }
    if (line.length) strokes.push(line);
  }

  // A speck of ink joined to a letter is not a pen stroke. A real dot is its own small blob.
  const span = (l: Pt[]): number => { let d = 0; for (let n = 1; n < l.length; n += 1) d += Math.hypot(l[n][0] - l[n - 1][0], l[n][1] - l[n - 1][1]); return d; };
  const dot = (x: number, y: number): boolean => { const size = blob(x, y); return size >= 12 && size < 900; };
  const real = strokes.filter((l) => span(l) >= S * .05 || dot(l[0][0], l[0][1]));

  strokes.length = 0; strokes.push(...real);
  nodes.forEach((nd, id) => { if (!at.has(id) && top(id) === id && [1, 4].includes(kind[Math.round(nd.y) * W + Math.round(nd.x)]) && !strokes.some((l) => l.some((q) => Math.hypot(q[0] - nd.x, q[1] - nd.y) < peels + 2)) && dot(nd.x, nd.y)) strokes.push([[nd.x, nd.y]]); });

  // Strokes in the order a hand reaches them.
  const cell = (l: Pt[]): number => { let lo = Infinity, hi = -Infinity; l.forEach((q) => { lo = Math.min(lo, q[0]); hi = Math.max(hi, q[0]); }); return cellAt((lo + hi) / 2); };
  const begin = (l: Pt[]): number => (flow ? side * l[0][0] + lean * l[0][1] : cell(l) * 1e5 + l[0][1] + .75 * side * l[0][0]);

  if (!flow) strokes.sort((p, q) => begin(p) - begin(q));
  {
    const shape = new Int32Array(W * H); let shapes = 0;

    for (let n = 0; n < W * H; n += 1) {
      if (!g0[n] || shape[n]) continue;
      shapes += 1;

      const st = [n];

      shape[n] = shapes;
      while (st.length) { const c = st.pop() ?? 0; N.forEach((o) => { const m = c + o; if (g0[m] && !shape[m]) { shape[m] = shapes; st.push(m); } }); }
    }

    const of = (l: Pt[]): number => { for (const q of l) { const v = shape[Math.round(q[1]) * W + Math.round(q[0])]; if (v) return v; } return 0; };
    const touch = R * 1.5, gap = (q: Pt, l: Pt[]): number => { let d = Infinity; for (let n = 0; n < l.length; n += 2) d = Math.min(d, Math.hypot(l[n][0] - q[0], l[n][1] - q[1])); return d; };
    const groups = new Map<number, Pt[][]>();

    strokes.forEach((l) => { const id = of(l) || -groups.size - 1; const list = groups.get(id) ?? []; list.push(l); groups.set(id, list); });

    const out: Pt[][] = [];

    groups.forEach((left) => {
      const done = left.splice(0, 1);

      while (left.length) {
        const near = (q: Pt): number => Math.min(...done.map((l) => gap(q, l)));
        let pick = left.findIndex((l) => near(l[0]) < touch || near(l[l.length - 1]) < touch || l.some((q, n) => n % 3 === 0 && near(q) < touch));

        if (pick < 0) pick = 0;

        const flip = near(left[pick][0]) >= touch && near(left[pick][left[pick].length - 1]) < touch;
        const l = left.splice(pick, 1)[0];

        done.push(flip ? l.reverse() : l);
      }
      out.push(...done);
    });
    strokes.length = 0; strokes.push(...out);
  }

  return { lines: strokes.map((l) => l.map((q) => [q[0] * dn, q[1] * dn - drop, q[2] | 0])), R: Math.max(2, peels * dn) };
};

/** Greetings with a known stroke order: each sign's strokes are stretched onto that sign as the face draws it. */
const penGuide = (word: string, cx: CanvasRenderingContext2D, ink: Uint8Array, W: number, H: number, pad: number): Pt[][] | null => {
  if (!Object.hasOwn(STROKE_ORDERS, word)) return null;

  const D = STROKE_ORDERS[word];
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path'), lines: Pt[][] = [], chars = [...word];
  let acc = '', x0 = pad;

  D.glyphs.forEach((gl, n) => {
    acc += chars[n];

    const x1 = pad + cx.measureText(acc).width;
    let bx0 = W, bx1 = 0, by0 = H, by1 = 0;

    for (let y = 0; y < H; y += 1) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x += 1) if (ink[y * W + x] > 60) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }

    const sets = gl.map((st): Pt[] => {
      if (typeof st !== 'string') return st.map(([a, b]) => [a, D.flip - b]);
      probe.setAttribute('d', st);

      const L = probe.getTotalLength(), k = Math.max(2, Math.ceil(L / 3));

      return Array.from({ length: k + 1 }, (_, q) => { const p = probe.getPointAtLength(L * q / k); return [p.x, p.y]; });
    });
    let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;

    sets.forEach((l) => l.forEach(([a, b]) => { gx0 = Math.min(gx0, a); gx1 = Math.max(gx1, a); gy0 = Math.min(gy0, b); gy1 = Math.max(gy1, b); }));
    sets.forEach((l) => lines.push(l.map(([a, b]) => [bx0 + (a - gx0) / ((gx1 - gx0) || 1) * (bx1 - bx0), by0 + (b - gy0) / ((gy1 - gy0) || 1) * (by1 - by0)])));
    x0 = x1;
  });

  return lines;
};

/** One pen stroke: smooth the line, then time it like a hand. A hand slows in tight turns and at each end. */
export const penStroke = (raw: Pt[], R: number): PenStroke => {
  if (raw.length < 2) return { pts: [raw[0]], at: [0], len: 1, time: 5, a: raw[0], b: raw[0], from: 0, dur: 0, dot: false };

  const dense: Pt[] = [raw[0]];

  for (let n = 1; n < raw.length; n += 1) { const a = raw[n - 1], b = raw[n], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))); for (let q = 1; q <= k; q += 1) dense.push([a[0] + (b[0] - a[0]) * q / k, a[1] + (b[1] - a[1]) * q / k, b[2] | 0]); }

  const N = dense.length, look = Math.max(4, Math.round(R * 1.6)), turn = new Float32Array(N).fill(1);

  for (let n = look; n < N - look; n += 1) { const a = dense[n - look], b = dense[n], c = dense[n + look], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; turn[n] = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / l1 / l2; }

  // A sharp turn stays sharp: it is pinned while the rest is smoothed.
  const pin = new Uint8Array(N); pin[0] = 1; pin[N - 1] = 1;

  for (let n = look; n < N - look; n += 1) { if (turn[n] > -.15) continue; let low = true; for (let q = n - look; q <= n + look; q += 1) if (turn[q] < turn[n] || (turn[q] === turn[n] && q < n)) { low = false; break; } if (low) pin[n] = 1; }

  let p = dense;

  for (let it = 0; it < 16; it += 1) { const o = p.map((q) => [q[0], q[1]]); for (let n = 1; n < N - 1; n += 1) if (!pin[n]) { o[n][0] = (p[n - 1][0] + 2 * p[n][0] + p[n + 1][0]) / 4; o[n][1] = (p[n - 1][1] + 2 * p[n][1] + p[n + 1][1]) / 4; } p = o; }

  // Even steps between the pins.
  const pts: Pt[] = [], again: number[] = [];
  let from = 0;

  for (let n = 1; n < N; n += 1) {
    if (!pin[n]) continue;

    const piece = p.slice(from, n + 1), acc = [0];

    for (let q = 1; q < piece.length; q += 1) acc.push(acc[q - 1] + Math.hypot(piece[q][0] - piece[q - 1][0], piece[q][1] - piece[q - 1][1]));

    const L = acc[acc.length - 1], k = Math.max(1, Math.round(L / 2));
    let at = 0;

    for (let q = from === 0 ? 0 : 1; q <= k; q += 1) {
      const want = L * q / k;

      while (at < acc.length - 2 && acc[at + 1] < want) at += 1;

      const f = (want - acc[at]) / ((acc[at + 1] - acc[at]) || 1);

      pts.push([piece[at][0] + (piece[at + 1][0] - piece[at][0]) * f, piece[at][1] + (piece[at + 1][1] - piece[at][1]) * f]);
      again.push(dense[from + at][2] && dense[Math.min(N - 1, from + at + 1)][2] ? 1 : 0);
    }
    from = n;
  }

  const M = pts.length, seg: number[] = [], bend = new Float32Array(M);
  let len = 0;

  for (let n = 0; n < M - 1; n += 1) { seg.push(Math.hypot(pts[n + 1][0] - pts[n][0], pts[n + 1][1] - pts[n][1]) || .01); len += seg[n]; }
  for (let n = 1; n < M - 1; n += 1) { const ax = pts[n][0] - pts[n - 1][0], ay = pts[n][1] - pts[n - 1][1], bx = pts[n + 1][0] - pts[n][0], by = pts[n + 1][1] - pts[n][1]; bend[n] = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) / ((seg[n - 1] + seg[n]) / 2); }

  const soft = new Float32Array(M);

  for (let n = 0; n < M; n += 1) { let sum = 0, c = 0; for (let q = Math.max(0, n - 3); q <= Math.min(M - 1, n + 3); q += 1) { sum += bend[q]; c += 1; } soft[n] = sum / c; }

  const speed: number[] = [];
  let gone = 0;

  for (let n = 0; n < M; n += 1) { const edge = Math.min(1, gone / 16, (len - gone) / 16); speed.push(Math.pow(soft[n] + .03, -1 / 3) * (.4 + .6 * Math.max(0, edge))); gone += seg[n] || 0; }

  const times = [0];

  for (let n = 0; n < M - 1; n += 1) times.push(times[n] + seg[n] / ((speed[n] + speed[n + 1]) / 2) * (again[n] && again[n + 1] ? .15 : 1));

  const time = times[M - 1];

  return { pts, at: times.map((q) => q / time), len, time, a: pts[0], b: pts[M - 1], from: 0, dur: 0, dot: false };
};

/** The real letters, with a time on every dot of ink: when the pen, following its route, gets there. */
export const penInk = async (word: string, face: string, family: string, rtl: boolean, weight: string, px: number): Promise<Ink> => {
  const F = Math.round(px), key = `${family}|${weight}|${word}|${F}`;
  const cached = penCache.get(key);

  if (cached) return cached;

  const flow = FLOW_FACES.includes(face);
  const raw = await penPaths(word, family, rtl, flow, weight);
  const font = `${weight || 400} ${F}px ${family}`, cv = document.createElement('canvas'), cx = context(cv);

  cx.font = font;

  const size = cx.measureText(word), pad = Math.round(F * .4), W = Math.ceil(size.width) + pad * 2, k = F / PEN_SIZE;
  const base = Math.round(Math.max(F * 1.25, (size.actualBoundingBoxAscent || 0) + F * .1)), H = base + Math.round(Math.max(F * .65, (size.actualBoundingBoxDescent || 0) + F * .1)), lift = base - F * 1.25;

  cv.width = W; cv.height = H; cx.font = font; cx.fillStyle = '#000'; cx.fillText(word, pad, base);

  const data = cx.getImageData(0, 0, W, H).data, ink = new Uint8Array(W * H);

  for (let n = 0; n < W * H; n += 1) ink[n] = data[n * 4 + 3];

  const guide = penGuide(word, cx, ink, W, H, pad);
  const paths = (guide ? guide.map((l) => l.map((q) => [q[0] / k, (q[1] - lift) / k])) : raw.lines).map((l) => penStroke(l, raw.R));

  paths.forEach((q) => {
    if (q.pts.length > 1) return;

    const sx = Math.round(q.pts[0][0] * k), sy = Math.round(q.pts[0][1] * k + lift);

    if (sx < 0 || sy < 0 || sx >= W || sy >= H || ink[sy * W + sx] < 40) return;

    const st = [sy * W + sx], seen = new Set(st);

    while (st.length && seen.size < 6000) { const n = st.pop() ?? 0; [-W, 1, W, -1].forEach((o) => { const m = n + o; if (m >= 0 && m < W * H && ink[m] >= 40 && !seen.has(m)) { seen.add(m); st.push(m); } }); }
    if (seen.size >= 6000) return;

    let mx = 0, my = 0; seen.forEach((n) => { mx += n % W; my += Math.floor(n / W); }); mx /= seen.size; my /= seen.size;
    let xx = 0, yy = 0, xy = 0; seen.forEach((n) => { const dx = n % W - mx, dy = Math.floor(n / W) - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; });
    const turn = Math.abs(xx - yy) + Math.abs(xy) < seen.size * .5 ? Math.PI / 4 : .5 * Math.atan2(2 * xy, xx - yy);
    let ax = Math.cos(turn), ay = Math.sin(turn); if (ax * (rtl ? -1 : 1) + ay < 0) { ax = -ax; ay = -ay; }
    const half = Math.sqrt((xx * ax * ax + 2 * xy * ax * ay + yy * ay * ay) / seen.size) * 1.5, steps = Math.max(2, Math.ceil(half * 2));

    q.pts = []; q.at = [];
    for (let n = 0; n <= steps; n += 1) { const f = n / steps * 2 - 1; q.pts.push([(mx + ax * half * f) / k, (my + ay * half * f - lift) / k]); q.at.push(n / steps); }
    q.a = q.pts[0]; q.b = q.pts[steps]; q.dot = true;
  });

  // One hand: each stroke keeps its own rhythm, and the pen takes time to travel to the next one.
  const len = paths.reduce((a, q) => a + q.len, 0), unit = Math.max(1900, Math.min(4000, len / PEN_SIZE * 320)) / paths.reduce((a, q) => a + q.time, 0);
  let t = 0;

  paths.forEach((q, n) => {
    if (n) t += Math.min(flow ? 240 : 300, (flow ? 70 : 110) + Math.hypot(q.a[0] - paths[n - 1].b[0], q.a[1] - paths[n - 1].b[1]) / PEN_SIZE * 190);
    q.from = t; q.dur = q.dot ? 150 : Math.max(70, q.time * unit); t += q.dur;
  });

  const tight = Math.min(1, 3700 / t);
  // The pen lays its full width at once: every dot of ink shows when the pen passes the nearest point of its route.
  // "Nearest" leans to the earlier pass, so a later stroke crossing the same blot does not hold part of it back.
  const T = new Float32Array(W * H).fill(Infinity), K = new Float32Array(W * H).fill(Infinity), rows: (number[] | null)[] = [];
  const put = (n: number, at: number): void => { const slot = Math.max(0, Math.floor(at * 2)); (rows[slot] || (rows[slot] = [])).push(n); };
  const seed = (x: number, y: number, at: number): void => { const xi = Math.round(x), yi = Math.round(y); if (xi < 0 || yi < 0 || xi >= W || yi >= H) return; const n = yi * W + xi; if (at < K[n]) { K[n] = at; T[n] = at; put(n, K[n]); } };
  let route = 0;

  paths.forEach((q) => {
    q.from *= tight; q.dur *= tight;
    if (q.pts.length < 2) { seed(q.pts[0][0] * k, q.pts[0][1] * k + lift, q.from); return; }
    for (let n = 0; n < q.pts.length - 1; n += 1) {
      const a = q.pts[n], b = q.pts[n + 1], far = Math.hypot(b[0] - a[0], b[1] - a[1]) * k, steps = Math.max(1, Math.ceil(far));

      route += far;
      for (let m = 0; m <= steps; m += 1) seed((a[0] + (b[0] - a[0]) * m / steps) * k, (a[1] + (b[1] - a[1]) * m / steps) * k + lift, q.from + q.dur * (q.at[n] + (q.at[n + 1] - q.at[n]) * m / steps));
    }
  });

  // How many milliseconds one pixel of distance is worth. High enough that the edge of a stroke keeps up with its middle.
  const cost = 6 * (t * tight) / Math.max(1, route);
  // A pass of the pen can only claim ink within a brush-width of its route.
  const D = new Float32Array(W * H), reach = Math.max(F * .14, raw.R * k * 1.7);
  const flood = (inside: boolean): void => {
    for (let slot = 0; slot < rows.length; slot += 1) {
      const row = rows[slot];

      if (!row) continue;
      for (let q = 0; q < row.length; q += 1) {
        const n = row[q];

        if (Math.floor(K[n] * 2) !== slot) continue;

        const x = n % W;

        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;

          const xx = x + dx, m = n + dy * W + dx, step = dx && dy ? 1.414 : 1;

          if (xx < 0 || xx >= W || m < 0 || m >= W * H || (inside && ink[m] < 40) || D[n] + step > reach) continue;

          // Rounded the way it is stored, or the same dot is queued again and again.
          const at = Math.fround(K[n] + cost * step);

          if (at < K[m]) { K[m] = at; T[m] = T[n]; D[m] = D[n] + step; put(m, at); }
        }
      }
      rows[slot] = null;
    }
  };

  flood(!guide);
  { const pace = (t * tight) / Math.max(1, route) * .85; for (let n = 0; n < W * H; n += 1) if (T[n] !== Infinity) T[n] += D[n] * pace; }

  // Ink the pen never came near takes the time of the closest ink that has one.
  const wave: number[] = [];

  for (let n = 0; n < W * H; n += 1) if (T[n] !== Infinity) wave.push(n);
  for (let q = 0; q < wave.length; q += 1) {
    const n = wave[q], x = n % W;

    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const xx = x + dx, m = n + dy * W + dx;

      if ((!dx && !dy) || xx < 0 || xx >= W || m < 0 || m >= W * H || T[m] !== Infinity) continue;
      T[m] = T[n] + (t * tight) / Math.max(1, route); wave.push(m);
    }
  }

  const spots: number[] = [];
  let end = 0;

  for (let n = 0; n < W * H; n += 1) if (ink[n] > 8) { spots.push(n); if (T[n] > end) end = T[n]; }

  // The pen keeps the pace of a hand: quick on straights, slow in turns and at each end of a stroke.
  // Only the waits are trimmed: a moment when the pen moves but nothing new shows lasts no longer than a pen lift.
  const bin = 8, bins = Math.ceil(end / bin) + 1, got = new Float32Array(bins);

  spots.forEach((n) => { got[Math.floor(T[n] / bin)] += ink[n] / 255; });

  let busy = 0, sum = 0;

  for (let b = 0; b < bins; b += 1) if (got[b] > 0) { busy += 1; sum += got[b]; }

  const mean = sum / Math.max(1, busy), long = new Float32Array(bins);

  for (let b = 0; b < bins;) {
    if (got[b] >= mean * .05) { long[b] = bin; b += 1; continue; }

    let run = b;

    while (run < bins && got[run] < mean * .05) run += 1;

    const each = Math.min(bin, (b === 0 || run === bins ? 0 : 170) / (run - b));

    for (let q = b; q < run; q += 1) long[q] = each;
    b = run;
  }

  const starts = new Float32Array(bins + 1);

  for (let b = 0; b < bins; b += 1) starts[b + 1] = starts[b] + long[b];

  const scale = Math.max(1600, Math.min(3600, starts[bins])) / Math.max(1, starts[bins]);

  spots.forEach((n) => { const b = Math.floor(T[n] / bin); T[n] = (starts[b] + (T[n] / bin - b) * long[b]) * scale; });
  end = starts[bins] * scale;

  const out: Ink = { W, H, pad, base, F, ink, T, spots: Int32Array.from(spots), end, strokes: paths.map((q) => ({ pts: q.pts.map((p) => [p[0] * k, p[1] * k + lift]), at: q.at, from: q.from, dur: q.dur, dot: q.dot })) };

  penCache.set(key, out);

  return out;
};

/**
 * The pen's line, with the real letters: the nib is as wide as the letter's own stroke at each point of the route
 * (hairline on the way up, full on the way down), and it leaves ink only where it is. So the word comes out as the
 * typeface drew it, thick and thin, but it is put down by a moving nib.
 */
export const brushInk = (ink: Ink): BrushInk => {
  if (ink.brush) return ink.brush;

  const { W, H, F } = ink, n = W * H, D = new Float32Array(n);

  for (let i = 0; i < n; i += 1) D[i] = ink.ink[i] > 100 ? 1e6 : 0;
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const i = y * W + x; if (!D[i]) continue; D[i] = Math.min(D[i], D[i - 1] + 1, D[i - W] + 1, D[i - W - 1] + 1.414, D[i - W + 1] + 1.414); }
  for (let y = H - 2; y > 0; y -= 1) for (let x = W - 2; x > 0; x -= 1) { const i = y * W + x; if (!D[i]) continue; D[i] = Math.min(D[i], D[i + 1] + 1, D[i + W] + 1, D[i + W + 1] + 1.414, D[i + W - 1] + 1.414); }

  const T = new Float32Array(n).fill(Infinity), dabs: { x: number; y: number; r: number; t: number; w: number }[] = [];

  ink.strokes.forEach((q) => {
    const P = q.pts, own: { x: number; y: number; r: number; t: number; w: number }[] = [];

    if (P.length < 2) return;
    for (let a = 0; a < P.length - 1; a += 1) {
      const p = P[a], b = P[a + 1], far = Math.hypot(b[0] - p[0], b[1] - p[1]), steps = Math.max(1, Math.ceil(far));

      for (let m = 0; m < steps; m += 1) {
        const f = m / steps, x = p[0] + (b[0] - p[0]) * f, y = p[1] + (b[1] - p[1]) * f, xi = Math.round(x), yi = Math.round(y);
        let r = 0;

        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) { const X = xi + dx, Y = yi + dy; if (X > 0 && Y > 0 && X < W && Y < H) r = Math.max(r, D[Y * W + X]); }
        own.push({ x, y, r, t: q.from + q.dur * (q.at[a] + (q.at[a + 1] - q.at[a]) * f), w: 0 });
      }
    }
    own.forEach((d, i) => { let sum = 0, c = 0; for (let m = Math.max(0, i - 4); m <= Math.min(own.length - 1, i + 4); m += 1) { sum += own[m].r; c += 1; } d.w = Math.max(F * .012, Math.max(d.r, sum / c) * 1.18 + 1.5); });
    dabs.push(...own);
  });
  dabs.sort((a, b) => a.t - b.t);
  dabs.forEach((d) => {
    const r = Math.ceil(d.w), xi = Math.round(d.x), yi = Math.round(d.y), rr = d.w * d.w;

    for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) {
      if (dx * dx + dy * dy > rr) continue;

      const X = xi + dx, Y = yi + dy;

      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;

      const i = Y * W + X;

      if (ink.ink[i] > 8 && T[i] === Infinity) T[i] = d.t;
    }
  });

  // Ink the nib did not cover (a serif, a corner) spreads from the ink beside it.
  const wave: number[] = [];

  for (let q = 0; q < ink.spots.length; q += 1) if (T[ink.spots[q]] !== Infinity) wave.push(ink.spots[q]);
  for (let q = 0; q < wave.length; q += 1) {
    const i = wave[q], x = i % W;

    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const X = x + dx, m = i + dy * W + dx;

      if ((!dx && !dy) || X < 0 || X >= W || m < 0 || m >= n || T[m] !== Infinity || ink.ink[m] <= 8) continue;
      T[m] = T[i] + 1.2; wave.push(m);
    }
  }

  let end = 0;

  for (let q = 0; q < ink.spots.length; q += 1) { const i = ink.spots[q]; if (T[i] === Infinity) T[i] = ink.T[i]; if (T[i] > end) end = T[i]; }
  ink.brush = { W, H, ink: ink.ink, spots: ink.spots, T, end };

  return ink.brush;
};

/** Ink stays wet for a moment: a dot fades in over this many milliseconds once the pen has passed. */
const WET = 18;

/** How much of a dot's ink shows at a moment, given when the pen reached it. */
export const inkShown = (full: number, reached: number, t: number): number => {
  const part = (t - reached) / WET;

  return part <= 0 ? 0 : part >= 1 ? full : full * part;
};

/** A canvas that shows the greeting as written up to a given moment. */
export const penBrush = (ink: Ink, color: string): PenCanvas => {
  const brush = brushInk(ink), cv = document.createElement('canvas'), cx = context(cv);

  cv.width = brush.W; cv.height = brush.H;
  cx.fillStyle = color; cx.fillRect(0, 0, 1, 1);

  const [r, g, b] = cx.getImageData(0, 0, 1, 1).data, img = cx.createImageData(brush.W, brush.H), d = img.data;

  for (let q = 0; q < brush.spots.length; q += 1) { const n = brush.spots[q] * 4; d[n] = r; d[n + 1] = g; d[n + 2] = b; }

  return {
    canvas: cv,
    draw: (t) => {
      for (let q = 0; q < brush.spots.length; q += 1) { const n = brush.spots[q]; d[n * 4 + 3] = inkShown(brush.ink[n], brush.T[n], t); }
      cx.putImageData(img, 0, 0);
    },
  };
};

/**
 * Where the ink really starts and ends, and where its weight sits. Swashes and side gaps make the
 * text box lopsided; a thin swash or an accent reaches far but weighs little.
 */
export const inkBounds = (ink: Pick<Ink, 'W' | 'H' | 'ink' | 'spots'>): InkBounds => {
  let a = ink.W, b = 0, sx = 0, sy = 0, sw = 0, top = ink.H, bot = 0;

  for (let n = 0; n < ink.spots.length; n += 1) {
    const v = ink.ink[ink.spots[n]];

    if (v <= 40) continue;

    const x = ink.spots[n] % ink.W, y = (ink.spots[n] - x) / ink.W;

    if (x < a) a = x;
    if (x > b) b = x;
    sx += x * v; sy += y * v; sw += v;
    if (y < top) top = y;
    if (y > bot) bot = y;
  }

  return {
    x0: a <= b ? a : 0, x1: a <= b ? b + 1 : ink.W,
    y0: top <= bot ? top : 0, y1: top <= bot ? bot + 1 : ink.H,
    mx: sw ? sx / sw : ink.W / 2, my: sw ? sy / sw : ink.H / 2,
  };
};

export interface Placement {
  width: number;
  height: number;
  marginX: number;
  shiftX: number;
  shiftY: number;
}

/**
 * Sizes a written greeting for a box and centers it by its ink. A greeting wider than the box shrinks to fit.
 * The eye centers a word between its outline and its weight, so the middle used is halfway between the two.
 */
export const centerInk = (ink: Pick<Ink, 'W' | 'H' | 'F'>, bounds: InkBounds, size: number, boxWidth: number): Placement => {
  const sc = size / ink.F, fit = Math.min(1, boxWidth / ((bounds.x1 - bounds.x0) * sc));
  const midX = ((bounds.x0 + bounds.x1) / 2 + bounds.mx) / 2, midY = ((bounds.y0 + bounds.y1) / 2 + bounds.my) / 2;

  return {
    width: ink.W * sc * fit,
    height: ink.H * sc * fit,
    marginX: -ink.W * sc * fit / 2,
    shiftX: (ink.W / 2 - midX) * sc * fit,
    shiftY: (ink.H / 2 - midY) * sc * fit,
  };
};
