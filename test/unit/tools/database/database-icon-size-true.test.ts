/**
 * Icon size rules for the database (src/components/icons/README.md, "Size-true rules"):
 * a 16 px slot takes the `Icon<Name>16` drawing, a 20 or 24 px slot takes `Icon<Name>20`.
 * The slot's size lives in database.css, so this reads both sources.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../../src');
const sourceDir = join(root, 'tools/database');

const css = readFileSync(join(root, 'styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** The slot a selector sizes: the last database attribute before its `svg`. */
const slotOfSelector = (selector: string): string | undefined =>
  /(^|[\s>])svg$/.test(selector.trim()) ? selector.match(/data-blok-database-[a-z0-9-]+/g)?.at(-1) : undefined;

/** Every [slot, size] pair the stylesheet declares. */
const sized = [ ...css.matchAll(/([^{}]+)\{([^{}]*)\}/g) ].flatMap(([ , selectorList, body ]): Array<[string, string]> => {
  const size = /(?:^|[;\s])(?:width|inline-size):\s*([^;]+)/.exec(body)?.[1].trim();

  return size === undefined
    ? []
    : selectorList
      .split(/,(?![^(]*\))/)
      .map(slotOfSelector)
      .filter((slot): slot is string => slot !== undefined)
      .map((slot): [string, string] => [ slot, size ]);
});

/** Slot attribute -> every svg size the stylesheet gives it. */
const slotSizes = new Map<string, Set<string>>();

sized.forEach(([ slot, size ]) => slotSizes.set(slot, (slotSizes.get(slot) ?? new Set<string>()).add(size)));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return files(join(dir, entry.name));
    }

    return entry.name.endsWith('.ts') ? [ join(dir, entry.name) ] : [];
  });

/** The attribute of the element an icon on this line lands in. */
const slotOf = (lines: string[], index: number): string | undefined => {
  const line = lines[index];
  const inline = /data-blok-database-[a-z0-9-]+/.exec(line)?.[0];
  const holder = /(\w+)\.innerHTML\s*=/.exec(line)?.[1];

  if (inline !== undefined || holder === undefined) {
    return inline;
  }
  const marks = new RegExp(`\\b${holder}\\.setAttribute\\('(data-blok-database-[a-z0-9-]+)'`);
  const before = lines.slice(Math.max(0, index - 14), index).reverse();
  const after = lines.slice(index + 1, index + 9);

  return [ ...before, ...after ].map((candidate) => marks.exec(candidate)?.[1]).find((slot) => slot !== undefined);
};

/**
 * Uses the scan reads wrong. Key: `file:slot:icon`. Each needs a reason.
 */
const EXEMPT: Record<string, string> = {};

/** The one size of a line's slot, or undefined when it has none or several. */
const sizeOf = (slot: string | undefined): string | undefined => {
  const sizes = slot === undefined ? undefined : slotSizes.get(slot);

  return sizes?.size === 1 ? [ ...sizes ][0] : undefined;
};

/** The icons on a line that do not fit the slot's size. */
const misfits = (name: string, lines: string[], index: number): string[] => {
  const line = lines[index];
  const icons = /^\s*(import |\} from|Icon\w+,?\s*$)/.test(line) ? [] : line.match(/\bIcon[A-Z][A-Za-z0-9]*\b/g) ?? [];
  const slot = icons.length === 0 ? undefined : slotOf(lines, index);
  const size = sizeOf(slot);

  return size === undefined || !/^(16|20|24)px$/.test(size)
    ? []
    : icons
      .filter((icon) => icon.endsWith('16') !== (size === '16px') && EXEMPT[`${name}:${slot}:${icon}`] === undefined)
      .map((icon) => `${name}:${index + 1} ${slot} is ${size}, got ${icon}`);
};

const wrongIn = (file: string): string[] => {
  const lines = readFileSync(file, 'utf8').split('\n');

  return lines.flatMap((_line, index) => misfits(file.slice(sourceDir.length + 1), lines, index));
};

describe('database icon drawings', () => {
  it('uses the 16 drawing in a 16 px slot and the 20 drawing in a 20 or 24 px slot', () => {
    expect(files(sourceDir).flatMap(wrongIn)).toEqual([]);
  });
});
