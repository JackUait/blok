import { describe, expect, it } from 'vitest';
import { clamp, comingGlow, coveredFit, ease, sceneProgress, segment, stepAt, wordGlow } from './scene-math';

describe('scene math', () => {
  it('clamps and maps a stretch of the scroll to 0..1', () => {
    expect([clamp(-1), clamp(0.4), clamp(3)]).toEqual([0, 0.4, 1]);
    expect([segment(0.1, 0.25, 0.75), segment(0.5, 0.25, 0.75), segment(0.9, 0.25, 0.75)]).toEqual([0, 0.5, 1]);
  });

  it('eases without passing its target', () => {
    const steps = Array.from({ length: 21 }, (_, i) => ease(i / 20));

    expect(steps[0]).toBe(0);
    expect(steps[20]).toBe(1);
    steps.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(steps[i]));
  });

  it('runs a pinned scene from its top to its last screen', () => {
    expect(sceneProgress(200, 3000, 1000)).toBe(0);
    expect(sceneProgress(-1000, 3000, 1000)).toBe(0.5);
    expect(sceneProgress(-2500, 3000, 1000)).toBe(1);
  });

  it('shows every step once, the last one at the very end too', () => {
    expect([stepAt(0, 11), stepAt(0.5, 11), stepAt(0.999, 11), stepAt(1, 11)]).toEqual([0, 5, 10, 10]);
  });

  it('lights words in order, all dark at the start and all lit at the end', () => {
    const at = (q: number): number[] => Array.from({ length: 22 }, (_, i) => wordGlow(q, i, 22));

    expect(at(0).every((k) => k === 0)).toBe(true);
    expect(at(1).every((k) => k === 1)).toBe(true);
    at(0.5).slice(1).forEach((k, i) => expect(k).toBeLessThanOrEqual(at(0.5)[i]));
  });

  it('lights the coming feature the scroll is on', () => {
    const at = (p: number): number[] => [0, 1, 2, 3].map((i) => comingGlow(p, i, 4));

    expect(at(0)).toEqual([1, 0, 0, 0]);
    expect(at(1)).toEqual([0, 0, 0, 1]);
    expect(at(0.375)[1]).toBe(1);
  });

  it('shrinks an editor into a narrow box and never blows it up', () => {
    expect(coveredFit(450, 900)).toEqual({ width: 900, scale: 0.5 });
    expect(coveredFit(1000, 900)).toEqual({ width: 1000, scale: 1 });
  });
});
