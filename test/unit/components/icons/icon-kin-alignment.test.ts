import { describe, it, expect } from 'vitest';
import * as Icons from '../../../../src/components/icons';

/**
 * Parts that recur across icons are drawn the same in every icon that carries them.
 * The grouping comes from the icon kin lab (~/Packages/.blok-undo/icon-kin-lab).
 */
const icon = (name: string): string => {
  const value = (Icons as Record<string, unknown>)[name];

  if (typeof value !== 'string') {
    throw new Error(`${name} is not an icon string`);
  }

  return value;
};

const pathsOf = (name: string): string[] => [...icon(name).matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);

type Point = [number, number];

/** Straight-line subpaths (M, L, H, V and their relative forms) as absolute points. */
const polylines = (d: string): Point[][] => {
  const tokens = d.match(/[MLHVmlhv]|-?\d*\.?\d+/g) ?? [];
  const lines: Point[][] = [];
  let cmd = 'M';
  let x = 0;
  let y = 0;

  for (let i = 0; i < tokens.length;) {
    if (/[A-Za-z]/.test(tokens[i])) {
      cmd = tokens[i];
      i++;
    }
    const rel = cmd === cmd.toLowerCase();
    const lower = cmd.toLowerCase();

    if (lower === 'h') {
      x = Number(tokens[i++]) + (rel ? x : 0);
    } else if (lower === 'v') {
      y = Number(tokens[i++]) + (rel ? y : 0);
    } else {
      x = Number(tokens[i++]) + (rel ? x : 0);
      y = Number(tokens[i++]) + (rel ? y : 0);
    }
    if (lower === 'm') {
      lines.push([[x, y]]);
      cmd = rel ? 'l' : 'L';
    } else {
      lines.at(-1)?.push([x, y]);
    }
  }

  return lines;
};

/** The two arms of a three-point head, as vectors from its tip. */
const armsOf = ([a, tip, b]: Point[]): Point[] => [[a[0] - tip[0], a[1] - tip[1]], [b[0] - tip[0], b[1] - tip[1]]];

/** The last three-point subpath in an icon: its chevron or arrowhead. */
const headOf = (name: string): Point[] => {
  const heads = pathsOf(name).flatMap((d) => d.includes('Q') || d.includes('A') || d.includes('a') ? polylines(d.split(/(?=M)/).filter((s) => !/[QAa]/.test(s)).join('')) : polylines(d)).filter((line) => line.length === 3);
  const head = heads.at(-1);

  if (head === undefined) {
    throw new Error(`${name} has no three-point head`);
  }

  return head;
};

const mirrorX = (arms: Point[]): Point[] => arms.map(([x, y]) => [-x, y]);
const turnOver = (arms: Point[]): Point[] => arms.map(([x, y]) => [x, -y]);

describe('icon kin: shared parts are drawn the same', () => {
  it('MergeCells20 heads its arrow with the 3.5-unit chevron', () => {
    expect(turnOver(armsOf(headOf('IconMergeCells20')))).toEqual(armsOf(headOf('IconChevronDown20')));
  });

  it('MoveTo20 has the Return arrowhead, mirrored', () => {
    expect(mirrorX(armsOf(headOf('IconMoveTo20')))).toEqual(armsOf(headOf('IconReturn20')));
  });

  it.each([['IconDownload16'], ['IconUpload16']])('%s heads its arrow like ArrowDownLine16', (name) => {
    const arms = armsOf(headOf(name));
    const down = armsOf(headOf('IconArrowDownLine16'));

    expect(name === 'IconUpload16' ? turnOver(arms) : arms).toEqual(down);
  });

  it.each([['20'], ['16']])('Board%s cards round like the PageLayout tall tile', (size) => {
    const radius = (name: string): string[] => [...icon(name).matchAll(/<rect [^>]*rx="([\d.]+)"/g)].map((m) => m[1]);
    const [tall] = radius(`IconPageLayout${size}`);

    expect(radius(`IconBoard${size}`)).toEqual([tall, tall]);
  });

  it.each([['Smile'], ['Sparkles']])('the picker tab shows the emoji set\'s %s', (name) => {
    expect(icon(`IconEmojiNav${name}20`)).toBe(icon(`IconEmoji${name}20`));
    expect(icon(`IconEmojiNav${name}16`)).toBe(icon(`IconEmoji${name}16`));
  });

  it.each([['20'], ['16']])('EmojiSparkles%s sits on the quarter-unit grid', (size) => {
    const numbers = (icon(`IconEmojiSparkles${size}`).replace(/<svg[^>]*>/, '').match(/-?\d*\.?\d+/g) ?? []).map(Number);

    expect(numbers.filter((n) => Math.round(n * 4) !== n * 4)).toEqual([]);
  });
});
