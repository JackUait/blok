/**
 * One style for every digit drawn in an icon: open forms, one bowl per icon
 * size, and curves that run smooth into straights.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as Icons from '../../../../src/components/icons';

const iconOf = (name: string): string => {
  const icon: unknown = Object.entries(Icons).find(([key]) => key === name)?.[1];

  if (typeof icon !== 'string') {
    throw new Error(`Missing ${name}`);
  }

  return icon;
};

/** The digit is always the last path of its icon. */
const digitOf = (name: string): string => {
  const paths = [...new DOMParser().parseFromString(iconOf(name), 'image/svg+xml').querySelectorAll('path')];

  return paths.at(-1)?.getAttribute('d') ?? '';
};

const lettersOf = (d: string): string => d.replace(/[^a-z]/gi, '').toLowerCase();

const numbers = (text: string): number[] => (text.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);

/** The radius of the last arc command; the bowl is always drawn last. */
const bowlRadiusOf = (d: string): number => numbers(d.split(/a/i).at(-1) ?? '')[0] ?? 0;

/** Icon families, with the bowl radius every round digit of that family shares. */
const FAMILIES = [
  { prefix: 'IconH', size: '20', bowl: 2, stroke: 1.25 },
  { prefix: 'IconH', size: '16', bowl: 1.75, stroke: 1.25 },
  { prefix: 'IconToggleH', size: '20', bowl: 1.5, stroke: 1.25 },
  { prefix: 'IconToggleH', size: '16', bowl: 1.31, stroke: 1.1 },
];

const each = FAMILIES.map((family) => [`${family.prefix}*${family.size}`, family] as const);

describe('digit style', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(each)('%s: the 2, 3, 5 and 6 share one bowl', (_label, { prefix, size, bowl }) => {
    for (const level of [2, 3, 5, 6]) {
      expect(bowlRadiusOf(digitOf(`${prefix}${level}${size}`))).toBe(bowl);
    }
  });

  it.each([['20', 2], ['16', 1.75]] as const)('superscript and subscript at %s use the heading\'s 2', (size, bowl) => {
    for (const name of [`IconSuperscript${size}`, `IconSubscript${size}`]) {
      expect(bowlRadiusOf(digitOf(name))).toBe(bowl);
      expect(lettersOf(digitOf(name))).toBe('mach');
    }
    expect(digitOf(`IconSubscript${size}`)).toBe(digitOf(`IconH2${size}`));
  });

  it.each(each)('%s: the 2 runs from its bowl to its foot in one curve', (_label, { prefix, size }) => {
    const d = digitOf(`${prefix}2${size}`);
    const [handleX] = numbers(d.split('c')[1] ?? '');

    expect(lettersOf(d)).toBe('mach');
    // The curve leaves the bowl straight down, so the join has no corner.
    expect(handleX).toBe(0);
  });

  it.each(each)('%s: the 3 is two bowls, the top one smaller', (_label, { prefix, size, bowl }) => {
    const d = digitOf(`${prefix}3${size}`);
    const [top = 0] = numbers(d.split('a')[1] ?? '');

    expect(lettersOf(d)).toBe('maa');
    expect(top).toBeLessThan(bowl);
  });

  it.each(each)('%s: the 4 is open at the top', (_label, { prefix, size, stroke }) => {
    const [diagonal = '', stem = ''] = digitOf(`${prefix}4${size}`).match(/M[^M]+/g) ?? [];
    const [, apexY = 0] = numbers(diagonal);
    const [stemX = 0, stemTop = 0] = numbers(stem);
    const [apexX = 0] = numbers(diagonal);

    expect(digitOf(`${prefix}4${size}`).match(/M/g)).toHaveLength(2);
    expect(lettersOf(stem)).toBe('mv');
    // The stem starts below the apex and to its right, so no closed counter forms.
    expect(stemTop - apexY).toBeGreaterThanOrEqual(stroke + 0.5);
    expect(stemX).toBeGreaterThan(apexX);
  });

  it.each(each)('%s: the flag of the 5 stands clear of its bowl', (_label, { prefix, size, bowl, stroke }) => {
    const d = digitOf(`${prefix}5${size}`);
    const [, flagY = 0] = numbers(d);
    const [, neck = 0] = numbers(d.split('l')[1] ?? '');
    const chord = numbers(d).at(-1) ?? 0;
    const bowlTop = flagY + neck + chord / 2 - bowl;

    expect(lettersOf(d)).toBe('mhla');
    expect(bowlTop - flagY - stroke).toBeGreaterThanOrEqual(0.75);
  });

  it.each(each)('%s: the 6 is one swept stem into its bowl, with no hook', (_label, { prefix, size }) => {
    const d = digitOf(`${prefix}6${size}`);
    const [startX = 0, startY = 0] = numbers(d);
    const curve = numbers(d.split(/c/i)[1]?.split('a')[0] ?? '');
    const relative = d.includes('c');
    const [handleX = 0, handleY = 0] = curve;

    expect(lettersOf(d)).toMatch(/^mca+$/);
    // The first handle sits below and left of the start: the stem only ever descends.
    expect(relative ? handleX : handleX - startX).toBeLessThan(0);
    expect(relative ? handleY : handleY - startY).toBeGreaterThan(0);
  });

  it.each([['20', 5.5, 5.5], ['16', 4.5, 4.5]] as const)('numbered list at %s: both numerals are %s tall', (size, one, two) => {
    const [first = '', second = ''] = digitOf(`IconListNumbered${size}`).match(/M[^M]+/g) ?? [];
    const stem = numbers(first.split(/v/i)[1] ?? '')[0] ?? 0;
    const [, bowlY = 0] = numbers(second);
    const bowl = bowlRadiusOf(second);
    const drop = numbers(second.split('c')[1] ?? '').at(5) ?? 0;

    expect(Math.abs(stem)).toBe(one);
    expect(bowl + drop).toBe(two);
    expect(lettersOf(second)).toBe('mach');
    expect(bowlY - bowl).toBeGreaterThanOrEqual(size === '20' ? 3 : 2);
  });
});
