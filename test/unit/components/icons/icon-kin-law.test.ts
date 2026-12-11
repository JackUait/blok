/**
 * Icon kin law. Parts that recur across icons (a frame, a chevron, a dot, the letter H) are drawn
 * the same in every icon that carries them. The groups live in icon-kin.json: each names a
 * reference part, the members that must match it, and copies kept different on purpose, with
 * the reason. How to use it when you draw or change an icon: src/components/icons/README.md,
 * "Kin parts".
 */
import { describe, expect, it } from 'vitest';
import * as Icons from '../../../../src/components/icons';
import registry from './icon-kin.json';
import { boxOf, distance, partsOf, shapeOf, type Part } from './kin-geometry';

interface KinGroup {
  name: string;
  size: number;
  kind: 'shape' | 'lines' | 'glyph' | 'dot' | 'scaled';
  reference: string;
  part: string;
  members: string[];
  scaled?: string[];
  kept?: Record<string, string>;
  unrelated?: Record<string, string>;
}

const kin = registry.kin as KinGroup[];
const meaning = registry.meaning as Record<string, string[]>;

/** Largest gap, in canvas units, a member may have from its reference. */
const MATCH = 0.05;
/** A part this close to a group's reference, but not in the group, is a near miss. */
const NEAR = 0.25;
/** Within a member, any part this close to the reference counts as its copy of the part, and must match. */
const COPY = 0.5;

const icons = Object.entries<unknown>(Icons).filter((e): e is [string, string] => e[0].startsWith('Icon') && typeof e[1] === 'string');
const markup = new Map(icons);
const family = (name: string): string => name.replace(/^Icon/, '').replace(/(16|20)$/, '');

const parts = new Map<string, Part[]>(icons.map(([n, svg]) => [n, partsOf(svg)]));
/**
 * The reference icon's own copy of the part: the registry's `part` only says where to look, so a redraw of the
 * reference is measured too.
 */
const template = (g: KinGroup): Part[] => {
  const own = parts.get(g.reference) ?? [];

  return partsOf(`<svg viewBox="0 0 ${g.size} ${g.size}">${g.part}</svg>`).map((want) => own
    .map((p) => [p, distance(shapeOf([want]), shapeOf([p]), 'place')] as const)
    .sort((a, b) => a[1] - b[1])[0]?.[0] ?? want);
};

