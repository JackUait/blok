/**
 * The find bar's Replace button: two arrows that chase each other round a loop.
 * The second arrow is the first turned half a turn about the canvas centre.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUpSmall16, IconArrowUpSmall20, IconReplaceLoop16, IconReplaceLoop20 } from '../../../../src/components/icons';

const pathsOf = (markup: string): string[] =>
  [...new DOMParser().parseFromString(markup, 'image/svg+xml').querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '');

/** How many numbers each absolute command takes, and which of them are x and y. */
const SHAPE: Record<string, { size: number; x: number[]; y: number[] }> = {
  M: { size: 2, x: [0], y: [1] },
  L: { size: 2, x: [0], y: [1] },
  H: { size: 1, x: [0], y: [] },
  V: { size: 1, x: [], y: [0] },
  A: { size: 7, x: [5], y: [6] },
};

interface Step {
  command: string;
  numbers: number[];
}

const stepsOf = (d: string): Step[] => [...d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)].map(([, command = '', args = '']) => ({
  command,
  numbers: (args.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number),
}));

/** The same path turned half a turn about the centre of a `size` canvas. */
const turned = (steps: Step[], size: number): Step[] => steps.map(({ command, numbers }) => {
  const shape = SHAPE[command];

  return {
    command,
    numbers: numbers.map((value, index) => shape.x.includes(index) || shape.y.includes(index) ? size - value : value),
  };
});

/**
 * Each drawn piece as text, sorted: a line by its two ends in either order, an arc as written.
 * Needs absolute commands. The order of the pieces and of a line's ends is not part of the picture.
 */
const piecesOf = (steps: Step[]): string[] => {
  let pen = [0, 0];
  const pieces: string[] = [];

  for (const { command, numbers } of steps) {
    const { x, y } = SHAPE[command];
    const end = [x.length > 0 ? numbers[x[0]] : pen[0], y.length > 0 ? numbers[y[0]] : pen[1]];

    if (command === 'A') {
      pieces.push(`A ${numbers.slice(0, 5).join(' ')} from ${pen.join(' ')} to ${end.join(' ')}`);
    } else if (command !== 'M') {
      pieces.push(`line ${[pen.join(' '), end.join(' ')].sort().join(' / ')}`);
    }
    pen = end;
  }

  return pieces.sort();
};

const spanOf = (steps: Step[], axis: 'x' | 'y'): [number, number] => {
  const values = steps.flatMap(({ command, numbers }) => SHAPE[command][axis].map((index) => numbers[index]));

  return [Math.min(...values), Math.max(...values)];
};

describe.each([
  { size: 20, loop: IconReplaceLoop20, arrow: IconArrowUpSmall20 },
  { size: 16, loop: IconReplaceLoop16, arrow: IconArrowUpSmall16 },
])('IconReplaceLoop$size', ({ size, loop, arrow }) => {
  const [first = '', second = ''] = pathsOf(loop);

  it('is written in absolute commands, so the two arrows can be compared', () => {
    for (const { command, numbers } of [...stepsOf(first), ...stepsOf(second)]) {
      expect(Object.keys(SHAPE)).toContain(command);
      expect(numbers).toHaveLength(SHAPE[command].size);
    }
  });

  it('draws the second arrow as the first turned half a turn', () => {
    expect(piecesOf(stepsOf(second))).toEqual(piecesOf(turned(stepsOf(first), size)));
  });

  it('sits on the centre of its canvas', () => {
    const all = [...stepsOf(first), ...stepsOf(second)];

    expect((spanOf(all, 'x')[0] + spanOf(all, 'x')[1]) / 2).toBe(size / 2);
    expect((spanOf(all, 'y')[0] + spanOf(all, 'y')[1]) / 2).toBe(size / 2);
  });

  // It sits beside the small arrows: a little taller than one, and under a full-size icon.
  it('is small, but not smaller than the arrows beside it', () => {
    const all = [...stepsOf(first), ...stepsOf(second)];
    const tall = spanOf(all, 'y')[1] - spanOf(all, 'y')[0];
    const arrowTall = Number(/M\d+ ([\d.]+)[Vv]/.exec(arrow)?.[1]) - size / 2;

    expect(tall).toBeGreaterThanOrEqual(arrowTall * 2);
    expect(tall).toBeLessThanOrEqual(size * 0.6);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(loop).toContain('stroke-width="1.25"');
    expect(loop).toContain('stroke-linecap="round"');
    expect(loop).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
