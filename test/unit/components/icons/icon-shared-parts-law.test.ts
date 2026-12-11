/**
 * Shared parts law. A part that two icons draw with the same text is written once, as a named constant at the top of
 * src/components/icons/index.ts, and each icon interpolates it. So a part cannot drift in one icon and not the other.
 * See "Kin parts" in src/components/icons/README.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(__dirname, '../../../../src/components/icons/index.ts'), 'utf8');

/** Each icon's template body, as written in the source. */
const bodies = [...SOURCE.matchAll(/export const (Icon\w+) = `([\s\S]*?)`;/g)].map((m) => ({ name: m[1], body: m[2] }));

/** Literal text only: interpolated constants are cut out, so they split what is around them. */
const literal = (text: string): string[] => text.split(/\$\{[^}]*\}/);

/** Text drawn by two icons of one canvas size. A 16 and a 20 drawing are different parts even when the text matches. */
const repeated = (items: { name: string; text: string }[]): string[] => {
  const where = new Map<string, Set<string>>();

  for (const { name, text } of items) {
    const key = `${name.slice(-2)} ${text}`;

    where.set(key, (where.get(key) ?? new Set()).add(name));
  }

  return [...where].filter(([, names]) => names.size > 1).map(([text, names]) => `${text} in ${[...names].sort().join(', ')}`);
};

/** The constants defined at the top of the file, by name. */
const constants = new Map([...SOURCE.matchAll(/^const ([A-Z][A-Z0-9_]*) = '([^']*)';$/gm)].map((m) => [m[1], m[2]]));

describe('shared parts law', () => {
  it('reads the icons and their shared parts', () => {
    expect(bodies.length).toBeGreaterThan(400);
    expect(constants.size).toBeGreaterThan(20);
  });

  it('writes an element that two icons draw the same once, as a shared part', () => {
    const elements = bodies.flatMap(({ name, body }) => literal(body)
      .flatMap((piece) => [...piece.matchAll(/<(?:path|circle|rect|ellipse)\b[^>]*?\/>/g)].map((m) => ({ name, text: m[0] }))));

    expect(repeated(elements)).toEqual([]);
  });

  it('writes a stroke that two icons draw the same once, as a shared part', () => {
    // An absolute subpath (it starts with M) inside a path's d. A relative one (m) depends on the stroke before it.
    const strokes = bodies.flatMap(({ name, body }) => [...body.matchAll(/\sd="([^"]*)"/g)]
      .flatMap((m) => literal(m[1]).flatMap((piece) => piece.split(/(?=[Mm])/)).filter((s) => s.startsWith('M') && /[A-Za-z].*[A-Za-z]/.test(s)).map((text) => ({ name, text }))));

    expect(repeated(strokes)).toEqual([]);
  });

  it('draws a shared part through its constant, never as a copy of its text', () => {
    const values = new Map([...constants].map(([name, value]) => [value, name]));
    const copies = bodies.flatMap(({ name, body }) => literal(body).flatMap((piece) => [
      ...[...piece.matchAll(/<(?:path|circle|rect|ellipse)\b[^>]*?\/>/g)].map((m) => m[0]),
      ...[...piece.matchAll(/\sd="([^"]*)"/g)].flatMap((m) => m[1].split(/(?=[Mm])/)),
    ]).filter((text) => values.has(text) && values.get(text)?.slice(-2) === name.slice(-2)).map((text) => `${name}: ${values.get(text)}`));

    expect(copies).toEqual([]);
  });

  it('uses every shared part in two icons or more', () => {
    const lonely = [...constants.keys()].filter((name) => bodies.filter(({ body }) => body.includes(`\${${name}}`)).length < 2);

    expect(lonely).toEqual([]);
  });
});

type Point = [number, number];

/** Reads one subpath from the pen point `at`. Points is null when it has a command other than M, L, H or V. */
const subpath = (text: string, from: Point): { at: Point; points: Point[] | null } => {
  const tokens = text.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? [];
  const points: Point[] = [];
  let at = from;
  let cmd = '';

  for (let i = 0; i < tokens.length;) {
    if (/[a-zA-Z]/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    const rel = cmd === cmd.toLowerCase();
    const c = cmd.toLowerCase();

    if (c === 'h' || c === 'v') {
      const v = Number(tokens[i++]);

      at = c === 'h' ? [v + (rel ? at[0] : 0), at[1]] : [at[0], v + (rel ? at[1] : 0)];
    } else if (c === 'm' || c === 'l') {
      at = [Number(tokens[i++]) + (rel ? at[0] : 0), Number(tokens[i++]) + (rel ? at[1] : 0)];
    } else {
      // The pen stays at the last straight point; the next subpath starts from there.
      return { at, points: null };
    }
    points.push(at);
  }

  return { at, points };
};

/** Every literal subpath of a d, in absolute points, with its text. Only M, L, H, V and their relative forms. */
const polylines = (d: string): { text: string; points: Point[] }[] => {
  const out: { text: string; points: Point[] }[] = [];
  let at: Point = [0, 0];

  for (const text of d.split(/(?=[Mm])/)) {
    const read = subpath(text, at);

    at = read.at;
    if (read.points) {
      out.push({ text, points: read.points });
    }
  }

  return out;
};

/** Three points with two arms of equal length at a right angle: a chevron, an arrowhead or a corner. */
const isChevron = (p: Point[]): boolean => {
  if (p.length !== 3) {
    return false;
  }
  const a = [p[0][0] - p[1][0], p[0][1] - p[1][1]];
  const b = [p[2][0] - p[1][0], p[2][1] - p[1][1]];

  return Math.abs(Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1])) < 1e-6 && Math.abs(a[0] * b[0] + a[1] * b[1]) < 1e-6;
};

/** Every d written as literal text in the file: in icons and in shared parts. */
const literalDs = [...SOURCE.matchAll(/\sd="([^"]*)"/g)].flatMap((m) => literal(m[1]));

describe('shared part builders', () => {
  it('draws every chevron and arrowhead with chevron()', () => {
    const inline = literalDs.flatMap(polylines).filter(({ points }) => isChevron(points)).map(({ text }) => text);

    expect(inline).toEqual([]);
  });

  it('draws every cross with cross()', () => {
    const inline = literalDs.flatMap((d) => {
      const lines = polylines(d).filter(({ points }) => points.length === 2);

      return lines.slice(1).filter(({ points: [c, e] }, i) => {
        const [[a, b]] = [lines[i].points];

        return Math.abs(a[0] + b[0] - c[0] - e[0]) < 1e-6 && Math.abs(a[1] + b[1] - c[1] - e[1]) < 1e-6
          && Math.abs((b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1])) < 1e-6 && Math.abs(b[0] - a[0]) === Math.abs(b[1] - a[1]);
      }).map(({ text }) => text);
    });

    expect(inline).toEqual([]);
  });

  it('draws the grip, accent and small dots with dot()', () => {
    const inline = [...SOURCE.matchAll(/<circle [^>]*\br="(1\.25|1|0\.75)" fill="currentColor"\/>/g)].map((m) => m[0]);

    expect(inline).toEqual([]);
  });

  it('marks every builder call pure, so an unused icon still drops out of the bundle', () => {
    expect([...SOURCE.matchAll(/\$\{(?!\/\*#__PURE__\*\/ )(chevron|cross|dot)\(/g)].map((m) => m[0])).toEqual([]);
  });
});
