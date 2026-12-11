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
