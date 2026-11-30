/**
 * The file card sits flat on the page: a border, no drop shadow.
 * jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/file.css'), 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const cardBodies = (): string[] => {
  const bodies: string[] = [];

  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(/,(?![^(]*\))/).map((s) => s.trim());

    if (selectors.some((s) => /\.blok-file-card(?![\w-])/.test(s))) {
      bodies.push(match[2]);
    }
  }

  return bodies;
};

describe('file card', () => {
  it('has no drop shadow in any state', () => {
    const bodies = cardBodies();

    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.filter((body) => /box-shadow\s*:/.test(body))).toEqual([]);
  });
});
