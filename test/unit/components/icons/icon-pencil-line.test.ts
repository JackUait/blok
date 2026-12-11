/**
 * Every pencil is IconPencil's pencil: a flat cap with round corners and a band
 * across the body. IconPencilLine is that pencil with its tip on a baseline.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as Icons from '../../../../src/components/icons';

const STROKE = 1.25;

const iconOf = (name: string): string => {
  const icon: unknown = Object.entries(Icons).find(([key]) => key === name)?.[1];

  if (typeof icon !== 'string') {
    throw new Error(`Missing ${name}`);
  }

  return icon;
};

const pathsOf = (name: string): string[] =>
  [...new DOMParser().parseFromString(iconOf(name), 'image/svg+xml').querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '');

const numbers = (d: string): number[] => (d.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);

const fmt = (n: number): string => String(Number(n.toFixed(3)));

/** Moves a path's absolute M and L points up or down; relative commands move with them. */
const shiftY = (d: string, dy: number): string =>
  d.replace(/([ML])((?:\s*-?(?:\d*\.)?\d+){2,})/g, (_all, letter: string, args: string) =>
    `${letter}${numbers(args).map((n, i) => (i % 2 === 1 ? fmt(n + dy) : fmt(n))).join(' ')}`);

/** The tip is where the last absolute point's relative line lands. */
const tipOf = (body: string): [number, number] => {
  const [x = 0, y = 0] = numbers(body.split('L')[1] ?? '');
  const [dx = 0, dy = 0] = numbers(body.split('L')[1]?.split('l')[1] ?? '');

  return [x + dx, y + dy];
};

describe.each([['20'], ['16']])('IconPencilLine%s', (size) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws a body, a band and a baseline', () => {
    expect(pathsOf(`IconPencilLine${size}`)).toHaveLength(3);
  });

  it('is IconPencil\'s pencil, body and band, moved up a quarter unit', () => {
    const [body = '', band = ''] = pathsOf(`IconPencil${size}`);
    const [lineBody, lineBand] = pathsOf(`IconPencilLine${size}`);

    expect(lineBody).toBe(shiftY(body, -0.25));
    expect(lineBand).toBe(shiftY(band, -0.25));
  });

  it('puts the pencil tip on the baseline, and starts the baseline clear of the body', () => {
    const [body = '', , baseline = ''] = pathsOf(`IconPencilLine${size}`);
    const [, tipY] = tipOf(body);
    const [lineX = 0, lineY = 0] = numbers(baseline);
    const [edgeX = 0, edgeY = 0] = numbers(body.split('L')[1] ?? '');
    // The body's lower edge runs at 45°: x + y is constant along it.
    const gap = (lineX + lineY - edgeX - edgeY) / Math.SQRT2;

    expect(lineY).toBe(tipY);
    expect(gap - STROKE).toBeGreaterThanOrEqual(1);
  });

  it('is a different picture from IconPencil', () => {
    expect(iconOf(`IconPencilLine${size}`)).not.toBe(iconOf(`IconPencil${size}`));
  });
});