const isLine = (p: Part): boolean => {
  if (p.closed) {
    return false;
  }
  const [a, b] = [p.points[0], p.points.at(-1) ?? p.points[0]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;

  return p.points.every(([x, y]) => Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / len < 0.05);
};
const isDot = (p: Part): boolean => p.tag === 'circle' && p.paint === 'fill';
const paintFits = (a: Part, b: Part): boolean => a.paint === b.paint || (a.closed && b.closed && a.stroked && b.stroked);

/** A part of an icon outside group g that nearly matches g's reference part r: one message, or none. */
const nearMiss = (g: KinGroup, r: Part, name: string, p: Part): string[] => {
  if (g.kind === 'dot') {
    const gap = isDot(p) ? Math.abs((p.r ?? 0) - (r.r ?? 0)) : Infinity;

    return gap > 0.01 && gap <= 0.15 ? [`${name}: a dot of r ${p.r}, next to "${g.name}" (r ${r.r})`] : [];
  }
  if (p.closed !== r.closed || !paintFits(r, p) || isLine(p) || isDot(p)) {
    return [];
  }
  const rb = boxOf(r.points);
  const pb = boxOf(p.points);
  const fits = (Math.abs(pb.w - rb.w) <= 0.7 && Math.abs(pb.h - rb.h) <= 0.7) || (Math.abs(pb.w - rb.h) <= 0.7 && Math.abs(pb.h - rb.w) <= 0.7);

  if (!fits) {
    return [];
  }
  const d = distance(shapeOf([r]), shapeOf([p]), 'moved');

  return d <= NEAR ? [`${name}: a part ${d.toFixed(2)} from "${g.name}" (${g.size}): add it as a member, or as kept or unrelated with a reason`] : [];
};

/**
 * How far the member's copies of the part are from the reference, in canvas units: the gap of its worst copy
 * (an icon may draw the part twice, like a pair of arrowheads), or of its closest part when no copy comes near.
 */
const gapOf = (g: KinGroup, name: string): number => {
  const ref = template(g);
  const own = parts.get(name) ?? [];
  const mode = g.scaled?.includes(name) ? 'scaled' : 'moved';
  const worst = (gaps: number[], near: number): number => {
    const copies = gaps.filter((d) => d <= near);

    return copies.length > 0 ? Math.max(...copies) : Math.min(Infinity, ...gaps);
  };

  if (g.kind === 'dot') {
    return worst(own.filter(isDot).map((p) => Math.abs((p.r ?? 0) - (ref[0].r ?? 0))), 0.15);
  }
  if (g.kind === 'lines') {
    // every reference line must sit exactly on one of the member's lines
    return Math.max(...ref.map((line) => Math.min(...own.map((p) => distance(shapeOf([line]), shapeOf([p]), 'place')))));
  }
  if (g.kind === 'glyph') {
    const byElement = new Map<number, Part[]>();

    for (const p of own) {
      byElement.set(p.element, [...(byElement.get(p.element) ?? []), p]);
    }

    return worst([...byElement.values()].filter((list) => list.length === ref.length && list.every((p) => !p.closed))
      .map((list) => distance(shapeOf(ref), shapeOf(list), mode)), COPY);
  }
  const [r] = ref;

  return worst(own.filter((p) => p.closed === r.closed && paintFits(r, p)).map((p) => distance(shapeOf([r]), shapeOf([p]), mode)), COPY);
};

describe('icon kin law', () => {
  it('names only icons that exist, each once per group', () => {
    const broken = kin.flatMap((g) => {
      const names = [g.reference, ...g.members, ...Object.keys(g.kept ?? {}), ...Object.keys(g.unrelated ?? {})];

      return names.filter((n, i) => !markup.has(n) || names.indexOf(n) !== i).map((n) => `${g.name} ${g.size}: ${n}`);
    });

    expect(broken).toEqual([]);
  });

  it('gives every kept or unrelated copy a reason', () => {
    const silent = kin.flatMap((g) => Object.entries({ ...g.kept, ...g.unrelated }).filter(([, why]) => why.trim().length < 8).map(([n]) => `${g.name}: ${n}`));

    expect(silent).toEqual([]);
  });

  it.each(kin.map((g) => [`${g.name} ${g.size}`, g] as const))('%s: the reference still draws the part', (_label, g) => {
    const own = parts.get(g.reference) ?? [];
    const lost = partsOf(`<svg viewBox="0 0 ${g.size} ${g.size}">${g.part}</svg>`)
      .filter((want) => !own.some((p) => distance(shapeOf([want]), shapeOf([p]), 'place') <= MATCH));

    expect(lost).toHaveLength(0);
  });

  it.each(kin.map((g) => [`${g.name} ${g.size}`, g] as const))('%s: every member matches the reference', (_label, g) => {
    const off = g.members.map((n) => [n, gapOf(g, n)] as const).filter(([, d]) => !(d <= MATCH)).map(([n, d]) => `${n} is ${d.toFixed(2)} off`);

    expect(off).toEqual([]);
  });

  it('flags a part that nearly matches a kin group without being in it', () => {
    const near: string[] = [];

    for (const g of kin.filter((k) => k.kind === 'shape' || k.kind === 'dot')) {
      const listed = new Set([g.reference, ...g.members, ...Object.keys(g.kept ?? {}), ...Object.keys(g.unrelated ?? {})]);
      const [r] = template(g);

      near.push(...icons
        .filter(([name]) => !listed.has(name) && name.endsWith(String(g.size)))
        .flatMap(([name]) => (parts.get(name) ?? []).flatMap((p) => nearMiss(g, r, name, p))));
    }

    expect([...new Set(near)]).toEqual([]);
  });

  it('puts every icon in exactly one meaning group', () => {
    const owners = new Map<string, string[]>();

    for (const [group, list] of Object.entries(meaning)) {
      for (const f of list) {
        owners.set(f, [...(owners.get(f) ?? []), group]);
      }
    }
    const families = [...new Set(icons.map(([n]) => family(n)))];

    expect(families.filter((f) => owners.get(f)?.length !== 1)).toEqual([]);
    expect([...owners.keys()].filter((f) => !families.includes(f))).toEqual([]);
  });
});
