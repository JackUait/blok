/**
 * Every motion in the video player lands once: nothing flies past its mark and
 * hops back. jsdom has no CSS, so this reads the source.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf-8');
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');

const css = strip(read('src/styles/video.css'));
const colors = strip(read('src/styles/colors.css'));
const scripts = readdirSync(resolve(root, 'src/tools/video'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name, source: read(`src/tools/video/${name}`) }));

/** Every value a token takes anywhere in the palette (light and dark blocks). */
const tokenValues = (name: string): string[] =>
  [...colors.matchAll(new RegExp(`${name}\\s*:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim());

/** Swaps each var() for every value its token can take, recursively. */
const resolveVars = (value: string, depth = 0): string[] => {
  const match = value.match(/var\((--[\w-]+)(?:\s*,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/);

  if (!match || depth > 8) return [value];
  const options = [...tokenValues(match[1]), ...(match[2] ? [match[2].trim()] : [])];

  // An unknown token must not drop the curves beside it.
  if (options.length === 0) return [value.replace(match[0], '')];

  return options.flatMap((option) => resolveVars(value.replace(match[0], option), depth + 1));
};

describe('video motion lands once', () => {
  describe('easing curves', () => {
    const declarations = [...css.matchAll(/(?:transition|animation|transition-timing-function|animation-timing-function)\s*:\s*([^;}]+)/g)].map((m) => m[1]);
    const curves = [
      ...declarations.flatMap((d) => resolveVars(d)).map((d) => ({ where: 'video.css', value: d })),
      ...scripts.map(({ name, source }) => ({ where: name, value: source })),
    ];

    it('reads the curves it judges', () => {
      expect(declarations.length).toBeGreaterThan(20);
      expect(declarations.every((d) => resolveVars(d).length > 0)).toBe(true);
      expect(curves.some(({ value }) => value.includes('cubic-bezier'))).toBe(true);
    });

    it('never uses a cubic-bezier whose y points leave 0..1', () => {
      const offenders = curves.flatMap(({ where, value }) =>
        [...value.matchAll(/cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/g)]
          .filter((m) => [m[2], m[4]].some((y) => Number(y) < 0 || Number(y) > 1))
          .map((m) => `${where}: ${m[0]}`));

      expect([...new Set(offenders)]).toEqual([]);
    });

    it('never uses a linear() easing, which can bounce', () => {
      expect(curves.filter(({ value }) => /\blinear\(/.test(value)).map(({ where }) => where)).toEqual([]);
    });
  });

  describe('keyframes', () => {
    type Frame = { at: number; opacity?: number; transform?: Map<string, number> };

    /** Splits a transform into numbered parts: `translate.0`, `scale.1`, `rotate.0`. */
    const parts = (transform: string): Map<string, number> => {
      const calls = transform === 'none' ? [] : [...transform.matchAll(/(\w+)\(([^()]*(?:\([^()]*\))*[^()]*)\)/g)];

      return new Map(calls.flatMap(([, fn, args]) => {
        const values = args.split(/\s*,\s*|\s+/);
        const offset = fn.endsWith('Y') ? 1 : 0;
        // scale(n) is scale(n, n).
        const spread = fn === 'scale' && values.length === 1 ? [values[0], values[0]] : values;

        return spread
          .map((raw, i): [string, string] => [`${fn.replace(/[XY]$/, '')}.${i + offset}`, raw])
          // calc()/var() parts cannot be judged by reading; skip them.
          .filter(([, raw]) => /^-?[\d.]+(px|%|deg|turn)?$/.test(raw))
          .map(([key, raw]): [string, number] => [key, parseFloat(raw)]);
      }));
    };

    /** The text between a keyframes block's braces, matching nested braces. */
    const bodyFrom = (start: number): string => {
      const ends = [...css.slice(start)].reduce<{ depth: number; end: number }>((acc, ch, i) => {
        if (acc.end >= 0) return acc;
        const depth = acc.depth + (ch === '{' ? 1 : 0) - (ch === '}' ? 1 : 0);

        return { depth, end: depth === 0 ? i : -1 };
      }, { depth: 1, end: -1 });

      return css.slice(start, start + ends.end);
    };

    const offsetOf = (selector: string): number => {
      if (selector === 'from') return 0;

      return selector === 'to' ? 100 : parseFloat(selector);
    };

    const framesOf = (body: string): Frame[] =>
      [...body.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors, decls]) => {
        const opacity = decls.match(/(?:^|;)\s*opacity\s*:\s*([\d.]+)/)?.[1];
        const transform = decls.match(/(?:^|;)\s*transform\s*:\s*([^;]+)/)?.[1]?.trim();

        return selectors.split(',').map((selector) => ({
          at: offsetOf(selector.trim()),
          opacity: opacity === undefined ? undefined : Number(opacity),
          transform: transform === undefined ? undefined : parts(transform),
        }));
      }).sort((a, b) => a.at - b.at);

    const keyframes = new Map([...css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)]
      .map((m): [string, Frame[]] => [m[1], framesOf(bodyFrom((m.index ?? 0) + m[0].length))]));

    /** How often a sequence turns around (flat steps do not count). */
    const turns = (values: number[]): number => {
      const steps = values.slice(1).map((v, i) => Math.sign(v - values[i])).filter((s) => s !== 0);

      return steps.slice(1).filter((s, i) => s !== steps[i]).length;
    };

    /**
     * One leg of a motion. A leg that ends where it began is a round trip (a press
     * dip, a marquee): it may turn around once. Any other leg moves one way only,
     * so it never passes its last value.
     */
    const legOffends = (values: number[]): boolean =>
      values.length > 2 && turns(values) > (values[0] === values[values.length - 1] ? 1 : 0);

    it('reads the keyframes it judges', () => {
      ['blok-video-burst', 'blok-video-pop-glyph', 'blok-video-seek-flash-back', 'blok-video-mute-pop', 'blok-video-spin']
        .forEach((name) => expect(keyframes.has(name)).toBe(true));
    });

    it('never moves a transform past where it lands', () => {
      const offenders: string[] = [];

      keyframes.forEach((frames, name) => {
        // Carry opacity forward, so a frame without one keeps the last.
        const carried = frames.map((frame, i) => ({
          ...frame,
          opacity: frames.slice(0, i + 1).reverse().find((f) => f.opacity !== undefined)?.opacity ?? 1,
        }));
        // A part that ends at opacity 0 comes in, holds, and leaves. Its exit can move
        // the other way, so the entry (to the last frame it is still seen) and the exit
        // are judged on their own.
        const lastSeen = carried.map((f) => f.opacity > 0).lastIndexOf(true);
        const legs = carried[carried.length - 1].opacity === 0 && lastSeen > 0
          ? [carried.slice(0, lastSeen + 1), carried.slice(lastSeen)]
          : [carried];

        legs.forEach((leg) => {
          const withTransform = leg.filter((f) => f.transform !== undefined);
          const keys = new Set(withTransform.flatMap((f) => [...(f.transform?.keys() ?? [])]));

          keys.forEach((key) => {
            // A transform that leaves a part out sets it back to rest.
            const rest = key.startsWith('scale') ? 1 : 0;
            const values = withTransform.map((f) => f.transform?.get(key) ?? rest);

            if (legOffends(values)) offenders.push(`${name} ${key}: ${values.join(' → ')}`);
          });
        });
      });

      expect(offenders).toEqual([]);
    });
  });
});
