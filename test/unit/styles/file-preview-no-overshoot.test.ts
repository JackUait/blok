/**
 * The file preview dialog lands once: no easing that flies past its size and hops back.
 * jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/file.css'), 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const previewBodies = (): string[] => {
  const bodies: string[] = [];

  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(/,(?![^(]*\))/).map((s) => s.trim());

    if (selectors.some((s) => /\.blok-file-preview(?![\w-])/.test(s))) {
      bodies.push(match[2]);
    }
  }

  return bodies;
};

const bezierYs = (body: string): number[] =>
  [...body.matchAll(/cubic-bezier\(\s*([^)]*)\)/g)].flatMap((m) => {
    const [, y1, , y2] = m[1].split(',').map((n) => Number(n.trim()));

    return [y1, y2];
  });

describe('file preview dialog', () => {
  it('opens and closes without overshoot', () => {
    const bodies = previewBodies();

    expect(bodies.length).toBeGreaterThan(0);

    const ys = bodies.flatMap(bezierYs);

    expect(ys.length).toBeGreaterThan(0);
    expect(ys.filter((y) => y < 0 || y > 1)).toEqual([]);
  });
});
