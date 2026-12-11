/**
 * Gaps and counters that used to close at true size. Each test names the
 * opening it keeps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as Icons from '../../../../src/components/icons';

const STROKE = 1.25;

const svgOf = (name: string): SVGSVGElement => {
  const icon: unknown = Object.entries(Icons).find(([key]) => key === name)?.[1];
  const svg = typeof icon === 'string' ? new DOMParser().parseFromString(icon, 'image/svg+xml').querySelector('svg') : null;

  if (svg === null) {
    throw new Error(`Missing ${name}`);
  }

  return svg;
};

const pathsOf = (name: string): string[] => [...svgOf(name).querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '');

const numbers = (d: string): number[] => (d.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);

const attr = (element: Element | null, name: string): number => Number(element?.getAttribute(name));

describe('optical fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([['20'], ['16']])('IconEyeSlash%s: a solid pupil, the size of the open eye\'s iris, under the slash', (size) => {
    const pupil = svgOf(`IconEyeSlash${size}`).querySelector('circle');
    const iris = svgOf(`IconPreview${size}`).querySelector('circle');

    expect(pupil?.getAttribute('fill')).toBe('currentColor');
    expect(pupil?.hasAttribute('stroke')).toBe(false);
    expect(['cx', 'cy', 'r'].map((name) => attr(pupil, name))).toEqual(['cx', 'cy', 'r'].map((name) => attr(iris, name)));
    expect(pathsOf(`IconEyeSlash${size}`)[0]).toBe(pathsOf(`IconPreview${size}`)[0]);
  });

  it.each([['IconEmojiSparkles20'], ['IconEmojiSparkles16'], ['IconEmojiNavSparkles20'], ['IconEmojiNavSparkles16']])(
    '%s: the small star is solid, the large one stays an outline',
    (name) => {
      const [large, small] = [...svgOf(name).querySelectorAll('path')];

      expect(small?.getAttribute('fill')).toBe('currentColor');
      expect(small?.getAttribute('stroke')).toBe('currentColor');
      expect(large?.hasAttribute('fill')).toBe(false);
    },
  );

  it('IconAlarm16: bells one and a half units clear of the dial, hands inside it', () => {
    const face = svgOf('IconAlarm16').querySelector('circle');
    const [hands = '', bells = ''] = pathsOf('IconAlarm16');
    const [bellRadius = 0] = numbers(bells.split('A')[1] ?? '');
    const [, handTop = 0] = numbers(hands);

    expect(bellRadius - attr(face, 'r') - STROKE).toBeGreaterThanOrEqual(1.5);
    expect(handTop - (attr(face, 'cy') - attr(face, 'r')) - STROKE).toBeGreaterThanOrEqual(1.25);
  });

  it('IconWarning16: the dot one unit clear of the base and of its stem', () => {
    const [triangle = '', stem = '', dot = ''] = pathsOf('IconWarning16');
    const [, stemTop = 0, stemLength = 0] = numbers(stem);
    const [, dotY = 0] = numbers(dot);
    // The base is the triangle's only horizontal run; its y is the lowest point drawn.
    const baseY = 13.25;

    expect(triangle).toContain('h-9.5');
    expect(baseY - dotY - STROKE).toBeGreaterThanOrEqual(1);
    expect(dotY - (stemTop + stemLength) - STROKE).toBeGreaterThanOrEqual(1);
  });

  it.each([['20', 0.9], ['16', 1]] as const)('IconEmojiLightbulb%s: the base stands clear of the neck', (size, clear) => {
    const [glass = '', base = ''] = pathsOf(`IconEmojiLightbulb${size}`);
    const [, neckY = 0] = numbers(glass);
    const [, baseY = 0] = numbers(base);

    expect(Number((baseY - neckY - STROKE).toFixed(2))).toBeGreaterThanOrEqual(clear);
  });

  it('IconAskAiSimplify16: the turn is wide enough for both passes', () => {
    const points = numbers(pathsOf('IconAskAiSimplify16')[0] ?? '');
    const xs = points.filter((_n, i) => i % 2 === 0);
    // The rising pass peaks near x 7.75 and the return pass comes down at x 9 or more.
    const returnX = Math.min(...xs.slice(9, 13));

    expect(returnX - 7.75).toBeGreaterThanOrEqual(STROKE);
  });
});
