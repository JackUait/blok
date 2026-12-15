import { describe, expect, it } from 'vitest';
import {
  IconFile16,
  IconFile20,
  IconFileDoc16,
  IconFileDoc20,
  IconPage16,
  IconPage20,
  IconPageEmpty16,
  IconPageEmpty20,
} from '../../../../src/components/icons';

const parse = (icon: string): Document => {
  const doc = new DOMParser().parseFromString(icon, 'image/svg+xml');

  if (doc.querySelector('svg') === null || doc.querySelector('parsererror') !== null) {
    throw new Error('invalid svg');
  }

  return doc;
};

const pathsOf = (icon: string): string[] => Array.from(parse(icon).querySelectorAll('path'), path => path.getAttribute('d') ?? '');

/** Reads `Mx yh…` strokes as [x1, y, x2]. */
const rulesOf = (d: string): number[][] =>
  Array.from(d.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)/g), ([, x, y, len]) => [Number(x), Number(y), Number(x) + Number(len)]);

/**
 * Notion's page: the folded sheet every file uses, with two equal lines low on it.
 * The lines sit under the fold and centre on the sheet, so they read as a page, not a list.
 */
describe.each([
  { size: 20, page: IconPage20, file: IconFile20, lines: [[7.25, 11.75, 12.75], [7.25, 14.25, 12.75]] },
  { size: 16, page: IconPage16, file: IconFile16, lines: [[6, 8.5, 10], [6, 11.25, 10]] },
])('IconPage$size', ({ page, file, lines }) => {
  it('is the file sheet with its fold', () => {
    const sheet = pathsOf(file);

    expect(pathsOf(page).slice(0, sheet.length)).toEqual(sheet);
    expect(parse(page).querySelectorAll('rect')).toHaveLength(0);
  });

  it('adds two equal lines, low and centred on the sheet', () => {
    const extra = pathsOf(page).slice(pathsOf(file).length);

    expect(extra).toHaveLength(1);
    expect(rulesOf(extra[0] ?? '')).toEqual(lines);
  });
});

describe('IconPageEmpty', () => {
  it('is the bare folded sheet, the same drawing as IconFile', () => {
    expect(IconPageEmpty20).toBe(IconFile20);
    expect(IconPageEmpty16).toBe(IconFile16);
  });
});

describe('IconFileDoc20', () => {
  it('takes three lines, the last short, so it reads apart from IconPage20', () => {
    const [, , lines = ''] = pathsOf(IconFileDoc20);

    expect(rulesOf(lines)).toEqual([[7.25, 9.75, 12.75], [7.25, 12.25, 12.75], [7.25, 14.75, 10.25]]);
  });

  it('keeps its own drawing at 16, apart from IconPage16', () => {
    expect(IconFileDoc16).not.toBe(IconPage16);
  });
});
