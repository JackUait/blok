import { describe, it, expect } from 'vitest';
import { heroScale, minorVersion } from './heroFit';

describe('heroScale', () => {
  it('lets the widest line decide the size', () => {
    // At 100px the lines are 600, 800 and 1000px wide: the last one fills the width at 0.1 of it.
    expect(heroScale([600, 800, 1000], 100)).toBe(0.1);
  });

  it('rounds down, so the widest line never grows past the tile', () => {
    expect(heroScale([538.4], 55.2)).toBe(0.1025);
  });

  it('has no answer before the lines are laid out', () => {
    expect(heroScale([], 55)).toBeNull();
    expect(heroScale([0, 0], 55)).toBeNull();
    expect(heroScale([500], 0)).toBeNull();
  });
});

describe('minorVersion', () => {
  it('keeps the major and minor parts of a package version', () => {
    expect(minorVersion('3.0.2')).toBe('3.0');
    expect(minorVersion('12.4.0-beta.1')).toBe('12.4');
  });
});
